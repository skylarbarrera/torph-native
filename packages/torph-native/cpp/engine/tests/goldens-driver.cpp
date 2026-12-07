// clang-format off
// Goldens driver (tools/motion-compare/goldens/compare.ts): replays a recorded
// fixture case's changes through Session on the recorder's fake measure, and
// prints the effects each change started and every box's pose at each time.
//
// Input, whitespace-separated; strings are UTF-16 hex, "-" for empty:
//   plugins <list>                 the plugin list, as the bridges write it
//   duration <ms>
//   measure <advancePx> <lineHeightPx> <fontSizePx>   per UTF-16 unit, per line
//   restpose <0|1>                 interrupted effects hand on the resting pose
//   currency <text>
//   seg <n> { <text> <byWord> <count> <piece>... }
//   changes <n> { <ms> <text> }    the first is the static first render
//   times <n> { <ms> }
//   end
// Output: "missing <text> <byWord>" for any segmentation the engine needed but
// was not given (the harness adds it and reruns); else, in time order,
//   change <ms> <value>, step <ms> <value> (a tween's step, its own morph)
//   a11y <text>, timer <ms>   a tween's start, in order
//   effect <id> <text> <phase> <delayMs> <durationMs> <easing> <fill> <composite> <props> <n> <offset>...
//   frame <ms> <active> <rootX> <rootY> <n> { <id> <text> <phase> <cx> <cy> <width> <opacity> <scale> <caret> <rotateX> <rotateY> <clipSides> <perspective> <turnX> <turnY> <turnZ> <blur> <ma> <mb> <mc> <md> <glow> <glowAlpha> <split> <clipTop> <clipBottom> }
//   (C5: the centre is carried through the linear part about its origin first.)
// where cx, cy are the box's visual centre and width its visual width.
// clang-format on
#include "Session.hpp"
#include "Tween.hpp"
#include <algorithm>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <set>

using namespace torph;

static Text readText() {
  std::string s;
  std::cin >> s;
  if (s == "-")
    return {};
  Text t;
  for (size_t i = 0; i + 3 < s.size(); i += 4)
    t += static_cast<char16_t>(std::stoul(s.substr(i, 4), nullptr, 16));
  return t;
}
static std::string hex(const Text &t) {
  if (t.empty())
    return "-";
  static const char *h = "0123456789abcdef";
  std::string out;
  for (auto c : t)
    for (int n = 12; n >= 0; n -= 4)
      out += h[(c >> n) & 15];
  return out;
}
static std::string hexAscii(const std::string &s) {
  Text t(s.begin(), s.end());
  return hex(t);
}

int main() {
  std::string plugins = "classic", key;
  double duration = 400, advance = 10, lineHeight = 20, fontSize = 16;
  bool restPose = false;
  Text currency;
  std::map<std::pair<Text, bool>, std::vector<Text>> table;
  std::vector<std::pair<double, Text>> changes;
  std::vector<double> times;
  while (std::cin >> key && key != "end") {
    if (key == "plugins") {
      std::cin >> plugins;
    } else if (key == "duration") {
      std::cin >> duration;
    } else if (key == "measure") {
      std::cin >> advance >> lineHeight >> fontSize;
    } else if (key == "restpose") {
      std::cin >> restPose;
    } else if (key == "currency") {
      currency = readText();
    } else if (key == "seg") {
      size_t n;
      std::cin >> n;
      for (size_t i = 0; i < n; ++i) {
        Text t = readText();
        int byWord;
        size_t count;
        std::cin >> byWord >> count;
        std::vector<Text> pieces;
        for (size_t k = 0; k < count; ++k)
          pieces.push_back(readText());
        table[{t, byWord != 0}] = pieces;
      }
    } else if (key == "changes") {
      size_t n;
      std::cin >> n;
      for (size_t i = 0; i < n; ++i) {
        double t;
        std::cin >> t;
        changes.push_back({t, readText()});
      }
    } else if (key == "times") {
      size_t n;
      std::cin >> n;
      times.resize(n);
      for (auto &t : times)
        std::cin >> t;
    } else {
      std::cerr << "unknown key " << key << "\n";
      return 2;
    }
  }
  std::set<std::pair<Text, bool>> missing;
  Platform platform{[&](const Text &t, bool byWord) {
                      auto found = table.find({t, byWord});
                      if (found != table.end())
                        return found->second;
                      missing.insert({t, byWord});
                      std::vector<Text> chars;
                      for (auto c : t)
                        chars.push_back(Text(1, c));
                      return chars;
                    },
                    [&](char16_t c) { return currency.find(c) != Text::npos; },
                    u"."};
  auto composed = composeNamed(plugins);
  if (!composed) {
    std::cerr << "unknown plugins " << plugins << "\n";
    return 2;
  }
  Session s(platform);
  s.setComposition(*composed);
  s.motion.durationMs = duration;
  s.motion.fontSize = fontSize;
  // The recorder's clock: requestAnimationFrame on a 16ms grid from 0; Math.random is mulberry32(1).
  s.motion.frameMs = 16;
  s.motion.frameOrigin = 0;
  s.seed(1);
  s.motion.lineHeight = lineHeight;
  s.motion.restPose = restPose;

  // The recorder's flow layout: every code unit `advance` wide, a line break
  // starts the next line `lineHeight` down.
  auto geometry = [&](const Segments &segs) {
    std::vector<Box> boxes;
    double x = 0, y = 0;
    for (auto &seg : segs) {
      Box b;
      if (seg.text == u"\n") {
        b.x = x;
        b.y = y;
        x = 0;
        y += lineHeight;
      } else {
        b.x = x;
        b.y = y;
        b.width = advance * double(seg.text.size());
        b.height = lineHeight;
        x += b.width;
      }
      boxes.push_back(b);
    }
    return boxes;
  };

  std::vector<double> at;
  for (auto &c : changes)
    at.push_back(c.first);
  at.insert(at.end(), times.begin(), times.end());
  std::sort(at.begin(), at.end());
  at.erase(std::unique(at.begin(), at.end()), at.end());

  std::ostringstream out;
  out << std::setprecision(17);
  Segments last;
  std::vector<Box> lastBoxes;
  size_t next = 0;
  // A value, as its own morph (a change, or a tween's step).
  Text shownText;
  auto apply = [&](const Text &value, double when, bool first, const char *what) {
    const Segments segs = first ? s.setText(value) : s.setText(value, when);
    auto boxes = geometry(segs);
    // Each split word's letters, where they sat inside the word.
    std::map<Text, Box> letters;
    for (auto &[word, parts] : s.splits()) {
      for (size_t i = 0; i < last.size(); ++i) {
        if (last[i].id != word)
          continue;
        double x = lastBoxes[i].x;
        for (auto &l : parts) {
          Box b = lastBoxes[i];
          b.x = x;
          b.width = advance * double(l.text.size());
          letters[l.id] = b;
          x += b.width;
        }
      }
    }
    s.layout(boxes, first ? 0 : when, letters);
    last = segs;
    lastBoxes = boxes;
    shownText = value;
    out << what << ' ' << when << ' ' << hex(value) << '\n';
    for (auto &e : s.effectsStarted()) {
      out << "effect " << hex(e.id) << ' ' << hex(e.text) << ' '
          << int(e.phase) << ' ' << e.delayMs << ' ' << e.durationMs << ' '
          << hexAscii(e.easing) << ' ' << int(e.fill) << ' '
          << int(e.composite) << ' ' << e.props << ' ' << e.offsets.size();
      for (auto o : e.offsets)
        out << ' ' << o;
      out << '\n';
    }
  };
  // C7 (upstream play()/passing()): a tween's steps, each at its time on the
  // clock; at a change's time the change goes first (it cancels them).
  ValueTween tween;
  auto countup = composed->look->countup;
  auto steps = [&](double until, bool inclusive) {
    while (tween.pending()) {
      double when = tween.nextAt();
      if (inclusive ? when > until : when >= until)
        break;
      apply(*tween.due(when), when, false, "step");
    }
  };
  for (double t : at) {
    steps(t, false);
    while (next < changes.size() && changes[next].first == t) {
      auto &[when, value] = changes[next];
      bool first = next == 0;
      tween.cancel();
      auto frames = !first && countup
                        ? countupFrames(shownText, value, countup->first, countup->second)
                        : std::vector<TweenFrame>{};
      if (frames.empty())
        apply(value, when, first, "change");
      else {
        out << "change " << when << ' ' << hex(value) << '\n';
        // The reader first, then each step's timer (upstream's order).
        for (auto &e : tween.start(value, frames, when))
          e.kind == TweenEvent::Announce ? out << "a11y " << hex(e.text) << '\n'
                                         : out << "timer " << e.at << '\n';
      }
      ++next;
    }
    steps(t, true);
    if (!std::binary_search(times.begin(), times.end(), t) &&
        std::find(times.begin(), times.end(), t) == times.end())
      continue;
    auto frames = s.sample(t);
    auto [rootX, rootY] = s.rootOffset(t);
    out << "frame " << t << ' ' << (s.active(t) ? 1 : 0) << ' ' << rootX << ' '
        << rootY << ' ' << frames.size();
    for (auto &f : frames) {
      double k = f.scale;
      // A leaving slot box slid wholly out of its band (mask's exits; the fake measure has no slot
      // padding), or all the way past its own edges under the sideways clip, draws nothing: it is reported
      // transparent, as upstream has removed it by then (the engine keeps it to the change's end).
      bool masked = f.phase == torph::Phase::Exit && f.slot &&
                    (std::abs(f.dy) >= f.box.height - 1e-6 ||
                     (f.clipSides > .5 && std::abs(f.dx) >= f.box.width + .2 * fontSize - 1e-6));
      // C5: the box's centre through its linear part, about the part's origin.
      double cx0 = f.box.x + f.box.width / 2, cy0 = f.box.y + f.box.height / 2;
      double lx = f.mOriginX + f.ma * (cx0 - f.mOriginX) + f.mc * (cy0 - f.mOriginY) - cx0;
      double ly = f.mOriginY + f.mb * (cx0 - f.mOriginX) + f.md * (cy0 - f.mOriginY) - cy0;
      double left = f.originX + k * (f.box.x + lx + f.dx - f.originX);
      double top = f.originY + k * (f.box.y + ly + f.dy - f.originY);
      // C6: what it shows (a substitute while Frame::glyph is 1).
      const auto &subs = s.substitutes();
      auto sub = subs.find(f.box.segment.id);
      const Text &shown = f.glyph > 0 && sub != subs.end() && size_t(f.glyph) <= sub->second.size()
                              ? sub->second[size_t(f.glyph) - 1]
                              : f.box.segment.text;
      out << ' ' << hex(f.box.segment.id) << ' ' << hex(shown)
          << ' ' << int(f.phase) << ' ' << left + k * f.box.width / 2 << ' '
          << top + k * f.box.height / 2 << ' ' << k * f.box.width << ' '
          << (masked ? 0. : f.opacity) << ' ' << k << ' ' << f.caret << ' ' << f.rotateX << ' '
          << f.rotateY << ' ' << f.clipSides << ' ' << f.perspective << ' '
          << f.turnX - f.box.x << ' ' << f.turnY - f.box.y << ' ' << f.turnZ << ' ' << f.blur
          << ' ' << f.ma << ' ' << f.mb << ' ' << f.mc << ' ' << f.md
          // C8: the text-shadow (neon's glow, glitch's split) and clip band.
          << ' ' << f.glow << ' ' << f.glowAlpha << ' ' << f.split << ' '
          << f.clipTop << ' ' << f.clipBottom;
    }
    out << '\n';
  }
  if (!missing.empty()) {
    for (auto &[t, w] : missing)
      std::cout << "missing " << hex(t) << ' ' << (w ? 1 : 0) << '\n';
    return 0;
  }
  std::cout << out.str();
  return 0;
}
