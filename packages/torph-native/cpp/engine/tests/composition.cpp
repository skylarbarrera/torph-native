// The composition model (Session.hpp PluginSpec, hookOf, decorationsOf,
// claimRun, resolvePlugins), plugin segmentation (Engine SegmentPlugin), the
// words plugin and the encoded member strings.
#include "Session.hpp"
#include "legacy/compose.hpp"
#include <cassert>
#include <cstdio>
#include <iostream>
#include <set>
#include <sstream>
using namespace torph;

static int failures = 0;
#define CHECK(c)                                                               \
  do {                                                                         \
    if (!(c)) {                                                                \
      std::cerr << __FILE__ << ":" << __LINE__ << ": " #c "\n";                \
      ++failures;                                                              \
    }                                                                          \
  } while (0)

static Platform latin() {
  return {[](const Text &s, bool byWord) {
            std::vector<Text> out;
            if (!byWord) {
              for (auto c : s)
                out.push_back(Text(1, c));
              return out;
            }
            Text run;
            for (auto c : s) {
              bool space = c == u' ';
              if (!run.empty() && (run.back() == u' ') != space) {
                out.push_back(run);
                run.clear();
              }
              run += c;
            }
            if (!run.empty())
              out.push_back(run);
            return out;
          },
          [](char16_t c) { return c == u'$'; }, u"."};
}
static std::string utf8(const Text &t) {
  std::string s;
  for (auto c : t)
    if (c == u'\0')
      s += "\\0";
    else if (c == u' ')
      s += "_";
    else
      s += static_cast<char>(c);
  return s;
}

// ---- Every look's preset, as the old composition built it ----------------
static std::string curve(const Curve &c) {
  if (!c)
    return "-";
  std::ostringstream o;
  for (double t : {0., .1, .25, .5, .75, .9, 1.})
    o << c(t) << ",";
  return o.str();
}
static std::string amount(const std::optional<Amount> &a) {
  if (!a)
    return "-";
  std::ostringstream o;
  o << a->px << "/" << a->em << "/" << a->clear << "/" << a->box;
  return o.str();
}
// `only`: just these kinds (none: all of them).
static std::string fingerprint(const Preset &p, const std::set<Text> &only = {}) {
  std::ostringstream o;
  o.precision(12);
  o << "letters " << p.letters << " maxShift " << p.maxShift << " groups " << p.groups
    << " stagger " << p.stagger << "/" << p.staggerSpan << "/" << p.staggerByLine << " tint "
    << p.tintUp << "/" << p.tintDown << " odometer " << p.odometer << "/" << p.odometerTrend
    << " slide " << p.placeSlide << p.prefixFade << p.prefixFadeWithFill << p.pointNudge << p.runs;
  if (p.spring)
    o << " spring " << p.spring->stiffness << "/" << p.spring->damping << "/" << p.spring->mass;
  if (p.ease)
    o << " ease " << p.ease->first << " " << curve(p.ease->second);
  for (auto &[name, k] : p.kinds) {
    if (!only.empty() && !only.count(name))
      continue;
    o << "\n kind " << utf8(name) << " slot " << k.slot << k.feather << " ink " << utf8(k.ink) << " "
      << k.slotInset << " wheel " << k.wheel << k.wheelSpacing << k.wheelByDigit << k.wheelOnEnter;
    for (auto *h : {&k.enter, &k.persist, &k.exit}) {
      o << "\n  hook " << h->flipX << h->flipY << " " << h->flipDuration << " " << curve(h->flipCurve)
        << h->flipStagger << h->lingers;
      for (auto &t : h->tweens)
        o << "\n   " << int(t.channel) << " " << amount(t.from) << " " << amount(t.to) << " "
          << t.duration << " " << t.delay << " " << t.stagger << " " << curve(t.curve);
    }
  }
  if (p.whenDown)
    o << "\n whenDown {" << fingerprint(*p.whenDown, only) << "}";
  return o.str();
}
// Lists whose resolution changed with the composition model, as upstream
// resolves them (index.ts:1614-1625 with kindOwners, plugin.ts:204):
//   - A look that restyles text by an override (blur, slot, slot-down, wave,
//     mask, counter) after one that only spreads classic (classic,
//     trend, odometer): [classic, wave], [trend, wave], [odometer, blur],
//     [classic, counter]… The old composition let the first look move
//     everything; upstream's override in the later look wins, since the
//     earlier one has no override and doesn't own "text" (the last spreader
//     does). Its options combine as upstream's too: letters if any, the
//     smallest maxShift, the first ease.
//   - counter now spreads classic, as upstream's looks do: it carries
//     classic's digit and symbol slot kinds, never emitted (its wheels claim
//     figures first), so the kinds it does emit resolve as before (compared
//     below on those kinds alone). Its slot ink is now the digits', the same
//     glyphs the renderers fall back to when a look has none.
// None of these lists is used by the example app, its probes or
// tools/motion-compare. Every other list below resolves exactly as before.
static void legacyLooks() {
  for (const char *spec :
       {"classic", "blur", "blur?amount=0.2em", "blur?amount=0.1em&rise=0.5em&stagger=0.2", "slot",
        "slot?direction=down", "slot-down", "wave", "wave?height=0.8em&stagger=0.2", "mask",
        "mask?cascade=line", "mask?from=auto", "mask?letters=true", "mask?from=above&bounce=true&clear=0",
        "mask?stagger=0.1", "mask?stagger=700", "odometer", "odometer?trend=up", "odometer?trend=down",
        "trend", "trend?up=112233&down=445566", "mask|trend", "wave|trend", "blur|trend", "slot|trend",
        "classic|trend", "trend|classic", "trend|trend", "odometer|trend", "mask?from=auto|trend",
        "wave|classic", "blur|classic", "wave|trend|fill?colors=7B61FF,3AD1FF", "figure", "figure|wave",
        "fill?colors=112233", "mask?from=auto|trend|figure", "trend|fill?colors=7B61FF", "counter",
        "counter?mode=roll", "counter?mode=direction", "counter?mode=shift",
        "counter?mode=none", "counter|figure|fill?colors=#7B61FF,%233AD1FF",
        "counter|figure", "counter|trend", "counter|trend|fill?colors=7B61FF"}) {
    auto now = composeNamed(spec), was = legacy::composeNamed(spec);
    CHECK(now && was);
    if (!now || !was)
      continue;
    // counter: the kinds it emits (see above).
    std::set<Text> only;
    if (std::string(spec).rfind("counter", 0) == 0)
      for (auto &[k, _] : was->look->kinds)
        only.insert(k);
    bool same = fingerprint(*now->look, only) == fingerprint(*was->look, only);
    if (!same)
      std::cerr << "differs: " << spec << "\n now: " << fingerprint(*now->look, only) << "\n was: "
                << fingerprint(*was->look, only) << "\n";
    CHECK(same);
    CHECK(now->look->name == was->look->name);
    CHECK(now->fill == was->fill && now->markers == was->markers && now->trend == was->trend);
  }
}

// ---- (a) An earlier owner and a later override of the same phase ----------
// Hooks are told apart by their flipDuration.
static Hook tagged(double tag) {
  Hook h;
  h.flipDuration = tag;
  return h;
}
static void ownerAndOverride() {
  PluginSpec owner, override;
  owner.name = "owner";
  owner.kinds[u"k"].enter = tagged(1);
  override.name = "override";
  override.animate[u"k"].enter = tagged(2);
  override.animate[u"k"].exit = tagged(3);
  // index.ts:1614-1625, plugin by plugin: the owner's kinds hook is found
  // before the later plugin is asked, so an earlier owner beats a later override.
  std::vector<PluginSpec> ownerFirst{owner, override}, overrideFirst{override, owner};
  auto a = hookOf(ownerFirst, u"k", Phase::Enter);
  CHECK(a.plugin == &ownerFirst[0] && !a.animate);
  CHECK(resolvePlugins(ownerFirst)->kinds.at(u"k").enter.flipDuration == 1);
  // The override first: its animate hook is found before the owner is asked.
  auto b = hookOf(overrideFirst, u"k", Phase::Enter);
  CHECK(b.plugin == &overrideFirst[0] && b.animate);
  CHECK(resolvePlugins(overrideFirst)->kinds.at(u"k").enter.flipDuration == 2);
  // A phase no earlier plugin handles goes to the later override in either order.
  CHECK(hookOf(ownerFirst, u"k", Phase::Exit).plugin == &ownerFirst[1]);
  CHECK(resolvePlugins(ownerFirst)->kinds.at(u"k").exit.flipDuration == 3);
  // Neither has persist: the engine's own (index.ts move(): animateEnterOrPersist).
  CHECK(hookOf(ownerFirst, u"k", Phase::Persist).plugin == nullptr);
  CHECK(hookOf(overrideFirst, u"k", Phase::Persist).plugin == nullptr);
}

// ---- (b) Two plugins in both orders, with a "*" decoration -----------------
// Shaped as upstream's own: CLASSIC (plugins/index.ts) holds the fade as the
// text kind (enter and exit only), numbers' digit/symbol slots and GROUPS'
// runs (claim length >= GROUP_MIN 6, with enter and exit). slot()
// (plugins/slot) spreads it, with animate.text enter/exit and runs claiming
// everything with no hooks; trend() (plugins/trend) spreads it with
// decorate["*"].enter. Each claims figures in its own namespace, as upstream's
// spread gives each the numbers claim under its own name.
static PluginSpec upstreamClassic(const std::string &name) {
  PluginSpec s;
  s.name = name;
  s.kinds[u"text"] = {tagged(10), std::nullopt, tagged(11), std::nullopt};
  s.kinds[u"digit"] = {tagged(20), tagged(21), tagged(22), std::nullopt};
  s.kinds[u"symbol"] = {tagged(30), tagged(31), tagged(32), std::nullopt};
  s.runs = PluginSpec::Runs{6, true, true};
  Text n(name.begin(), name.end());
  s.segmenter = [n](Engine &e) {
    auto p = e.numbersPlugin();
    p.name = n;
    return p;
  };
  return s;
}
static PluginSpec upstreamSlot() {
  auto s = upstreamClassic("slot");
  s.animate[u"text"] = {tagged(40), std::nullopt, tagged(41), std::nullopt};
  s.runs = PluginSpec::Runs{0, false, false};
  return s;
}
static PluginSpec upstreamTrend() {
  auto s = upstreamClassic("trend");
  s.decorate[u"*"].enter = {{Channel::Tint, Amount{1, 0, 0, 0}, Amount{}, 2.5, 0, false, {}}};
  return s;
}
// The new figure's digit ID: whose namespace cut it (plugin.ts claimant(): the
// first plugin with segment whose claim takes the word).
static Text claimedBy(const std::vector<PluginSpec> &list) {
  Engine engine(latin());
  Options o;
  o.plugins.emplace();
  for (auto &p : list)
    o.plugins->push_back(p.segmenter(engine));
  auto before = engine.segment(u"$5 a", o);
  auto after = engine.diff(before, u"$6 a", o);
  for (auto &s : after.segments)
    if (s.text == u"6")
      return s.id.substr(2, s.id.find(u'\0', 2) - 2);
  return {};
}
static void bothOrders() {
  std::vector<PluginSpec> slotFirst{upstreamSlot(), upstreamTrend()},
      trendFirst{upstreamTrend(), upstreamSlot()};
  auto &slotA = slotFirst[0], &trendA = slotFirst[1];
  auto &trendB = trendFirst[0], &slotB = trendFirst[1];
  // A digit change. kindOwners (plugin.ts:204) gives "digit" to the last
  // plugin declaring it; neither has animate.digit, so the owner's kinds hook
  // moves it (index.ts:1621-1623).
  CHECK(hookOf(slotFirst, u"digit", Phase::Enter).plugin == &trendA);
  CHECK(hookOf(trendFirst, u"digit", Phase::Enter).plugin == &slotB);
  CHECK(!hookOf(trendFirst, u"digit", Phase::Persist).animate);
  // ... cut by the first claimant (plugin.ts:195-201; diff.ts claimOf).
  CHECK(claimedBy(slotFirst) == u"slot");
  CHECK(claimedBy(trendFirst) == u"trend");
  // ... and decorated by trend's "*" alongside (index.ts:1490-1510).
  for (auto *list : {&slotFirst, &trendFirst}) {
    auto d = decorationsOf(*list, u"digit", Phase::Enter);
    CHECK(d.size() == 1 && d[0].first->name == "trend" && d[0].second == u"*");
    CHECK(decorationsOf(*list, u"digit", Phase::Exit).empty());
  }
  // A changed word: slot's animate.text is found in either order — trend has
  // no animate.text and owns "text" in neither (slot or trend declares it last).
  CHECK(hookOf(slotFirst, u"text", Phase::Enter).plugin == &slotA);
  CHECK(hookOf(slotFirst, u"text", Phase::Enter).animate);
  CHECK(hookOf(trendFirst, u"text", Phase::Enter).plugin == &slotB);
  CHECK(hookOf(trendFirst, u"text", Phase::Exit).plugin == &slotB);
  // A staying word: no plugin has text persist; the engine's own.
  CHECK(hookOf(slotFirst, u"text", Phase::Persist).plugin == nullptr);
  CHECK(resolvePlugins(slotFirst)->kinds.at(u"text").enter.flipDuration == 40);
  CHECK(resolvePlugins(trendFirst)->kinds.at(u"text").exit.flipDuration == 41);
  CHECK(resolvePlugins(slotFirst)->kinds.at(u"digit").enter.tweens.size() == 1); // trend's flash
  // A wholly replaced run (index.ts:1410-1430: the first claimer takes it).
  // Slot first: slot claims every run, has no hook, so its boxes move by their
  // own hooks (slot's text) and are each decorated.
  auto r = claimRun(slotFirst, 10, Phase::Enter);
  CHECK(r.plugin == &slotA && !r.moves);
  CHECK(!resolvePlugins(slotFirst)->groups);
  // Trend first: trend's GROUPS claims a run of 6 or more and moves it as one
  // shape (its boxes still decorated, as a run); a shorter run goes on to slot.
  r = claimRun(trendFirst, 10, Phase::Exit);
  CHECK(r.plugin == &trendB && r.moves);
  r = claimRun(trendFirst, 3, Phase::Enter);
  CHECK(r.plugin == &slotB && !r.moves);
  CHECK(resolvePlugins(trendFirst)->groups);
  (void)trendA;
}

// The native looks resolve as upstream's: classic owns plain text's fade
// (the last spreader in the list does), and a look's override wins.
static void upstreamLooks() {
  auto list = [](std::initializer_list<const char *> names) {
    std::vector<PluginSpec> l;
    for (auto n : names)
      l.push_back(*pluginNamed(n));
    return l;
  };
  auto cw = list({"classic", "wave"}), wc = list({"wave", "classic"}), tw = list({"trend", "wave"}),
       ob = list({"odometer", "blur"}), ca = list({"classic", "counter"}),
       ct = list({"classic", "trend"});
  // Wave's override, whichever comes first: classic has no override and owns
  // "text" only when it is the last to declare it.
  CHECK(hookOf(cw, u"text", Phase::Enter).plugin == &cw[1] && hookOf(cw, u"text", Phase::Enter).animate);
  CHECK(hookOf(wc, u"text", Phase::Enter).plugin == &wc[0]);
  CHECK(hookOf(tw, u"text", Phase::Exit).plugin == &tw[1]);
  CHECK(hookOf(ob, u"text", Phase::Enter).plugin == &ob[1]);
  CHECK(hookOf(ca, u"text", Phase::Persist).plugin == &ca[1]);
  // No override: the owner's kinds (the last to declare text), and no one's
  // persist but the engine's.
  CHECK(hookOf(ct, u"text", Phase::Enter).plugin == &ct[1] && !hookOf(ct, u"text", Phase::Enter).animate);
  CHECK(hookOf(cw, u"text", Phase::Persist).plugin == nullptr);
  // Digits by their owner, the last to declare them; trend decorates.
  CHECK(hookOf(tw, u"digit", Phase::Enter).plugin == &tw[1]);
  CHECK(decorationsOf(tw, u"text", Phase::Enter).at(0).first == &tw[0]);
  // Wheels by odometer, which alone declares them.
  CHECK(hookOf(ob, u"wheel-up", Phase::Enter).plugin == &ob[0]);
  // Combined options: letters if any (wave), the first ease (wave's), and
  // trend's GROUPS claims a long run first.
  auto p = resolvePlugins(tw);
  CHECK(p->letters && p->spring && p->groups);
  CHECK(!resolvePlugins(wc)->groups);
  // The look moved by wave reads wave's stagger.
  CHECK(resolvePlugins(cw)->stagger == resolvePlugins(list({"wave"}))->stagger);
}

// ---- (c) words, as upstream segments it -----------------------------------
// Produced by running upstream's own code (lochie/torph c4c2359,
// packages/torph/src) under bun: segmentText(values[0], "en", plugins), then
// diffSegments(previous, value, "en", {plugins}) for each next value, with
// plugins [words()], [words(), classic()] and [classic(), words()]; IDs with
// NUL as \0 and no-break spaces as _. (Upstream counts fresh IDs per plugin
// from 0; the engine's one counter starts at 0 here and only classic mints.)
static const char *upstreamWords = R"(words segment "hello world" "\\0pwords\\0hello":"hello" "space-5":"_" "\\0pwords\\0world":"world"
words diff "hello there world" "\\0pwords\\0hello":"hello" "space-5":"_" "\\0pwords\\0there":"there" "space-11":"_" "\\0pwords\\0world":"world" splits 0
words diff "help there worlds!" "\\0pwords\\0help":"help" "space-4":"_" "\\0pwords\\0there":"there" "space-10":"_" "\\0pwords\\0worlds!":"worlds!" splits 0
words diff "$1,234 apples" "\\0pwords\\0$1,234":"$1,234" "space-6":"_" "\\0pwords\\0apples":"apples" splits 0
words diff "$1,235 apples" "\\0pwords\\0$1,235":"$1,235" "space-6":"_" "\\0pwords\\0apples":"apples" splits 0
words diff "ab cd ef" "\\0pwords\\0ab":"ab" "space-2":"_" "\\0pwords\\0cd":"cd" "space-5":"_" "\\0pwords\\0ef":"ef" splits 0
words diff "cd ab ef" "\\0pwords\\0cd":"cd" "space-2":"_" "\\0pwords\\0ab":"ab" "space-5":"_" "\\0pwords\\0ef":"ef" splits 0
words+classic segment "hello world" "\\0pwords\\0hello":"hello" "space-5":"_" "\\0pwords\\0world":"world"
words+classic diff "hello there world" "\\0pwords\\0hello":"hello" "space-5":"_" "\\0pwords\\0there":"there" "space-11":"_" "\\0pwords\\0world":"world" splits 0
words+classic diff "help there worlds!" "\\0pwords\\0help":"help" "space-4":"_" "\\0pwords\\0there":"there" "space-10":"_" "\\0pwords\\0worlds!":"worlds!" splits 0
words+classic diff "$1,234 apples" "\\0pwords\\0$1,234":"$1,234" "space-6":"_" "\\0pwords\\0apples":"apples" splits 0
words+classic diff "$1,235 apples" "\\0pwords\\0$1,235":"$1,235" "space-6":"_" "\\0pwords\\0apples":"apples" splits 0
words+classic diff "ab cd ef" "\\0pwords\\0ab":"ab" "space-2":"_" "\\0pwords\\0cd":"cd" "space-5":"_" "\\0pwords\\0ef":"ef" splits 0
words+classic diff "cd ab ef" "\\0pwords\\0cd":"cd" "space-2":"_" "\\0pwords\\0ab":"ab" "space-5":"_" "\\0pwords\\0ef":"ef" splits 0
classic+words segment "hello world" "\\0pwords\\0hello":"hello" "space-5":"_" "\\0pwords\\0world":"world"
classic+words diff "hello there world" "\\0pwords\\0hello":"hello" "space-5":"_" "\\0pwords\\0there":"there" "space-11":"_" "\\0pwords\\0world":"world" splits 0
classic+words diff "help there worlds!" "\\0pwords\\0help":"help" "space-4":"_" "\\0pwords\\0there":"there" "space-10":"_" "\\0pwords\\0worlds!":"worlds!" splits 0
classic+words diff "$1,234 apples" "\\0pclassic\\00":"$":symbol "\\0pclassic\\01":"1":digit "\\0pclassic\\02":",":symbol "\\0pclassic\\03":"2":digit "\\0pclassic\\04":"3":digit "\\0pclassic\\05":"4":digit "space-6":"_" "\\0pwords\\0apples":"apples" splits 0
classic+words diff "$1,235 apples" "\\0pclassic\\00":"$":symbol "\\0pclassic\\01":"1":digit "\\0pclassic\\02":",":symbol "\\0pclassic\\03":"2":digit "\\0pclassic\\04":"3":digit "\\0pclassic\\06":"5":digit "space-6":"_" "\\0pwords\\0apples":"apples" splits 0
classic+words diff "ab cd ef" "\\0pwords\\0ab":"ab" "space-2":"_" "\\0pwords\\0cd":"cd" "space-5":"_" "\\0pwords\\0ef":"ef" splits 0
classic+words diff "cd ab ef" "\\0pwords\\0cd":"cd" "space-2":"_" "\\0pwords\\0ab":"ab" "space-5":"_" "\\0pwords\\0ef":"ef" splits 0
)";
static void wordsPlugin() {
  std::vector<std::string> values{"hello world", "hello there world", "help there worlds!",
                                  "$1,234 apples", "$1,235 apples", "ab cd ef", "cd ab ef"};
  auto show = [](const Text &t) {
    std::string s = "\"";
    for (auto c : utf8(t))
      s += c == '\\' ? std::string("\\\\") : std::string(1, c);
    return s + "\"";
  };
  auto line = [&](const Segments &segs) {
    std::string out;
    for (auto &s : segs) {
      out += (out.empty() ? "" : " ") + show(s.id) + ":" + show(s.text);
      if (!s.kind.empty())
        out += ":" + utf8(s.kind);
    }
    return out;
  };
  std::ostringstream got;
  for (int variant = 0; variant < 3; ++variant) {
    Engine engine(latin(), 0);
    Options o;
    auto words = Engine::wordsPlugin(), numbers = engine.numbersPlugin();
    o.plugins = variant == 0   ? std::vector<SegmentPlugin>{words}
                : variant == 1 ? std::vector<SegmentPlugin>{words, numbers}
                               : std::vector<SegmentPlugin>{numbers, words};
    const char *label = variant == 0 ? "words" : variant == 1 ? "words+classic" : "classic+words";
    auto text = [](const std::string &s) { return Text(s.begin(), s.end()); };
    auto segs = engine.segment(text(values[0]), o);
    got << label << " segment \"" << values[0] << "\" " << line(segs) << "\n";
    for (size_t i = 1; i < values.size(); ++i) {
      auto d = engine.diff(segs, text(values[i]), o);
      got << label << " diff \"" << values[i] << "\" " << line(d.segments) << " splits "
          << d.splits.size() << "\n";
      segs = d.segments;
    }
  }
  bool same = got.str() == upstreamWords;
  if (!same)
    std::cerr << "words differ:\n" << got.str();
  CHECK(same);
  // Through a session: "words" is a member; it has no hooks, so text moves by
  // the engine's own motion and figures aren't claimed as numbers.
  auto c = composeNamed("words");
  CHECK(c && c->look->segmenters && c->look->segmenters->size() == 1 && !c->look->groups);
  Session s(latin());
  s.setComposition(*c);
  auto first = s.setText(u"$5 a");
  CHECK(first.size() == 3 && first[0].id == Text(u"\0pwords\0$5", 10));
}

// ---- (d) Member strings round-trip -----------------------------------------
static void serialisation() {
  // Every option of every plugin, with values holding the separators.
  std::map<std::string, std::vector<std::string>> options{
      {"blur", {"amount", "rise", "stagger"}},
      {"slot", {"direction"}},
      {"wave", {"height", "stagger"}},
      {"mask", {"stagger", "cascade", "letters", "from", "bounce", "clear"}},
      {"trend", {"up", "down"}},
      {"odometer", {"trend"}},
      {"counter", {"mode"}},
  };
  const std::string nasty = "a&b|c=d?e%f,g #h \xC3\xA9 %zz";
  for (auto &[name, keys] : options) {
    std::string member = name + "?";
    for (size_t i = 0; i < keys.size(); ++i)
      member += (i ? "&" : "") + keys[i] + "=" + encodeOption(nasty + keys[i]);
    CHECK(member.find('|') == std::string::npos && member.find(',') == std::string::npos);
    auto m = parseMember(member);
    CHECK(m.name == name);
    for (auto &k : keys)
      CHECK(m.value(k) == nasty + k);
    CHECK(pluginNamed(member)); // an odd value is ignored, not an error
  }
  // A list: encoded items joined by ",".
  std::vector<std::string> items{"#7B61FF", "a,b", "c|d"};
  std::string list;
  for (auto &i : items)
    list += (list.empty() ? "" : ",") + encodeOption(i);
  CHECK(parseMember("fill?colors=" + list).list("colors") == items);
  // What the bridges write today keeps parsing.
  CHECK(parseMember("fill?colors=7B61FF,3AD1FF").list("colors") ==
        (std::vector<std::string>{"7B61FF", "3AD1FF"}));
  CHECK(parseMember("counter?mode=roll").value("mode") == "roll");
  CHECK(composeNamed("fill?colors=%237B61FF,%233AD1FF")->fill ==
        (std::vector<uint32_t>{0xFF7B61FF, 0xFF3AD1FF}));
  CHECK(composeNamed("trend?up=%23112233")->look->tintUp == 0xFF112233u);
  CHECK(composeNamed("blur?amount=0.2em|trend")->look->name == "blur|trend");
  CHECK(encodeOption("0.1em") == "0.1em" && encodeOption("#a b") == "%23a%20b");
  // A stray "%" stays itself.
  CHECK(parseMember("x?k=50%").value("k") == "50%");
}

int main() {
  legacyLooks();
  ownerAndOverride();
  bothOrders();
  upstreamLooks();
  wordsPlugin();
  serialisation();
  if (failures)
    return 1;
  std::cout << "Composition tests passed\n";
}
