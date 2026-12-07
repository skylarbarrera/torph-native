#include "Session.hpp"
#include <regex>
#include <algorithm>
#include <cctype>
#include <cstring>
#include <cmath>
#include <stdexcept>

namespace torph {
namespace {
// A length option: "0.1em" (or a bare number, in em). Upstream takes any CSS
// length; the engine's lengths are em-relative, so only em is read.
std::optional<double> em(const std::string &v) {
  std::string s = v;
  if (s.size() > 2 && s.compare(s.size() - 2, 2, "em") == 0)
    s.resize(s.size() - 2);
  char *end = nullptr;
  double d = std::strtod(s.c_str(), &end);
  if (end == s.c_str() || *end != '\0' || !std::isfinite(d))
    return std::nullopt;
  return d;
}
std::optional<double> number(const std::string &v) {
  char *end = nullptr;
  double d = std::strtod(v.c_str(), &end);
  if (end == v.c_str() || *end != '\0' || !std::isfinite(d))
    return std::nullopt;
  return d;
}
int hexDigit(char c) {
  if (c >= '0' && c <= '9')
    return c - '0';
  if (c >= 'a' && c <= 'f')
    return c - 'a' + 10;
  if (c >= 'A' && c <= 'F')
    return c - 'A' + 10;
  return -1;
}
// decodeURIComponent, leniently: a "%" not followed by two hex digits stays.
std::string decode(const std::string &s) {
  std::string out;
  for (size_t i = 0; i < s.size(); ++i) {
    int hi = -1, lo = -1;
    if (s[i] == '%' && i + 2 < s.size()) {
      hi = hexDigit(s[i + 1]);
      lo = hexDigit(s[i + 2]);
    }
    if (hi >= 0 && lo >= 0) {
      out += static_cast<char>(hi * 16 + lo);
      i += 2;
    } else
      out += s[i];
  }
  return out;
}
} // namespace

std::optional<std::string> Member::value(const std::string &key) const {
  auto f = options.find(key);
  if (f == options.end())
    return std::nullopt;
  return decode(f->second);
}

std::optional<std::vector<std::string>> Member::list(const std::string &key) const {
  auto f = options.find(key);
  if (f == options.end())
    return std::nullopt;
  std::vector<std::string> items;
  size_t at = 0;
  while (true) {
    size_t comma = f->second.find(',', at);
    items.push_back(decode(f->second.substr(at, comma == std::string::npos ? std::string::npos : comma - at)));
    if (comma == std::string::npos)
      return items;
    at = comma + 1;
  }
}

Member parseMember(const std::string &spec) {
  Member m;
  auto q = spec.find('?');
  m.name = spec.substr(0, q);
  if (q == std::string::npos)
    return m;
  std::string rest = spec.substr(q + 1);
  size_t at = 0;
  while (at <= rest.size()) {
    size_t amp = rest.find('&', at);
    std::string pair = rest.substr(at, amp == std::string::npos ? std::string::npos : amp - at);
    // Split on the raw "=": an encoded one belongs to the value.
    if (auto eq = pair.find('='); eq != std::string::npos)
      m.options[decode(pair.substr(0, eq))] = pair.substr(eq + 1);
    if (amp == std::string::npos)
      break;
    at = amp + 1;
  }
  return m;
}

std::string encodeOption(const std::string &v) {
  static const char *hex = "0123456789ABCDEF";
  std::string out;
  for (unsigned char c : v) {
    if (std::isalnum(c) || std::strchr("-_.!~*'()", c))
      out += static_cast<char>(c);
    else {
      out += '%';
      out += hex[c >> 4];
      out += hex[c & 15];
    }
  }
  return out;
}

namespace {
const Hook *phaseOf(const PluginSpec::Kind &k, Phase phase) {
  auto &h = phase == Phase::Enter ? k.enter : phase == Phase::Persist ? k.persist : k.exit;
  return h ? &*h : nullptr;
}
Hook &hookIn(KindSpec &k, Phase phase) {
  return phase == Phase::Enter ? k.enter : phase == Phase::Persist ? k.persist : k.exit;
}
const std::vector<Tween> &tweensOf(const PluginSpec::Decoration &d, Phase phase) {
  return phase == Phase::Enter ? d.enter : phase == Phase::Persist ? d.persist : d.exit;
}
// upstream kindOwners(): the last plugin declaring the kind.
const PluginSpec *ownerOf(const std::vector<PluginSpec> &plugins, const Text &kind) {
  const PluginSpec *owner = nullptr;
  for (auto &p : plugins)
    if (p.kinds.count(kind))
      owner = &p;
  return owner;
}
PluginSpec::Kind whole(const KindSpec &k) { return {k.enter, k.persist, k.exit, k}; }

// plugins/index.ts CLASSIC_PLUGIN: numbers (digit and symbol slots, the
// figures' segmentation), groups (a long replaced run as one shape) and the
// fade as plain text's own kind (enter and exit; persist is the engine's own),
// so a plugin spread over it keeps whichever hooks it doesn't set.
PluginSpec classicSpec() {
  auto c = classicPreset();
  PluginSpec s;
  s.name = "classic";
  auto &text = c.kinds.at(u"text");
  s.kinds[u"text"] = {text.enter, std::nullopt, text.exit, std::nullopt};
  s.kinds[u"digit"] = whole(c.kinds.at(u"digit"));
  s.kinds[u"symbol"] = whole(c.kinds.at(u"symbol"));
  s.runs = PluginSpec::Runs{Transition::kGroupMin, true, true};
  s.segmenter = [](Engine &e) { return e.numbersPlugin(); };
  return s;
}
// A look that spreads classic and restyles plain text's arrivals and exits
// (upstream `{...classic(), animate: {text}, runs: {claim: () => true}}`):
// every replaced run goes back to its boxes.
PluginSpec spreadClassic(const Preset &look) {
  auto s = classicSpec();
  s.name = look.name;
  auto &text = look.kinds.at(u"text");
  s.animate[u"text"] = {text.enter, std::nullopt, text.exit,
                        text.slot ? std::optional<KindSpec>(text) : std::nullopt};
  s.runs = PluginSpec::Runs{0, false, false};
  s.letters = look.letters;
  s.maxShift = look.maxShift;
  s.spring = look.spring;
  s.stagger = look.stagger;
  s.staggerSpan = look.staggerSpan;
  s.staggerByLine = look.staggerByLine;
  return s;
}
PluginSpec odometerSpec(int trend, bool exitUp) {
  auto o = odometerPreset(trend, exitUp);
  auto s = classicSpec();
  s.name = o.name;
  s.kinds[u"wheel-up"] = whole(o.kinds.at(u"wheel-up"));
  s.kinds[u"wheel-down"] = whole(o.kinds.at(u"wheel-down"));
  s.segmenter = [trend](Engine &e) { return e.odometerPlugin(trend); };
  s.odometer = true;
  s.odometerTrend = trend;
  return s;
}
// Not upstream's: an app's counting label, built as upstream's looks
// are: classic spread, plain text restyled by an override (every phase: its
// staying text doesn't fade), its figures as its own wheel kinds, and every
// replaced run handed back to its boxes.
PluginSpec counterSpec(int mode) {
  auto a = counterPreset(mode);
  auto s = classicSpec();
  s.name = a.name;
  auto text = whole(a.kinds.at(u"text"));
  text.slot.reset();
  s.animate[u"text"] = text;
  s.kinds[u"wheel-up"] = whole(a.kinds.at(u"wheel-up"));
  s.kinds[u"wheel-down"] = whole(a.kinds.at(u"wheel-down"));
  s.runs = PluginSpec::Runs{0, false, false};
  s.ease = a.ease;
  s.placeSlide = a.placeSlide;
  s.prefixFade = a.prefixFade;
  s.prefixFadeWithFill = a.prefixFadeWithFill;
  s.pointNudge = a.pointNudge;
  s.joinRuns = a.runs;
  int trend = a.odometerTrend;
  s.segmenter = [trend](Engine &e) { return e.odometerPlugin(trend); };
  s.odometer = true;
  s.odometerTrend = trend;
  return s;
}
// plugins/trend: classic spread, and its flash a decoration on every kind,
// alongside whatever moves the box, from the flash back to the text's colour.
PluginSpec trendSpec(uint32_t up, uint32_t down) {
  auto s = classicSpec();
  s.name = "trend";
  s.tintUp = up;
  s.tintDown = down;
  s.decorate[u"*"].enter = {{Channel::Tint, Amount{1, 0, 0, 0}, Amount{0, 0, 0, 0}, 2.5, 0, false,
                             *parseEasing("ease-in")}};
  return s;
}
// plugins/inflate: classic spread, letter by letter, every replaced run back
// to its boxes; plain text arrives with keyframe effects (C1): from nothing at
// its anchor's offset it swells past full size and settles in place,
// staggered; leaving text swells and pops away, all at once, in half the time.
// Upstream animates `scale` beside `transform`, so the layout move (the
// hook's delta) is scaled with the box, as the X/Y channels are.
PluginSpec inflateSpec(double overshoot, double stagger) {
  auto s = classicSpec();
  s.name = "inflate";
  s.letters = true;
  s.runs = PluginSpec::Runs{0, false, false};
  s.stagger = stagger;
  s.staggerSpan = .3;
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  double swell = 1 + overshoot;
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect in;
  in.keyframes = {
      {std::nullopt,
       {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(0)}, {Channel::Opacity, px(0)}},
       ""},
      {.6, {{Channel::Scale, px(swell)}, {Channel::Opacity, px(1)}}, ""},
      {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}, {Channel::Scale, px(1)}}, ""}};
  in.easing = "cubic-bezier(0.3, 0.7, 0.4, 1)";
  in.stagger = true;
  in.fill = Fill::Backwards;
  enter.effects = {in};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect out;
  out.keyframes = {
      {0., {{Channel::Scale, px(1)}}, ""},
      {.4, {{Channel::Scale, px(swell)}, {Channel::Opacity, px(1)}}, ""},
      {1., {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(0)}, {Channel::Opacity, px(0)}}, ""}};
  out.duration = .5;
  out.easing = "ease-in";
  out.fill = Fill::Both;
  exit.effects = {out};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/caseless: classic spread; a letter that only changes case keeps
// its box (fold and affinity by toLowerCase) and pops to the new one in place
// (C2: its persist hook branches on whether the text changed).
PluginSpec caselessSpec() {
  auto s = classicSpec();
  s.name = "caseless";
  auto lower = [](const Text &t) { return toLowerCase(t); };
  s.fold = lower;
  // Classic's figures, with caseless's affinity first (upstream spreads
  // classic, then overrides affinity, falling back to classic's).
  s.segmenter = [lower](Engine &e) {
    auto p = e.numbersPlugin();
    auto classicAffinity = p.affinity;
    p.affinity = [lower, classicAffinity](const Text &a, const Text &b) -> std::optional<double> {
      if (lower(a) == lower(b))
        return 1;
      return classicAffinity(a, b);
    };
    p.fold = lower;
    return p;
  };
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  // Moved only: it slides into place (and to full opacity).
  Hook moved;
  moved.flipX = moved.flipY = false;
  Effect slide;
  slide.keyframes = {{std::nullopt, {{Channel::X, delta}, {Channel::Y, delta}}, ""},
                     {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}, {Channel::Opacity, px(1)}}, ""}};
  slide.morphEase = true;
  slide.fill = Fill::Backwards;
  moved.effects = {slide};
  // Its text changed (case): it pops from 0.7 and 0.4 opacity, sliding too.
  auto changed = std::make_shared<Hook>(moved);
  Effect pop = slide;
  pop.transformScale = true;
  pop.keyframes = {{std::nullopt,
                    {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(.7)}, {Channel::Opacity, px(.4)}},
                    ""},
                   {std::nullopt,
                    {{Channel::X, px(0)}, {Channel::Y, px(0)}, {Channel::Scale, px(1)}, {Channel::Opacity, px(1)}},
                    ""}};
  changed->effects = {pop};
  moved.changed = changed;
  s.animate[u"text"] = {std::nullopt, moved, std::nullopt, std::nullopt};
  return s;
}
// plugins/ripple: classic spread, letter by letter, every replaced run back
// to its boxes; new letters pop in (from 0.4, a transform's scale) outward
// from where the text changed (C4), leaving ones shrink away all at once.
PluginSpec rippleSpec(double spread) {
  auto s = classicSpec();
  s.name = "ripple";
  s.letters = true;
  s.runs = PluginSpec::Runs{0, false, false};
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect in;
  in.keyframes = {{std::nullopt,
                   {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(.4)}, {Channel::Opacity, px(0)}},
                   ""},
                  {std::nullopt,
                   {{Channel::X, px(0)}, {Channel::Y, px(0)}, {Channel::Scale, px(1)}, {Channel::Opacity, px(1)}},
                   ""}};
  in.morphEase = true;
  in.transformScale = true;
  in.fill = Fill::Backwards;
  in.ripple = spread;
  enter.effects = {in};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect out;
  out.keyframes = {{1., {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(.6)}, {Channel::Opacity, px(0)}}, ""}};
  out.duration = .35;
  out.easing = "ease-in";
  out.transformScale = true;
  out.fill = Fill::Both;
  exit.effects = {out};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/tokens: identifiers and paths change at their joins; no hooks.
PluginSpec tokensSpec() {
  PluginSpec s;
  s.name = "tokens";
  s.segmenter = [](Engine &) { return Engine::tokensPlugin(); };
  return s;
}
// plugins/rows: classic spread; the value cut whole by lines (C3), each line
// one "row" box known by its key; a row that moves slides to its new place
// (a transform, the morph's ease) and one whose text changed also settles on
// it with a blink (C2): dimmed to 0.35, back over the second half.
PluginSpec rowsSpec() {
  auto s = classicSpec();
  s.name = "rows";
  s.rows = true;
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Hook moved;
  moved.flipX = moved.flipY = false;
  Effect slide;
  slide.keyframes = {{std::nullopt, {{Channel::X, delta}, {Channel::Y, delta}}, ""},
                     {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}}, ""}};
  slide.morphEase = true;
  slide.fill = Fill::Backwards;
  moved.effects = {slide};
  auto changed = std::make_shared<Hook>(moved);
  Effect blink;
  blink.keyframes = {{std::nullopt, {{Channel::Opacity, px(.35)}}, ""},
                     {std::nullopt, {{Channel::Opacity, px(1)}}, ""}};
  blink.duration = .5;
  blink.delay = .5;
  blink.fill = Fill::Backwards;
  changed->effects = {slide, blink};
  moved.changed = changed;
  s.kinds[u"row"] = {std::nullopt, moved, std::nullopt, std::nullopt};
  return s;
}
// UTF-8 option text as UTF-16 (invalid bytes dropped).
Text utf16(const std::string &s) {
  Text out;
  for (size_t i = 0; i < s.size();) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    uint32_t cp = 0;
    size_t n = c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : (c >> 3) == 30 ? 4 : 0;
    if (!n || i + n > s.size()) {
      ++i;
      continue;
    }
    cp = n == 1 ? c : c & (0xFF >> (n + 1));
    for (size_t k = 1; k < n; ++k)
      cp = (cp << 6) | (static_cast<unsigned char>(s[i + k]) & 0x3F);
    i += n;
    if (cp >= 0x10000) {
      cp -= 0x10000;
      out += char16_t(0xD800 + (cp >> 10));
      out += char16_t(0xDC00 + (cp & 0x3FF));
    } else
      out += char16_t(cp);
  }
  return out;
}
// plugins/lookalike: classic spread; every word cut into characters, each
// place keeping its box (C3); a changed place shows its old letter, then steps
// through look-alike glyphs to the new one (C6), `rate` ms each, rate/2 apart
// by place; arriving letters fade in over a third of the morph stepping in
// from their family's next glyph; leaving ones fade out over half, ease-in.
PluginSpec lookalikeSpec(std::vector<Text> families, double rate) {
  auto s = classicSpec();
  s.name = "lookalike";
  s.runs = PluginSpec::Runs{0, false, false};
  s.segmenter = [](Engine &) { return Engine::revealPlugin(u"lookalike"); };
  auto g = std::make_shared<Hook::Glyphs>();
  g->kind = Hook::Glyphs::Kind::Lookalike;
  g->families = std::move(families);
  g->rate = rate;
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Hook still;
  auto changed = std::make_shared<Hook>(still);
  changed->glyphs = g;
  still.changed = changed;
  Hook enter;
  enter.flipX = enter.flipY = false;
  enter.glyphs = g;
  Effect in;
  in.keyframes = {{std::nullopt, {{Channel::Opacity, px(0)}}, ""}, {std::nullopt, {{Channel::Opacity, px(1)}}, ""}};
  in.duration = 1. / 3;
  in.fill = Fill::Backwards;
  enter.effects = {in};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect out;
  out.keyframes = {{1., {{Channel::Opacity, px(0)}}, ""}};
  out.duration = .5;
  out.easing = "ease-in";
  out.fill = Fill::Both;
  exit.effects = {out};
  s.animate[u"text"] = {enter, still, exit, std::nullopt};
  return s;
}
// plugins/scramble: classic spread, letter by letter, every replaced run back
// to its boxes; arriving letters hidden until their turn, then random glyphs
// every `rate` ms (on the frame grid) for half the morph before locking on;
// leaving ones scramble from the start and go at their turn plus a quarter.
PluginSpec scrambleSpec(Text glyphs, double rate, double stagger) {
  auto s = classicSpec();
  s.name = "scramble";
  s.letters = true;
  s.runs = PluginSpec::Runs{0, false, false};
  auto in = std::make_shared<Hook::Glyphs>();
  in->kind = Hook::Glyphs::Kind::Scramble;
  in->set = std::move(glyphs);
  in->rate = rate;
  in->stagger = stagger;
  in->hold = .5;
  Hook enter;
  enter.flipX = enter.flipY = false;
  enter.glyphs = in;
  Hook exit;
  exit.flipX = exit.flipY = false;
  exit.glyphs = in;
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/flap: classic spread; every word cut into characters, each place
// keeping its box; a changed place (or an arriving one, from a space) flips
// round the drum to its letter, at most `flips` faces, each folding down from
// the top (rotateX −90→0, ease-out, additive, perspective 20em) for an even
// share of the morph, clipped to its tile (C5, C6); leaving ones fold away
// and fade over half the morph, ease-in.
PluginSpec flapSpec(Text glyphs, int flips) {
  auto s = classicSpec();
  s.name = "flap";
  s.runs = PluginSpec::Runs{0, false, false};
  s.segmenter = [](Engine &) { return Engine::revealPlugin(u"flap"); };
  auto g = std::make_shared<Hook::Glyphs>();
  g->kind = Hook::Glyphs::Kind::Flap;
  g->set = std::move(glyphs);
  g->flips = flips;
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Lens lens;
  lens.perspective = Amount{0, 20, 0, 0, 0};
  lens.backfaceHidden = true;
  // A tile: clipped at its own edges from its first flip on.
  Tween tile{Channel::ClipSides, px(1), px(1), 0, 0, false, {}};
  Hook still;
  Hook turning = still;
  turning.glyphs = g;
  turning.lens = lens;
  turning.keepsEffects = true;
  turning.tweens = {tile};
  still.changed = std::make_shared<Hook>(turning);
  Hook enter = turning;
  enter.flipX = enter.flipY = false;
  Hook exit;
  exit.flipX = exit.flipY = false;
  exit.lens = lens;
  Effect fold;
  fold.keyframes = {{1., {{Channel::RotateX, px(90)}, {Channel::Opacity, px(0)}}, ""}};
  fold.duration = .5;
  fold.easing = "ease-in";
  fold.fill = Fill::Both;
  exit.effects = {fold};
  s.animate[u"text"] = {enter, still, exit, std::nullopt};
  return s;
}
// plugins/reveal: classic spread; every word cut into characters, each place
// keeping its box (C3, affinity 1), every replaced run back to its boxes. A
// place whose character changed shows the old one until its turn, turns edge
// on (rotateY to 90°, a third of the morph, ease-in, `stagger` of the morph
// apart by place), then comes back round from −90° as the new one (C5, C6).
// A box that only moves doesn't: upstream's hook returns no motion.
PluginSpec revealSpec(double stagger) {
  auto s = classicSpec();
  s.name = "reveal";
  s.runs = PluginSpec::Runs{0, false, false};
  s.segmenter = [](Engine &) { return Engine::revealPlugin(); };
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Lens lens;
  lens.perspective = Amount{0, 20, 0, 0, 0};
  Hook still;
  still.flipX = still.flipY = false;
  Hook turn = still;
  turn.lens = lens;
  turn.showsWas = true;
  turn.keepsEffects = true;
  Effect away;
  away.keyframes = {{std::nullopt, {{Channel::RotateY, px(0)}}, ""},
                    {std::nullopt, {{Channel::RotateY, px(90)}}, ""}};
  away.duration = 1. / 3;
  away.placeDelay = stagger;
  away.easing = "ease-in";
  away.plain = true;
  Effect back;
  back.keyframes = {{std::nullopt, {{Channel::RotateY, px(-90)}}, ""},
                    {std::nullopt, {{Channel::RotateY, px(0)}}, ""}};
  back.duration = 1. / 3;
  back.delay = 1. / 3;
  back.placeDelay = stagger;
  back.easing = "ease-out";
  back.chained = true;
  back.cancels = true;
  turn.effects = {away, back};
  still.changed = std::make_shared<Hook>(turn);
  s.animate[u"text"] = {std::nullopt, still, std::nullopt, std::nullopt};
  return s;
}
// plugins/roll: classic spread; the whole value one face (C3) on a turning
// barrel (C5): the new face comes round from `turn`° behind, fading in over
// the first 0.4, as the old one rolls away the other way, fading over the
// last 0.4; perspective(12em) about an axis 0.6em behind the text.
PluginSpec rollSpec(bool up) {
  auto s = classicSpec();
  s.name = "roll";
  s.faces = true;
  double turn = up ? 90 : -90;
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Lens lens;
  lens.perspective = Amount{0, 12, 0, 0, 0};
  lens.originZ = Amount{0, -.6, 0, 0, 0};
  lens.backfaceHidden = true;
  Hook enter;
  enter.flipX = enter.flipY = false;
  enter.lens = lens;
  Effect in;
  in.keyframes = {{std::nullopt, {{Channel::RotateX, px(-turn)}, {Channel::Opacity, px(0)}}, ""},
                  {.4, {{Channel::Opacity, px(1)}}, ""},
                  {std::nullopt, {{Channel::RotateX, px(0)}}, ""}};
  in.morphEase = true;
  in.fill = Fill::Backwards;
  enter.effects = {in};
  Hook exit;
  exit.flipX = exit.flipY = false;
  exit.lens = lens;
  Effect out;
  out.keyframes = {{std::nullopt, {{Channel::RotateX, px(0)}}, ""},
                   {.6, {{Channel::Opacity, px(1)}}, ""},
                   {std::nullopt, {{Channel::RotateX, px(turn)}, {Channel::Opacity, px(0)}}, ""}};
  out.morphEase = true;
  out.fill = Fill::Both;
  exit.effects = {out};
  s.kinds[u"face"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/stamp: classic spread, every replaced run back to its boxes; new
// text slams down from `lift` times its size (a transform's scale), landing at
// 0.45 of the morph, and the whole line shudders once per morph at that moment
// (a root effect, additive); leaving text swells a little and fades.
PluginSpec stampSpec(double lift) {
  auto s = classicSpec();
  s.name = "stamp";
  s.runs = PluginSpec::Runs{0, false, false};
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  auto em = [](double v) { return Amount{0, v, 0, 0, 0}; };
  constexpr double impact = .45;
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect slam;
  slam.keyframes = {
      {std::nullopt,
       {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(lift)}, {Channel::Opacity, px(0)}},
       "cubic-bezier(0.6, 0, 0.9, 0.5)"},
      // "scale(0.92)": the whole transform, so no translation.
      {impact, {{Channel::X, px(0)}, {Channel::Y, px(0)}, {Channel::Scale, px(.92)}, {Channel::Opacity, px(1)}}, ""},
      {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}, {Channel::Scale, px(1)}}, ""}};
  slam.transformScale = true;
  slam.fill = Fill::Backwards;
  Effect shake;
  shake.target = EffectTarget::Root;
  shake.keyframes = {{std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}}, ""},
                     {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, em(.05)}}, ""},
                     {std::nullopt, {{Channel::X, em(-.02)}, {Channel::Y, em(-.02)}}, ""},
                     {std::nullopt, {{Channel::X, em(.01)}, {Channel::Y, em(.01)}}, ""},
                     {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}}, ""}};
  shake.duration = .4;
  shake.delay = impact;
  shake.composite = Composite::Add;
  enter.effects = {slam, shake};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect lift_;
  lift_.keyframes = {{1., {{Channel::X, delta}, {Channel::Y, delta}, {Channel::Scale, px(1.15)}, {Channel::Opacity, px(0)}}, ""}};
  lift_.duration = .35;
  lift_.easing = "ease-out";
  lift_.transformScale = true;
  lift_.fill = Fill::Both;
  exit.effects = {lift_};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// C5 helpers for smoke and squash: Amounts that add, and transform functions.
Amount plus(Amount a, const Amount &b) {
  a.px += b.px;
  a.em += b.em;
  a.clear += b.clear;
  a.box += b.box;
  a.delta += b.delta;
  a.width += b.width;
  a.cssPx += b.cssPx;
  return a;
}
Amount times(Amount a, double k) {
  return {a.px * k, a.em * k, a.clear * k, a.box * k, a.delta * k, a.width * k, a.cssPx * k};
}
using TK = TransformFn::Kind;
TransformFn translate(Amount x, Amount y, Amount xByIndex = {}) {
  return {TK::Translate, x, y, xByIndex, {}};
}
TransformFn scale(double x, double y) {
  return {TK::Scale, Amount{x, 0, 0, 0, 0}, Amount{y, 0, 0, 0, 0}, {}, {}};
}
// Degrees: `deg` plus `byIndex` times the effect's per-index factor.
TransformFn rotate(double deg, double byIndex = 0) {
  return {TK::Rotate, Amount{deg, 0, 0, 0, 0}, {}, Amount{byIndex, 0, 0, 0, 0}, {}};
}
TransformFn skewX(double deg, double byIndex = 0) {
  return {TK::SkewX, Amount{deg, 0, 0, 0, 0}, {}, Amount{byIndex, 0, 0, 0, 0}, {}};
}
// plugins/smoke: classic spread, letter by letter, every replaced run back to
// its boxes. New text condenses out of a haze (from 0.15em low at 1.15 size,
// blurred), late and spread over a quarter of the morph; each leaving letter
// is a wisp: it rises `rise` em, drifting sideways and turning by its place in
// upstream's DRIFT table, skewing, swelling to 1.7 and blurring away.
PluginSpec smokeSpec(double rise) {
  auto s = classicSpec();
  s.name = "smoke";
  s.letters = true;
  s.runs = PluginSpec::Runs{0, false, false};
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  auto em = [](double v) { return Amount{0, v, 0, 0, 0}; };
  using List = std::vector<TransformFn>;
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect in;
  in.keyframes = {{std::nullopt, {{Channel::Blur, em(.25)}, {Channel::Opacity, px(0)}}, ""},
                  {.5, {{Channel::Blur, em(.08)}, {Channel::Opacity, px(.6)}}, ""},
                  {std::nullopt, {{Channel::Blur, em(0)}, {Channel::Opacity, px(1)}}, ""}};
  in.transforms = {List{translate(delta, plus(delta, em(.15))), scale(1.15, 1.15)}, std::nullopt, List{}};
  in.withFrom = true;
  in.duration = 1.2;
  in.delay = .15;
  in.spread = .25;
  in.easing = "ease-out";
  in.fill = Fill::Backwards;
  enter.effects = {in};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect out;
  out.keyframes = {{std::nullopt, {{Channel::Blur, em(0)}, {Channel::Opacity, px(1)}}, ""},
                   {.3, {{Channel::Blur, em(.06)}, {Channel::Opacity, px(.8)}}, ""},
                   {std::nullopt, {{Channel::Blur, em(.3)}, {Channel::Opacity, px(0)}}, ""}};
  out.transforms = {std::nullopt,
                    List{translate(delta, plus(delta, em(-rise * .35)), em(.3)), rotate(0, 15), scale(1.1, 1.1)},
                    List{translate(delta, plus(delta, em(-rise)), em(1)), rotate(0, 50), skewX(0, -25),
                         scale(1.7, 1.7)}};
  // Each letter's drift, by its place: uneven, so the wisps don't move as one.
  out.table = {-.5, .35, -.2, .6, -.4, .15, .5, -.3};
  out.duration = 1.3;
  out.spread = .25;
  out.easing = "cubic-bezier(0.3, 0.2, 0.4, 1)";
  out.fill = Fill::Both;
  exit.effects = {out};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/squash: classic spread, letter by letter, every replaced run back
// to its boxes, everything pivoting on the baseline ("50% 100%"), leaning by
// its place in upstream's TILT table. A letter that moves hops: crouches,
// takes off stretched, arcs `hop` high, lands squashed and wobbles (a staying
// one that didn't move is left alone); new letters drop in tall, one after
// another, and bounce twice; old ones crouch and spring up and away, spinning.
PluginSpec squashSpec(double stretch, Amount hop) {
  auto s = classicSpec();
  s.name = "squash";
  s.letters = true;
  s.runs = PluginSpec::Runs{0, false, false};
  // Each letter after the one before, the last within a third of the morph.
  s.stagger = .05;
  s.staggerSpan = 1. / 3;
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  auto em = [](double v) { return Amount{0, v, 0, 0, 0}; };
  auto share = [](double k) { return Amount{0, 0, 0, 0, k}; };
  using List = std::vector<TransformFn>;
  const double st = stretch;
  auto tall = scale(1 - st / 2, 1 + st), flat = scale(1 + st, 1 - st / 2);
  const std::vector<double> tilt = {-9, 6, -4, 10, -7, 3, 8, -5};
  // translate(x·k, y·k − hop·lift), x and y the move.
  auto at = [&](double k, double lift) { return translate(share(k), plus(share(k), times(hop, -lift))); };
  Hook persist;
  persist.flipX = persist.flipY = false;
  persist.stillNone = true;
  Effect jump;
  jump.keyframes = {{std::nullopt, {}, ""}, {.12, {}, ""}, {.3, {}, ""}, {.48, {}, ""},
                    {.64, {}, ""},          {.76, {}, ""}, {.87, {}, ""}, {std::nullopt, {}, ""}};
  jump.transforms = {List{at(1, 0), scale(1, 1)},
                     List{at(1, 0), flat},
                     List{at(.75, .7), tall, rotate(0, 1)},
                     List{at(.5, 1), rotate(0, -1)},
                     List{at(.15, .5), tall},
                     List{at(0, 0), flat},
                     List{scale(1 - st / 5, 1 + st / 4)},
                     List{}};
  jump.withFrom = true;
  jump.table = tilt;
  jump.originSet = true;
  jump.originX = .5;
  jump.originY = 1;
  jump.duration = 1.4;
  jump.cycle = std::pair{4, .03};
  jump.easing = "ease-in-out";
  jump.fill = Fill::Backwards;
  persist.effects = {jump};
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect drop;
  drop.keyframes = {{std::nullopt, {{Channel::Opacity, px(0)}}, ""},
                    {.15, {{Channel::Opacity, px(1)}}, ""},
                    {.4, {}, ""},
                    {.58, {}, ""},
                    {.74, {}, ""},
                    {.86, {}, ""},
                    {std::nullopt, {}, ""}};
  drop.transforms = {List{translate(share(1), plus(share(1), em(-1.2))), tall, rotate(0, 1)},
                     std::nullopt,
                     List{flat},
                     List{translate(px(0), times(hop, -.4)), scale(.92, 1.12), rotate(0, -.5)},
                     List{scale(1.12, .9)},
                     List{translate(px(0), times(hop, -.1))},
                     List{}};
  drop.withFrom = true;
  drop.table = tilt;
  drop.originSet = true;
  drop.originX = .5;
  drop.originY = 1;
  drop.duration = 1.5;
  drop.stagger = true;
  drop.easing = "ease-out";
  drop.fill = Fill::Backwards;
  enter.effects = {drop};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect pop;
  pop.keyframes = {{std::nullopt, {{Channel::Opacity, px(1)}}, ""},
                   {.3, {}, ""},
                   {std::nullopt, {{Channel::Opacity, px(0)}}, ""}};
  pop.transforms = {List{}, List{translate(share(.2), share(.2)), flat},
                    List{translate(share(1), plus(share(1), em(-1.4))), tall, rotate(0, 3)}};
  pop.table = tilt;
  pop.originSet = true;
  pop.originX = .5;
  pop.originY = 1;
  pop.duration = .8;
  pop.easing = "ease-in";
  pop.fill = Fill::Both;
  exit.effects = {pop};
  s.animate[u"text"] = {enter, persist, exit, std::nullopt};
  return s;
}
// plugins/typewriter: classic spread, letter by letter, every replaced run back
// to its boxes; old text backspaces from its end, one keystroke each holding
// the caret until it goes, then the new text types in reading order, the caret
// passing along (absolute ms, C4).
PluginSpec typewriterSpec(double keystroke) {
  auto s = classicSpec();
  s.name = "typewriter";
  s.letters = true;
  s.runs = PluginSpec::Runs{0, false, false};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect back;
  back.keyframes = {{std::nullopt, {{Channel::Caret, px(1)}, {Channel::Opacity, px(1)}}, ""},
                    {.999, {{Channel::Caret, px(1)}, {Channel::Opacity, px(1)}}, ""},
                    {std::nullopt, {{Channel::Caret, px(0)}, {Channel::Opacity, px(0)}}, ""}};
  back.durationMs = keystroke;
  back.keystrokeMs = keystroke;
  back.reverse = true;
  back.fill = Fill::Forwards;
  exit.effects = {back};
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect type;
  type.keyframes = {{std::nullopt, {{Channel::Opacity, px(0)}}, ""},
                    {.001, {{Channel::Caret, px(1)}, {Channel::Opacity, px(1)}}, ""},
                    {.999, {{Channel::Caret, px(1)}, {Channel::Opacity, px(1)}}, ""},
                    {std::nullopt, {{Channel::Caret, px(0)}, {Channel::Opacity, px(1)}}, ""}};
  type.durationMs = keystroke;
  type.keystrokeMs = keystroke;
  type.afterLeaving = true;
  type.fill = Fill::Backwards;
  enter.effects = {type};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// A CSS colour as ARGB: "#rgb", "#rgba", "#rrggbb" or "#rrggbbaa" ('#'
// optional). Null for anything else (named colours, functions).
std::optional<uint32_t> cssColor(std::string v) {
  if (!v.empty() && v[0] == '#')
    v = v.substr(1);
  if (v.empty() || v.find_first_not_of("0123456789abcdefABCDEF") != std::string::npos)
    return std::nullopt;
  if (v.size() == 3 || v.size() == 4) {
    std::string wide;
    for (char c : v)
      wide += std::string(2, c);
    v = wide;
  }
  if (v.size() == 6)
    return 0xFF000000u | static_cast<uint32_t>(std::stoul(v, nullptr, 16));
  if (v.size() == 8) {
    auto rgba = static_cast<uint32_t>(std::stoul(v, nullptr, 16));
    return (rgba >> 8) | (rgba << 24);
  }
  return std::nullopt;
}
// plugins/neon: classic spread, every replaced run back to its boxes; new text
// flickers on like a tube catching (opacity and its glow in steps: off, a
// stutter, a hold, off again, then on), a little out of step with its
// neighbours (by index mod 3), the glow fading to none over the last step,
// sliding in from its layout move when it has one; leaving text buzzes off
// in half the morph, travelling with its anchor (C1, C8).
PluginSpec neonSpec(uint32_t color) {
  auto s = classicSpec();
  s.name = "neon";
  s.runs = PluginSpec::Runs{0, false, false};
  s.glows = true;
  s.glowColor = color;
  const Amount delta{0, 0, 0, 0, 1};
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  // glow(strength): 0 0 0.1·s em, 0 0 0.4·s em; none at 0.
  auto glow = [&](double v, const std::string &easing, std::vector<std::pair<Channel, Amount>> more = {}) {
    std::vector<std::pair<Channel, Amount>> values = {{Channel::Opacity, px(v)},
                                                      {Channel::Glow, Amount{0, .1 * v, 0, 0, 0}},
                                                      {Channel::GlowAlpha, px(v > 0 ? 1 : 0)}};
    values.insert(values.end(), more.begin(), more.end());
    return Keyframe{std::nullopt, values, easing};
  };
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect flicker;
  for (double o : {0., .7, .1, .9, .9, .2, 1.})
    flicker.keyframes.push_back(glow(o, "steps(1, end)"));
  // { opacity: 1, textShadow: none }
  flicker.keyframes.push_back({std::nullopt,
                               {{Channel::Opacity, px(1)}, {Channel::Glow, px(0)}, {Channel::GlowAlpha, px(0)}},
                               ""});
  flicker.duration = 1.6;
  flicker.indexCycle = std::pair{3, .08};
  flicker.fill = Fill::Backwards;
  Effect slide;
  slide.keyframes = {{std::nullopt, {{Channel::X, delta}, {Channel::Y, delta}}, ""},
                     {std::nullopt, {{Channel::X, px(0)}, {Channel::Y, px(0)}}, ""}};
  slide.easing = "ease-out";
  slide.fill = Fill::Backwards;
  slide.ifMoved = true;
  enter.effects = {flicker, slide};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect off;
  off.keyframes = {glow(1, "steps(1, end)"), glow(.3, "steps(1, end)"), glow(.8, ""),
                   {std::nullopt,
                    {{Channel::Opacity, px(0)}, {Channel::Glow, px(0)}, {Channel::GlowAlpha, px(0)},
                     {Channel::X, delta}, {Channel::Y, delta}},
                    ""}};
  off.duration = .5;
  off.fill = Fill::Both;
  exit.effects = {off};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/glitch: classic spread, every replaced run back to its boxes; new
// text comes through `cuts` hard cuts (C1 steps) of random bands, shoves and
// a chromatic split in `a` and `b` (C8), each smaller than the last, then a
// clean snap, over 0.8 of the morph; leaving text the same over 0.45, out to
// where its anchor goes, sometimes dimmed, gone at the end. Its keyframes are
// drawn per box from the seeded RNG (Effect::Glitch).
PluginSpec glitchSpec(uint32_t a, uint32_t b, int cuts) {
  auto s = classicSpec();
  s.name = "glitch";
  s.runs = PluginSpec::Runs{0, false, false};
  s.splitColors = std::pair{a, b};
  // The channels every frame sets, and its transform list (C5: translate,
  // skewX); the values are drawn per box.
  auto frames = [&](bool leaving) {
    Effect e;
    std::vector<std::pair<Channel, Amount>> named;
    for (auto c : {Channel::ClipTop, Channel::ClipBottom, Channel::ClipSides, Channel::Split,
                   Channel::Opacity})
      named.push_back({c, Amount{}});
    e.keyframes = {{std::nullopt, named, ""}, {std::nullopt, named, ""}};
    TransformFn skew;
    skew.kind = TransformFn::Kind::SkewX;
    e.transforms = {std::vector<TransformFn>{TransformFn{}, skew}, std::vector<TransformFn>{}};
    auto g = std::make_shared<Effect::Glitch>();
    g->cuts = cuts;
    g->leaving = leaving;
    e.glitch = g;
    return e;
  };
  Hook enter;
  enter.flipX = enter.flipY = false;
  Effect in = frames(false);
  in.duration = .8;
  in.fill = Fill::Backwards;
  enter.effects = {in};
  Hook exit;
  exit.flipX = exit.flipY = false;
  Effect out = frames(true);
  out.duration = .45;
  out.fill = Fill::Both;
  exit.effects = {out};
  s.animate[u"text"] = {enter, std::nullopt, exit, std::nullopt};
  return s;
}
// plugins/words: claims every word and cuts it whole; no hooks of its own.
PluginSpec wordsSpec() {
  PluginSpec s;
  s.name = "words";
  s.segmenter = [](Engine &) { return Engine::wordsPlugin(); };
  return s;
}
} // namespace

std::optional<PluginSpec> pluginNamed(const std::string &spec) {
  auto m = parseMember(spec);
  auto &name = m.name;
  if (name == "classic")
    return classicSpec();
  if (name == "words")
    return wordsSpec();
  if (name == "rows")
    return rowsSpec();
  if (name == "lookalike") {
    // Upstream's families and rate (45ms).
    std::vector<Text> families = {u"OQ\u00D80D\u03B8o\u00B0", u"Il1|!i\u00EDjJ", u"S5$sz2Z", u"B83&Ee",
                                  u"A4\u039BVvuUnm", u"G6bCc(", u"T7Yy+t", u"g9qpPR", u"a@d", u"hkKXx", u"rfF", u"wWM"};
    if (auto l = m.list("families"); l && !l->empty()) {
      families.clear();
      for (auto &f : *l)
        families.push_back(utf16(f));
    }
    double rate = 45;
    if (auto v = m.value("rate"); v && number(*v))
      rate = *number(*v);
    return lookalikeSpec(families, rate);
  }
  if (name == "scramble") {
    // Upstream's defaults: a-z 0-9, 40ms, 0.08.
    Text glyphs = u"abcdefghijklmnopqrstuvwxyz0123456789";
    if (auto v = m.value("glyphs"); v && !v->empty())
      glyphs = utf16(*v);
    double rate = 40, stagger = .08;
    if (auto v = m.value("rate"); v && number(*v))
      rate = *number(*v);
    if (auto v = m.value("stagger"); v && number(*v))
      stagger = *number(*v);
    return scrambleSpec(glyphs, rate, stagger);
  }
  if (name == "flap") {
    // Upstream's defaults: a space, A-Z, 0-9 and ':'; 6 flips.
    Text glyphs = u" ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:";
    if (auto v = m.value("glyphs"); v && !v->empty())
      glyphs = utf16(*v);
    int flips = 6;
    if (auto v = m.value("flips"); v && number(*v))
      flips = static_cast<int>(*number(*v));
    return flapSpec(glyphs, flips);
  }
  if (name == "reveal") {
    // Upstream's default stagger: 0.08 of the duration per character.
    double stagger = .08;
    if (auto v = m.value("stagger"); v && number(*v))
      stagger = *number(*v);
    return revealSpec(stagger);
  }
  if (name == "roll") {
    // Upstream's default direction: up.
    auto d = m.value("direction");
    return rollSpec(!(d && *d == "down"));
  }
  if (name == "neon") {
    // Upstream's default colour: currentColor (the text's own, 0 here).
    uint32_t color = 0;
    if (auto v = m.value("color"); v && *v != "currentColor")
      if (auto c = cssColor(*v))
        color = *c;
    return neonSpec(color);
  }
  if (name == "glitch") {
    // Upstream's defaults: #ff2a6d and #05d9e8, 7 cuts.
    uint32_t a = 0xFFFF2A6D, b = 0xFF05D9E8;
    if (auto l = m.list("colors"); l && l->size() == 2) {
      auto ca = cssColor((*l)[0]), cb = cssColor((*l)[1]);
      if (ca && cb) {
        a = *ca;
        b = *cb;
      }
    }
    int cuts = 7;
    if (auto v = m.value("cuts"); v && number(*v) && *number(*v) >= 1)
      cuts = static_cast<int>(*number(*v));
    return glitchSpec(a, b, cuts);
  }
  if (name == "stamp") {
    // Upstream's default lift: 1.8.
    double lift = 1.8;
    if (auto v = m.value("lift"); v && number(*v))
      lift = *number(*v);
    return stampSpec(lift);
  }
  if (name == "smoke") {
    // Upstream's default rise: 1.4em.
    double rise = 1.4;
    if (auto v = m.value("rise"); v && number(*v))
      rise = *number(*v);
    return smokeSpec(rise);
  }
  if (name == "squash") {
    // Upstream's defaults: stretch 0.5, hop "0.6em" (a CSS length: em or px).
    double stretch = .5;
    Amount hop{0, .6, 0, 0, 0};
    if (auto v = m.value("stretch"); v && number(*v))
      stretch = *number(*v);
    if (auto v = m.value("hop")) {
      std::string h = *v;
      bool isPx = h.size() > 2 && h.compare(h.size() - 2, 2, "px") == 0;
      bool isEm = h.size() > 2 && h.compare(h.size() - 2, 2, "em") == 0;
      if (isPx || isEm)
        if (auto n = number(h.substr(0, h.size() - 2)))
          hop = isPx ? Amount{0, 0, 0, 0, 0, 0, *n} : Amount{0, *n, 0, 0, 0};
    }
    return squashSpec(stretch, hop);
  }
  if (name == "typewriter") {
    // Upstream's default keystroke: 45ms.
    double keystroke = 45;
    if (auto v = m.value("keystroke"); v && number(*v) && *number(*v) >= 0)
      keystroke = *number(*v);
    return typewriterSpec(keystroke);
  }
  if (name == "countup") {
    // plugins/countup: classic spread, and its tween (C7). Upstream's
    // defaults: 1000ms, 24 steps.
    auto s = classicSpec();
    s.name = "countup";
    double time = 1000;
    int steps = 24;
    if (auto v = m.value("time"); v && number(*v))
      time = *number(*v);
    if (auto v = m.value("steps"); v && number(*v) && *number(*v) >= 1)
      steps = static_cast<int>(*number(*v));
    s.countup = std::pair{time, steps};
    return s;
  }
  if (name == "caseless")
    return caselessSpec();
  if (name == "tokens")
    return tokensSpec();
  if (name == "ripple") {
    // Upstream's default spread: 0.06 of the duration per letter.
    double spread = .06;
    if (auto v = m.value("spread"); v && number(*v))
      spread = *number(*v);
    return rippleSpec(spread);
  }
  if (name == "inflate") {
    // Upstream's defaults: overshoot 0.2, stagger 0.1 (shares).
    double overshoot = .2, stagger = .1;
    if (auto v = m.value("overshoot"); v && number(*v))
      overshoot = *number(*v);
    if (auto v = m.value("stagger"); v && number(*v))
      stagger = *number(*v);
    return inflateSpec(overshoot, stagger);
  }
  if (name == "blur") {
    BlurOptions o;
    if (auto v = m.value("amount"); v && em(*v))
      o.amountEm = *em(*v);
    if (auto v = m.value("rise"); v && em(*v))
      o.riseEm = *em(*v);
    if (auto v = m.value("stagger"); v && number(*v))
      o.stagger = *number(*v);
    return spreadClassic(blurPreset(o));
  }
  if (name == "slot") {
    auto d = m.value("direction");
    return spreadClassic(slotPreset(!(d && *d == "down")));
  }
  if (name == "slot-down")
    return spreadClassic(slotPreset(false));
  if (name == "wave") {
    WaveOptions o;
    if (auto v = m.value("height"); v && em(*v))
      o.heightEm = *em(*v);
    if (auto v = m.value("stagger"); v && number(*v))
      o.stagger = *number(*v);
    return spreadClassic(wavePreset(o));
  }
  if (name == "mask") {
    MaskOptions o;
    if (auto v = m.value("stagger"); v && number(*v))
      o.stagger = *number(*v);
    if (auto v = m.value("clear"); v && number(*v))
      o.clear = *number(*v);
    if (auto v = m.value("cascade"))
      o.lineCascade = *v == "line";
    if (auto v = m.value("letters"))
      o.letters = *v == "true";
    if (auto v = m.value("bounce"))
      o.bounce = *v == "true";
    auto from = m.value("from");
    o.fromAbove = from && *from == "above";
    o.fromLeft = from && *from == "left";
    o.fromRight = from && *from == "right";
    // Upstream's tilt: degrees.
    if (auto v = m.value("tilt"); v && number(*v))
      o.tilt = *number(*v);
    auto s = spreadClassic(maskPreset(o));
    if (from && *from == "fn") {
      // A function (upstream keys it "fn"): the platform calls it per change
      // and passes the side; below until it does.
      for (auto [name, above, left, right] : {std::tuple{"below", false, false, false}, {"above", true, false, false},
                                              {"left", false, true, false}, {"right", false, false, true}}) {
        MaskOptions v = o;
        v.fromAbove = above;
        v.fromLeft = left;
        v.fromRight = right;
        s.sides[name] = std::make_shared<const PluginSpec>(spreadClassic(maskPreset(v)));
      }
    }
    if (from && *from == "auto") {
      // Upstream went(): below as the figure rises, from above as it falls.
      MaskOptions down = o;
      down.fromAbove = true;
      s.whenDown = std::make_shared<const PluginSpec>(spreadClassic(maskPreset(down)));
    }
    return s;
  }
  if (name == "odometer") {
    auto t = m.value("trend");
    int trend = t && *t == "up" ? 1 : t && *t == "down" ? 2 : 0;
    auto s = odometerSpec(trend, true);
    // The latest figure went down: its leaving places go down too.
    s.whenDown = std::make_shared<const PluginSpec>(odometerSpec(trend, false));
    return s;
  }
  if (name == "counter") {
    // A host app's counting label; mode: roll (its default), direction
    // (rollFollowingValueDirection), shift or none.
    auto v = m.value("mode");
    int mode = v && *v == "direction" ? 1 : v && *v == "shift" ? 2 : v && *v == "none" ? 3 : 0;
    return counterSpec(mode);
  }
  if (name == "trend") {
    // "#rrggbb" (or "rrggbb"); the defaults otherwise.
    auto colour = [&](const char *key, uint32_t fallback) {
      auto v = m.value(key);
      if (!v)
        return fallback;
      std::string h = *v;
      if (!h.empty() && h[0] == '#')
        h = h.substr(1);
      if (h.size() != 6 || h.find_first_not_of("0123456789abcdefABCDEF") != std::string::npos)
        return fallback;
      return 0xFF000000u | static_cast<uint32_t>(std::stoul(h, nullptr, 16));
    };
    return trendSpec(colour("up", 0xFF4ADE80), colour("down", 0xFFFF6B6B));
  }
  return std::nullopt;
}

// index.ts:1614 hook(): `animate` over `kinds`, hook by hook, plugin by plugin.
HookSource hookOf(const std::vector<PluginSpec> &plugins, const Text &kind, Phase phase) {
  auto *owner = ownerOf(plugins, kind);
  for (auto &p : plugins) {
    if (auto a = p.animate.find(kind); a != p.animate.end() && phaseOf(a->second, phase))
      return {&p, true};
    if (owner == &p && phaseOf(p.kinds.at(kind), phase))
      return {&p, false};
  }
  return {};
}

// index.ts:1490 decorate(): both, so a "*" doesn't silence a kind's own.
std::vector<std::pair<const PluginSpec *, Text>>
decorationsOf(const std::vector<PluginSpec> &plugins, const Text &kind, Phase phase) {
  std::vector<std::pair<const PluginSpec *, Text>> out;
  for (auto &p : plugins)
    for (const Text &key : {kind, Text(u"*")})
      if (auto d = p.decorate.find(key); d != p.decorate.end() && !tweensOf(d->second, phase).empty())
        out.push_back({&p, key});
  return out;
}

// index.ts:1423 claimRuns(): the first claimer takes the run.
RunClaim claimRun(const std::vector<PluginSpec> &plugins, size_t length, Phase side) {
  for (auto &p : plugins)
    if (p.runs && length >= p.runs->min)
      return {&p, side == Phase::Enter ? p.runs->enter : side == Phase::Exit && p.runs->exit};
  return {};
}

std::shared_ptr<const Preset> resolvePlugins(const std::vector<PluginSpec> &plugins) {
  auto p = std::make_shared<Preset>();
  // The engine's own motion where no plugin has a hook (index.ts move()'s
  // fallbacks): an arriving box just appears, a leaving one just goes, and a
  // staying one slides as animateEnterOrPersist (classic's persist).
  KindSpec engine = classicPreset().kinds.at(u"text");
  engine.enter = Hook{};
  engine.enter.flipX = engine.enter.flipY = false;
  engine.exit = Hook{};
  engine.exit.flipX = engine.exit.flipY = false;
  engine.exit.tweens = {{Channel::Opacity, Amount{}, Amount{}, 0, 0, false, [](double t) { return t; }}};
  std::set<Text> kinds{u"text"};
  for (auto &pl : plugins) {
    for (auto &[k, _] : pl.kinds)
      kinds.insert(k);
    for (auto &[k, _] : pl.animate)
      kinds.insert(k);
    for (auto &[k, _] : pl.decorate)
      if (k != u"*")
        kinds.insert(k);
  }
  for (auto &kind : kinds) {
    // The slot: an override's that masks the kind, else its owner's.
    KindSpec k;
    bool found = false;
    for (auto &pl : plugins)
      if (auto a = pl.animate.find(kind); !found && a != pl.animate.end() && a->second.slot) {
        k = *a->second.slot;
        found = true;
      }
    if (auto *owner = ownerOf(plugins, kind); !found && owner && owner->kinds.at(kind).slot)
      k = *owner->kinds.at(kind).slot;
    for (auto phase : {Phase::Enter, Phase::Persist, Phase::Exit}) {
      auto src = hookOf(plugins, kind, phase);
      Hook h = src.plugin ? *phaseOf(src.animate ? src.plugin->animate.at(kind) : src.plugin->kinds.at(kind), phase)
                          : hookIn(engine, phase);
      for (auto &[pl, key] : decorationsOf(plugins, kind, phase))
        for (auto &t : tweensOf(pl->decorate.at(key), phase))
          h.tweens.push_back(t);
      // Its text-changed variant (C2) runs the same decorations.
      if (h.changed) {
        auto changed = std::make_shared<Hook>(*h.changed);
        for (auto &[pl, key] : decorationsOf(plugins, kind, phase))
          for (auto &t : tweensOf(pl->decorate.at(key), phase))
            changed->tweens.push_back(t);
        h.changed = changed;
      }
      hookIn(k, phase) = std::move(h);
    }
    p->kinds[kind] = std::move(k);
  }
  bool eased = false, tinted = false, segmented = false;
  std::vector<std::function<SegmentPlugin(Engine &)>> segmenters;
  for (auto &pl : plugins) {
    p->letters = p->letters || pl.letters;
    p->maxShift = std::min(p->maxShift, pl.maxShift);
    if (!eased && (pl.spring || pl.ease)) {
      p->spring = pl.spring;
      p->ease = pl.ease;
      eased = true;
    }
    if (!p->fold && pl.fold)
      p->fold = pl.fold;
    if (!tinted && (pl.tintUp || pl.tintDown)) {
      p->tintUp = pl.tintUp;
      p->tintDown = pl.tintDown;
      tinted = true;
    }
    p->rows = p->rows || pl.rows;
    p->faces = p->faces || pl.faces;
    // upstream plugins.find(p => p.tween): the first plugin's tween.
    if (!p->countup && pl.countup)
      p->countup = pl.countup;
    if (pl.segmenter) {
      if (!segmented) {
        p->odometer = pl.odometer;
        p->odometerTrend = pl.odometerTrend;
        segmented = true;
      }
      segmenters.push_back(pl.segmenter);
    }
  }
  p->segmenters = std::move(segmenters);
  auto runs = claimRun(plugins, Transition::kGroupMin, Phase::Enter);
  p->groups = runs.moves && claimRun(plugins, Transition::kGroupMin, Phase::Exit).moves;
  // What moves plain text in sets what its hooks read.
  auto *mover = hookOf(plugins, u"text", Phase::Enter).plugin;
  // C8 colours: the mover's, else the first plugin's with any.
  if (mover && (mover->glows || mover->splitColors)) {
    p->glowColor = mover->glowColor;
    p->splitColors = mover->splitColors;
  } else {
    bool glowed = false;
    for (auto &pl : plugins) {
      if (!glowed && pl.glows) {
        p->glowColor = pl.glowColor;
        glowed = true;
      }
      if (!p->splitColors && pl.splitColors)
        p->splitColors = pl.splitColors;
    }
  }
  if (mover) {
    p->stagger = mover->stagger;
    p->staggerSpan = mover->staggerSpan;
    p->staggerByLine = mover->staggerByLine;
    p->placeSlide = mover->placeSlide;
    p->prefixFade = mover->prefixFade;
    p->prefixFadeWithFill = mover->prefixFadeWithFill;
    p->pointNudge = mover->pointNudge;
    p->runs = mover->joinRuns;
  }
  // The first plugin's name, then each later one that decorates.
  for (size_t i = 0; i < plugins.size(); ++i)
    if (i == 0 || !plugins[i].decorate.empty())
      p->name += (i ? "|" : "") + plugins[i].name;
  // A plugin that plays differently as the figure goes down: the same list
  // with it in its place.
  // A plugin whose `from` is a function: the list per side, it in its place.
  std::set<std::string> sideNames;
  for (auto &pl : plugins)
    for (auto &[name, _] : pl.sides)
      sideNames.insert(name);
  for (auto &name : sideNames) {
    auto list = plugins;
    for (auto &pl : list)
      if (auto it = pl.sides.find(name); it != pl.sides.end())
        pl = *it->second;
    p->sides[name] = resolvePlugins(list);
  }
  if (std::any_of(plugins.begin(), plugins.end(), [](auto &pl) { return bool(pl.whenDown); })) {
    auto down = plugins;
    for (auto &pl : down)
      if (pl.whenDown)
        pl = *pl.whenDown;
    p->whenDown = resolvePlugins(down);
  }
  return p;
}

namespace {
// fill's colours: "colors=7B61FF,%237B61FF" (RRGGBB or AARRGGBB, '#' optional).
std::vector<uint32_t> fillColors(const Member &member) {
  std::vector<uint32_t> out;
  auto list = member.list("colors");
  if (!list)
    return out;
  for (auto c : *list) {
    if (!c.empty() && c[0] == '#')
      c = c.substr(1);
    bool hex = (c.size() == 6 || c.size() == 8) && c.find_first_not_of("0123456789abcdefABCDEF") == std::string::npos;
    if (!hex)
      return {};
    uint32_t v = static_cast<uint32_t>(std::stoul(c, nullptr, 16));
    out.push_back(c.size() == 6 ? 0xFF000000u | v : v);
  }
  return out;
}
} // namespace

std::optional<Composition> composeNamed(const std::string &spec) {
  // Markers and fill are taken out of the list; what remains (looks, trend,
  // words) composes as upstream's plugins do, so they never change what moves.
  Composition c;
  bool trend = false;
  std::vector<std::string> kept;
  size_t at = 0;
  while (true) {
    size_t bar = spec.find('|', at);
    std::string member = spec.substr(at, bar == std::string::npos ? std::string::npos : bar - at);
    auto m = parseMember(member);
    if (m.name == "figure") {
      c.markers.push_back("figure");
    } else if (m.name == "fill") {
      c.fill = fillColors(m);
      if (c.fill.empty())
        return std::nullopt;
    } else {
      trend = trend || m.name == "trend";
      kept.push_back(member);
    }
    if (bar == std::string::npos)
      break;
    at = bar + 1;
  }
  c.trend = trend;
  // Under a fill, trend's flash isn't drawn (they don't compose yet): its
  // members leave the list (a lone trend still moves as classic).
  std::vector<PluginSpec> plugins;
  for (auto &member : kept) {
    bool isTrend = parseMember(member).name == "trend";
    auto spec = pluginNamed(isTrend && !c.fill.empty() ? std::string("classic") : member);
    if (!spec)
      return std::nullopt;
    plugins.push_back(std::move(*spec));
  }
  if (plugins.empty())
    plugins.push_back(classicSpec());
  c.look = resolvePlugins(plugins);
  return c;
}

std::shared_ptr<const Preset> presetNamed(const std::string &spec) {
  auto c = composeNamed(spec);
  return c ? c->look : nullptr;
}


namespace {
using Places = std::map<Text, std::pair<double, double>>;
// counter (reference counting label.didChangeRenderedContent):
// where a figure's new places start and where lost ones go. A new whole digit
// comes out from behind the old first whole digit, a zero's width further left
// for each new one before it; a new fraction digit from past the old last
// character of the figure; a new decimal point from just past the old last
// whole digit. A lost whole digit goes back behind the new first one. Zero
// widths are each box's own (its style's "0"). Everything else arrives and
// leaves where it stands.
//
// Only for a single figure on both sides (by the figure parts, marker or not):
// across several figures, or none, nothing slides from places. Anchors never
// leave the figure, so text around it doesn't move its places.
void placeSlides(const std::vector<Box> &before, const std::vector<Box> &after,
                 const NumberSymbols &symbols, Places &enters, Places &exits) {
  enum Place { Outside, Whole, Fraction, Point, Other };
  auto places = [&](const std::vector<Box> &boxes, std::vector<Place> &out) {
    Text text;
    std::vector<uint32_t> at;
    for (auto &b : boxes) {
      at.push_back(static_cast<uint32_t>(text.size()));
      text += b.segment.text;
    }
    auto marks = figureMarks(text, symbols);
    int figures = 0;
    uint32_t lo = UINT32_MAX, hi = 0;
    for (auto &m : marks) {
      figures += m.name == "figure.whole";
      lo = std::min(lo, m.start);
      hi = std::max(hi, m.end);
    }
    if (figures != 1)
      return false;
    auto in = [&](uint32_t i, const char *name) {
      for (auto &m : marks)
        if (m.name == name && m.start <= i && i < m.end)
          return true;
      return false;
    };
    for (size_t i = 0; i < boxes.size(); ++i) {
      uint32_t a = at[i];
      auto &t = boxes[i].segment.text;
      bool digit = t.size() == 1 && t[0] >= u'0' && t[0] <= u'9';
      Place p = Outside;
      if (a >= lo && a < hi) {
        if (in(a, "figure.point"))
          p = Point;
        else if (digit && in(a, "figure.fraction"))
          p = Fraction;
        else if (digit && in(a, "figure.whole") && !in(a, "figure.group"))
          p = Whole;
        else
          p = Other;
      }
      out.push_back(p);
    }
    return true;
  };
  std::vector<Place> was, now;
  if (!places(before, was) || !places(after, now))
    return;
  std::set<Text> oldIds, newIds;
  for (auto &b : before)
    oldIds.insert(b.segment.id);
  for (auto &b : after)
    newIds.insert(b.segment.id);
  const Box *oldWhole = nullptr, *oldLastWhole = nullptr, *oldLast = nullptr;
  for (size_t i = 0; i < before.size(); ++i) {
    if (was[i] == Outside)
      continue;
    if (was[i] == Whole) {
      if (!oldWhole)
        oldWhole = &before[i];
      oldLastWhole = &before[i];
    }
    oldLast = &before[i];
  }
  double wholeIn = 0, fractionIn = 0;
  for (size_t i = 0; i < after.size(); ++i) {
    auto &b = after[i];
    if (oldIds.count(b.segment.id))
      continue;
    if (now[i] == Whole && oldWhole)
      enters[b.segment.id] = {oldWhole->x - (wholeIn += b.zeroAdvance), b.y};
    else if (now[i] == Fraction && oldLast)
      enters[b.segment.id] = {oldLast->x + (fractionIn += b.zeroAdvance), b.y};
    else if (now[i] == Point && oldLastWhole)
      enters[b.segment.id] = {oldLastWhole->x + oldLastWhole->zeroAdvance, b.y};
  }
  const Box *newWhole = nullptr;
  for (size_t i = 0; i < after.size() && !newWhole; ++i)
    if (now[i] == Whole)
      newWhole = &after[i];
  // Leftwards: the leftmost lost digit goes furthest.
  std::vector<size_t> lost;
  for (size_t i = 0; i < before.size(); ++i)
    if (was[i] == Whole && !newIds.count(before[i].segment.id))
      lost.push_back(i);
  if (newWhole)
    for (size_t k = 0; k < lost.size(); ++k) {
      double far = 0;
      for (size_t j = k; j < lost.size(); ++j)
        far += before[lost[j]].zeroAdvance;
      exits[before[lost[k]].segment.id] = {newWhole->x - far, before[lost[k]].y};
    }
}
} // namespace

Text joinedId(const Segments &parts) {
  // Built char by char: a "\0l" literal would stop at its NUL.
  Text id{u'\0', u'l'};
  for (size_t i = 0; i < parts.size(); ++i) {
    if (i)
      id += u'\0';
    id += parts[i].id;
  }
  return id;
}

Session::Session(Platform p)
    : engine(std::move(p)), look(presetNamed("classic")) {
  composed.look = look;
  motion.preset = look;
}

void Session::setPreset(std::shared_ptr<const Preset> preset) {
  if (!preset)
    throw std::invalid_argument("missing preset");
  look = std::move(preset);
  composed = Composition{look, {}, false, {}};
  motion.preset = look;
}

void Session::setComposition(Composition c) {
  if (!c.look)
    throw std::invalid_argument("missing preset");
  composed = std::move(c);
  look = composed.look;
  motion.preset = look;
}

std::vector<Mark> Session::marks(const Text &text) const {
  return marksOf(composed.markers, text, NumberSymbols{engine.decimal(), engine.group()});
}

namespace {
bool isSpace(const Segment &s) { return s.text == u"\u00A0"; }

// Upstream went(): whether the first figure (-?\d[\d,]*(\.\d+)?) went down.
// False when either side has none, or they are equal.
std::optional<double> firstFigure(const Text &t) {
  for (size_t i = 0; i < t.size(); ++i) {
    bool neg = t[i] == u'-' && i + 1 < t.size() && t[i + 1] >= u'0' && t[i + 1] <= u'9';
    if (!(t[i] >= u'0' && t[i] <= u'9') && !neg)
      continue;
    std::string digits = neg ? "-" : "";
    size_t j = neg ? i + 1 : i;
    for (; j < t.size() && ((t[j] >= u'0' && t[j] <= u'9') || t[j] == u','); ++j)
      if (t[j] != u',')
        digits += static_cast<char>(t[j]);
    if (j + 1 < t.size() && t[j] == u'.' && t[j + 1] >= u'0' && t[j + 1] <= u'9') {
      digits += '.';
      for (++j; j < t.size() && t[j] >= u'0' && t[j] <= u'9'; ++j)
        digits += static_cast<char>(t[j]);
    }
    return std::stod(digits);
  }
  return std::nullopt;
}
// JavaScript's Number() of the text's digits, '.' and '-' (NaN, here none, when
// that is not one number).
std::optional<double> trendFigure(const Text &t) {
  std::string s;
  for (auto c : t)
    if ((c >= u'0' && c <= u'9') || c == u'.' || c == u'-')
      s += static_cast<char>(c);
  static const std::regex number(R"(^-?(\d+\.?\d*|\.\d+)$)");
  if (s.empty() || !std::regex_match(s, number))
    return std::nullopt;
  return std::stod(s);
}

bool wentDown(const Text &from, const Text &to) {
  auto a = firstFigure(from), b = firstFigure(to);
  return a && b && *b < *a;
}

// Upstream stableRuns: every stretch of segments that keeps its order and its
// text from one value to the next, on both sides, within a line, starting and
// ending on a word. Spaces count as kept between kept words, whatever their
// IDs.
void stableRuns(const Segments &before, const Segments &after,
                std::vector<std::pair<size_t, size_t>> &runsBefore,
                std::vector<std::pair<size_t, size_t>> &runsAfter) {
  std::map<Text, size_t> at;
  for (size_t i = 0; i < before.size(); ++i)
    at.emplace(before[i].id, i);
  auto same = [](const Segment &x, const Segment &y) {
    return x.text != u"\n" && y.text != u"\n" &&
           ((isSpace(x) && isSpace(y)) || (x.id == y.id && x.text == y.text));
  };
  for (size_t i = 0; i < after.size();) {
    auto o = at.find(after[i].id);
    if (o == at.end() || isSpace(after[i]) ||
        !same(after[i], before[o->second])) {
      ++i;
      continue;
    }
    size_t a = i, b = o->second;
    while (a + 1 < after.size() && b + 1 < before.size() &&
           same(after[a + 1], before[b + 1])) {
      ++a;
      ++b;
    }
    while (a > i && isSpace(after[a])) {
      --a;
      --b;
    }
    if (a > i) {
      runsAfter.push_back({i, a});
      runsBefore.push_back({o->second, b});
    }
    i = a + 1;
  }
}

// A run is one box, so it can't wrap. Upstream's run is one inline box that the
// text wraps around; here the text wraps on its own, so cut a run wherever it
// changes line on either side, then keep the pieces that still span two words.
void cutAtWraps(std::vector<std::pair<size_t, size_t>> &after,
                std::vector<std::pair<size_t, size_t>> &before,
                const Segments &segs, const std::vector<Box> &now,
                const std::vector<Box> *was) {
  auto wraps = [](const std::vector<Box> &boxes, size_t i) {
    const Box &a = boxes[i], &b = boxes[i + 1];
    return std::abs(b.y - a.y) > std::min(a.height, b.height) / 2;
  };
  bool paired = before.size() == after.size();
  std::vector<std::pair<size_t, size_t>> cutAfter, cutBefore;
  for (size_t r = 0; r < after.size(); ++r) {
    auto [i, last] = after[r];
    size_t o = paired ? before[r].first : 0;
    auto keep = [&](size_t a, size_t b) {
      while (b > a && isSpace(segs[b]))
        --b;
      while (a < b && isSpace(segs[a]))
        ++a;
      if (b > a) {
        cutAfter.push_back({a, b});
        if (paired)
          cutBefore.push_back({o + (a - i), o + (b - i)});
      }
    };
    size_t from = i;
    for (size_t k = i; k < last; ++k)
      if (wraps(now, k) || (paired && was && wraps(*was, o + (k - i)))) {
        keep(from, k);
        from = k + 1;
      }
    keep(from, last);
  }
  after = std::move(cutAfter);
  if (paired)
    before = std::move(cutBefore);
}

// Upstream intactRuns: mid-morph, the runs already drawn whole that the new
// value still holds intact, where each one now sits.
std::vector<std::pair<size_t, size_t>>
intactRuns(const std::map<Text, Segments> &whole, const Segments &after) {
  std::map<Text, size_t> at;
  for (size_t i = 0; i < after.size(); ++i)
    at.emplace(after[i].id, i);
  std::vector<std::pair<size_t, size_t>> ranges;
  for (auto &[id, run] : whole) {
    auto start = at.find(run.front().id);
    if (start == at.end())
      continue;
    bool intact = true;
    for (size_t k = 0; k < run.size() && intact; ++k) {
      size_t i = start->second + k;
      intact = i < after.size() && after[i].text == run[k].text &&
               (isSpace(run[k]) || after[i].id == run[k].id);
    }
    if (intact)
      ranges.push_back({start->second, start->second + run.size() - 1});
  }
  std::sort(ranges.begin(), ranges.end());
  return ranges;
}

// Joins runs, then neighbours drawn as one glyph (upstream joinRuns, then
// ligate), into boxes: their union. A run is IDed by joinedId over its parts
// (spaces aside); a ligature by joinedId over what it joins, a run counting as
// its own ID.
std::vector<Box> joinBoxes(const std::vector<Box> &parts, const Segments &segs,
                           const std::vector<std::pair<size_t, size_t>> &runs,
                           const std::vector<bool> &joinsNext,
                           std::vector<Session::Group> *groups,
                           std::map<Text, Segments> *runParts) {
  struct Span {
    Segment segment;
    Box box;
    size_t first, last;
  };
  auto unite = [&](Box &b, const Box &with) {
    double right = std::max(b.x + b.width, with.x + with.width);
    double bottom = std::max(b.y + b.height, with.y + with.height);
    b.x = std::min(b.x, with.x);
    b.y = std::min(b.y, with.y);
    b.width = right - b.x;
    b.height = bottom - b.y;
  };
  // Runs first.
  std::vector<Span> spans;
  std::map<size_t, size_t> starts(runs.begin(), runs.end());
  for (size_t i = 0; i < segs.size();) {
    auto r = starts.find(i);
    size_t last = r == starts.end() ? i : r->second;
    Span span{segs[i], parts[i], i, last};
    if (last > i) {
      Segments idParts;
      for (size_t k = i; k <= last; ++k)
        if (!isSpace(segs[k]))
          idParts.push_back(segs[k]);
      span.segment = {joinedId(idParts), {}, segs[i].kind};
      for (size_t k = i; k <= last; ++k) {
        span.segment.text += segs[k].text;
        unite(span.box, parts[k]);
      }
      if (runParts)
        (*runParts)[span.segment.id] =
            Segments(segs.begin() + i, segs.begin() + last + 1);
    }
    spans.push_back(std::move(span));
    i = last + 1;
  }
  // Then ligatures, across spans: the flag of a span's last segment.
  std::vector<Box> out;
  if (groups)
    groups->clear();
  for (size_t k = 0; k < spans.size();) {
    size_t j = k;
    while (j + 1 < spans.size() && !joinsNext.empty() &&
           joinsNext[spans[j].last] && spans[j].segment.text != u"\n" &&
           spans[j + 1].segment.text != u"\n")
      ++j;
    Span joined = spans[k];
    if (j > k) {
      Segments idParts;
      for (size_t m = k; m <= j; ++m)
        idParts.push_back(spans[m].segment);
      joined.segment = {joinedId(idParts), {}, spans[k].segment.kind};
      for (size_t m = k; m <= j; ++m) {
        joined.segment.text += spans[m].segment.text;
        unite(joined.box, spans[m].box);
      }
      joined.last = spans[j].last;
    }
    joined.box.segment = joined.segment;
    if (groups)
      groups->push_back({joined.segment.id, joined.segment.text,
                         joined.segment.kind, joined.first, joined.last});
    out.push_back(joined.box);
    k = j + 1;
  }
  return out;
}
} // namespace

const Segments &Session::setText(const Text &text, double now,
                                 std::optional<int> cursor,
                                 const std::vector<Text> &rowKeys) {
  Options options;
  options.letters = look->letters;
  options.fold = look->fold;
  // The list's segmenters, in order; a preset built by hand segments figures
  // as it always has.
  if (look->segmenters) {
    options.plugins.emplace();
    for (auto &make : *look->segmenters)
      options.plugins->push_back(make(engine));
  } else
    options.plugins = {look->odometer ? engine.odometerPlugin(look->odometerTrend)
                                      : engine.numbersPlugin()};
  options.maxShift = look->maxShift;
  options.cursor = cursor;
  split.clear();
  runsAfter.clear();
  runsBefore.clear();
  // C3 whole(): rows cut the whole value by lines, known by their keys.
  auto cutRows = [&] {
    auto rows = engine.rows(text, shown, rowKeys, keyOf);
    keyOf.clear();
    size_t line = 0;
    for (auto &s : rows)
      if (s.kind == u"row") {
        if (line < rowKeys.size())
          keyOf[s.id] = rowKeys[line];
        ++line;
      }
    return rows;
  };
  if (shown.empty() && !laidOut) {
    shown = look->rows ? cutRows() : look->faces ? engine.faces(text, shown) : engine.segment(text, options);
    return shown;
  }
  // Segments hold spaces as no-break spaces (upstream's spaced()): compare with
  // those folded.
  auto fold = [](Text t) {
    std::replace(t.begin(), t.end(), u'\u00A0', u' ');
    return t;
  };
  Text current;
  for (auto &s : shown)
    current += s.text;
  same = laidOut && fold(text) == fold(current);
  if (same)
    return shown;
  // trend: upstream figure(): the digits, '.' and '-' of each side as one number.
  if (look->tintUp || look->tintDown) {
    auto a = trendFigure(current), b = trendFigure(text);
    tintNow = !a || !b || *a == *b ? 0 : *b > *a ? look->tintUp : look->tintDown;
  }
  // from: "auto": the look for the way the value's first figure went.
  if (!look->odometer)
    motion.preset = look->whenDown && wentDown(current, text) ? look->whenDown : look;
  // from: a function: the look for the side it picked.
  if (auto it = look->sides.find(side); it != look->sides.end())
    motion.preset = it->second;
  Diff d;
  if (look->rows)
    d.segments = cutRows();
  else if (look->faces)
    d.segments = engine.faces(text, shown);
  else
    d = engine.diff(shown, text, options);
  lastShown = std::move(shown);
  shown = std::move(d.segments);
  if (look->odometer) {
    // The way the latest figure's wheels turn (their kind); text with no figure
    // keeps the last.
    for (auto &s : shown)
      if (s.kind == u"wheel-down" || s.kind == u"wheel-up") {
        motion.preset = s.kind == u"wheel-down" && look->whenDown ? look->whenDown : look;
        break;
      }
  }
  split = std::move(d.splits);
  if (laidOut && !std::isnan(now) && look->runs) {
    if (!transition.active(now))
      stableRuns(lastShown, shown, runsBefore, runsAfter);
    else
      runsAfter = intactRuns(runParts, shown);
  }
  return shown;
}

void Session::layout(std::vector<Box> geometry, double now,
                     const std::map<Text, Box> &letters,
                     const std::vector<bool> &joinsNext) {
  if (geometry.size() != shown.size())
    throw std::invalid_argument("one box per segment");
  if (!joinsNext.empty() && joinsNext.size() != shown.size())
    throw std::invalid_argument("one join flag per segment");
  for (size_t i = 0; i < shown.size(); ++i)
    geometry[i].segment = shown[i];
  auto parts = geometry;
  if (!runsAfter.empty())
    cutAtWraps(runsAfter, runsBefore, shown, parts,
               lastParts.size() == lastShown.size() ? &lastParts : nullptr);
  std::map<Text, Segments> nextRunParts;
  geometry =
      joinBoxes(parts, shown, runsAfter, joinsNext, &drawn, &nextRunParts);
  // From rest, upstream splits the old text into the same runs before it
  // measures (readSplit): the old side's runs are one box each too, at rest.
  if (laidOut && !runsBefore.empty() && lastParts.size() == lastShown.size()) {
    auto old = joinBoxes(lastParts, lastShown, runsBefore, lastJoins, nullptr,
                         nullptr);
    transition.reset(old, motion);
  }
  if (!laidOut || (same && !transition.active(now)))
    transition.reset(geometry, motion);
  else if (same)
    transition.update(geometry, now, motion);
  else {
    Transition::Splits from;
    // upstream `reopened`: mid-morph, a run drawn whole that this change
    // doesn't keep goes back to its parts, each carrying on from the run's
    // pose where it sat inside it.
    if (transition.active(now) && lastParts.size() == lastShown.size()) {
      std::set<Text> kept;
      for (auto &g : drawn)
        kept.insert(g.id);
      std::map<Text, size_t> at;
      for (size_t i = 0; i < lastShown.size(); ++i)
        at.emplace(lastShown[i].id, i);
      for (auto &[run, parts] : runParts)
        if (!kept.count(run))
          for (auto &part : parts)
            if (auto i = at.find(part.id); i != at.end()) {
              Box b = lastParts[i->second];
              b.segment = part;
              from.emplace(part.id, std::pair{run, b});
            }
    }
    for (auto &[word, parts] : split)
      for (auto &letter : parts)
        if (auto box = letters.find(letter.id); box != letters.end()) {
          Box b = box->second;
          b.segment = letter;
          from.emplace(letter.id, std::pair{word, b});
        }
    Places enters, exits;
    if (motion.preset && motion.preset->placeSlide && lastParts.size() == lastShown.size())
      placeSlides(lastParts, parts, NumberSymbols{engine.decimal(), engine.group()}, enters, exits);
    transition.update(geometry, now, motion, exits, from, enters);
  }
  laidOut = true;
  // A re-render changes nothing: the runs drawn whole stay what they were.
  if (!same)
    runParts = std::move(nextRunParts);
  lastParts = std::move(parts);
  lastJoins =
      joinsNext.empty() ? std::vector<bool>(shown.size(), false) : joinsNext;
}

std::vector<Frame> Session::sample(double now) const {
  return transition.sample(now);
}
bool Session::active(double now) const { return transition.active(now); }
} // namespace torph
