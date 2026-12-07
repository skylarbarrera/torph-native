import Accelerate
import CoreGraphics

/// iOS has no public per-layer blur: a blurred segment shows a pre-blurred copy of its glyphs.
enum TorphBlur {
  /// A Gaussian of standard deviation `sigmaPx` (CSS blur(r) has σ = r). Downsampled so σ is about
  /// 2px, then three tent passes whose variances add up to σ² (close to a Gaussian). The GPU scales
  /// it back up: a blur has no detail to lose, and the work drops with the square of the factor.
  static func blurred(_ image: CGImage, sigmaPx: CGFloat) -> CGImage? {
    guard sigmaPx > 0.25 else { return image }
    let factor = min(1, 2 / sigmaPx)
    let w = max(1, Int((CGFloat(image.width) * factor).rounded()))
    let h = max(1, Int((CGFloat(image.height) * factor).rounded()))
    guard let format = vImage_CGImageFormat(cgImage: image),
          var full = try? vImage_Buffer(cgImage: image, format: format),
          var src = try? vImage_Buffer(width: w, height: h, bitsPerPixel: 32),
          var dst = try? vImage_Buffer(width: w, height: h, bitsPerPixel: 32)
    else { return nil }
    defer {
      full.free()
      src.free()
      dst.free()
    }
    vImageScale_ARGB8888(&full, &src, nil, vImage_Flags(kvImageHighQualityResampling))
    // A tent k wide (k odd) is two boxes (k + 1) / 2 wide: variance ((k + 1)² / 4 − 1) / 6.
    // Three of them: ((k + 1)² / 4 − 1) / 2 = σ², so k = 2·√(2σ² + 1) − 1.
    let sigma = sigmaPx * factor
    var k = UInt32(max(1, (2 * (2 * sigma * sigma + 1).squareRoot() - 1).rounded()))
    if k % 2 == 0 { k += 1 }
    for pass in 0..<3 {
      var s = pass % 2 == 0 ? src : dst
      var d = pass % 2 == 0 ? dst : src
      vImageTentConvolve_ARGB8888(&s, &d, nil, 0, 0, k, k, nil, vImage_Flags(kvImageEdgeExtend))
    }
    return try? dst.createCGImage(format: format)
  }
}
