import UIKit
#if SWIFT_PACKAGE
// A target of its own under Swift Package Manager; the same module as this file in the CocoaPods build.
internal import TorphCoreKit
#endif

/// Testing only: see DEVELOPMENT.md.
@MainActor
public enum TorphScriptProbe {
  private final class Weak {
    weak var renderer: TorphEngineRenderer?
    init(_ r: TorphEngineRenderer) { renderer = r }
  }
  private static var renderers: [Weak] = []

  static func register(_ renderer: TorphEngineRenderer) {
    renderers.removeAll { $0.renderer == nil || $0.renderer === renderer }
    renderers.append(Weak(renderer))
  }

  private static func image(_ window: UIWindow, _ rect: CGRect) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = window.torphScreenScale
    format.preferredRange = .standard
    return UIGraphicsImageRenderer(size: rect.size, format: format).image { _ in
      window.drawHierarchy(in: CGRect(origin: CGPoint(x: -rect.minX, y: -rect.minY), size: window.bounds.size),
                           afterScreenUpdates: true)
    }
  }

  /// `rect` (window points) cut from `image` of `union`, as a base64 PNG.
  private static func crop(_ image: UIImage, _ union: CGRect, _ rect: CGRect) -> String {
    if rect == union { return image.pngData()?.base64EncodedString() ?? "" }
    let s = image.scale
    let px = CGRect(x: (rect.minX - union.minX) * s, y: (rect.minY - union.minY) * s, width: rect.width * s, height: rect.height * s)
      .integral
    guard let cg = image.cgImage?.cropping(to: px) else { return "" }
    return UIImage(cgImage: cg, scale: s, orientation: .up).pngData()?.base64EncodedString() ?? ""
  }

  private struct Request {
    let view: UIView
    let padding: CGFloat
    let done: (String?) -> Void
  }
  private static var pending: [Request] = []

  /// The scripted renderer drawing inside `view`, captured `padding` points around it; nil if none.
  public static func capture(view: UIView, padding: CGFloat) -> String? {
    var out: String?
    serve([Request(view: view, padding: padding, done: { out = $0 })])
    return out
  }

  /// Testing only: batched `capture`; see DEVELOPMENT.md.
  public static func capture(view: UIView, padding: CGFloat, done: @escaping (String?) -> Void) {
    pending.append(Request(view: view, padding: padding, done: done))
    guard pending.count == 1 else { return }
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        let batch = pending
        pending = []
        serve(batch)
      }
    }
  }

  private static func serve(_ requests: [Request]) {
    struct Job {
      let request: Request
      let rect: CGRect
      let root: CGRect
      let drawn: [UIView]
      let boxes: [([String: Any], UIView)]
    }
    var jobs: [Job] = []
    var window: UIWindow?
    for r in requests {
      guard let w = r.view.window,
            let renderer = renderers.compactMap(\.renderer).last(where: { $0.scriptHost.isDescendant(of: r.view) })
      else { r.done(nil); continue }
      window = w
      let host = renderer.scriptHost
      let root = r.view.convert(r.view.bounds, to: w)
      let rect = root.insetBy(dx: -r.padding, dy: -r.padding)
      let pieces = renderer.scriptPieces()
      // Every view drawing on the host: the pieces, or the whole text at rest.
      let drawn = host.subviews.filter { !$0.isHidden }
      var boxes: [([String: Any], UIView)] = []
      // A box's glyphs, from the same origin as its frame.
      func glyphs(_ list: [(text: String, rect: CGRect)], in view: UIView) -> [[String: Any]] {
        list.map { g in
          let r = view.convert(g.rect, to: w)
          return ["text": g.text, "x": r.minX - rect.minX, "y": r.minY - rect.minY, "w": r.width, "h": r.height]
        }
      }
      if pieces.isEmpty {
        for v in drawn {
          var box: [String: Any] = ["id": "text", "text": renderer.scriptText, "phase": 1, "opacity": 1]
          if let d = v as? TorphDrawView, d.drawsAll, let layout = d.layout {
            // The text's length, never past the layout's own end (fontAt is nil there).
            var length = (renderer.scriptText as NSString).length
            while length > 0, layout.font(at: UInt(length - 1)) == nil { length -= 1 }
            box["glyphs"] = glyphs(TorphEngineRenderer.glyphRects(layout, NSRange(location: 0, length: length)), in: d)
          }
          boxes.append((box, v))
        }
      } else {
        for p in pieces.sorted(by: { $0.id < $1.id }) {
          let phase = renderer.scriptPhases[p.id]
          var box: [String: Any] = ["id": p.id, "text": p.text, "phase": phase?.phase ?? -1, "opacity": Double(phase?.opacity ?? 1)]
          if let g = renderer.scriptGlyphs(p.id) { box["glyphs"] = glyphs(g.glyphs, in: g.view) }
          boxes.append((box, p.view))
        }
      }
      jobs.append(Job(request: r, rect: rect, root: root, drawn: drawn, boxes: boxes))
    }
    guard let window, !jobs.isEmpty else { return }
    let union = jobs.dropFirst().reduce(jobs[0].rect) { $0.union($1.rect) }
    func local(_ v: UIView, _ rect: CGRect) -> [String: Double] {
      let r = v.convert(v.bounds, to: window)
      return ["x": r.minX - rect.minX, "y": r.minY - rect.minY, "w": r.width, "h": r.height]
    }
    var shots = Array(repeating: [[String: Any]](), count: jobs.count)
    let rounds = jobs.map(\.boxes.count).max() ?? 0
    for i in 0..<rounds {
      // Box i of every view, every other drawing view hidden.
      for j in jobs {
        let keep = i < j.boxes.count ? j.boxes[i].1 : nil
        j.drawn.forEach { $0.isHidden = $0 !== keep }
      }
      let img = image(window, union)
      for (k, j) in jobs.enumerated() where i < j.boxes.count {
        var b = j.boxes[i].0
        b["frame"] = local(j.boxes[i].1, j.rect)
        b["png"] = crop(img, union, j.rect)
        shots[k].append(b)
      }
    }
    for j in jobs { j.drawn.forEach { $0.isHidden = false } }
    let composite = image(window, union)
    for (k, j) in jobs.enumerated() {
      let json: [String: Any] = [
        "scale": window.torphScreenScale,
        "root": ["x": j.root.minX, "y": j.root.minY, "w": j.root.width, "h": j.root.height],
        "padding": j.request.padding,
        "png": crop(composite, union, j.rect),
        "boxes": shots[k],
      ]
      let data = try? JSONSerialization.data(withJSONObject: json)
      j.request.done(data.flatMap { String(data: $0, encoding: .utf8) })
    }
  }
}
