// The plugin-list composition as it was before the composition model (step 0),
// kept verbatim as the reference the new model must reproduce for every look.
#pragma once
#include "Session.hpp"
#include <cmath>
namespace legacy {
using namespace torph;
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
} // namespace

namespace {
std::shared_ptr<const Preset> lookNamed(const std::string &spec);
}

namespace {
// The looks of a plugin list, exactly as upstream composes them: it asks the
// plugins in order for each hook, and the first that has it moves the box;
// every plugin's decoration runs alongside. Every look here spreads classic,
// so the first one moves all kinds, and a later one adds only its decoration
// (trend's flash).
std::shared_ptr<const Preset> looksNamed(const std::string &spec) {
  auto bar = spec.find('|');
  if (bar == std::string::npos)
    return lookNamed(spec);
  auto first = lookNamed(spec.substr(0, bar));
  auto rest = looksNamed(spec.substr(bar + 1));
  if (!first || !rest)
    return nullptr;
  if (!rest->tintUp && !rest->tintDown)
    return first;
  auto merged = std::make_shared<Preset>(*first);
  merged->name += "|" + rest->name;
  merged->tintUp = rest->tintUp;
  merged->tintDown = rest->tintDown;
  auto in = *parseEasing("ease-in");
  for (auto &[name, k] : merged->kinds)
    k.enter.tweens.push_back({Channel::Tint, Amount{1, 0, 0, 0}, Amount{0, 0, 0, 0}, 2.5, 0, false, in});
  if (merged->whenDown) {
    auto down = std::make_shared<Preset>(*merged->whenDown);
    for (auto &[name, k] : down->kinds)
      k.enter.tweens.push_back({Channel::Tint, Amount{1, 0, 0, 0}, Amount{0, 0, 0, 0}, 2.5, 0, false, in});
    down->tintUp = rest->tintUp;
    down->tintDown = rest->tintDown;
    merged->whenDown = down;
  }
  return merged;
}

// fill's colours: "colors=7B61FF,#3AD1FF" (RRGGBB or AARRGGBB, '#' optional).
std::vector<uint32_t> fillColors(const std::string &member) {
  std::vector<uint32_t> out;
  auto q = member.find("colors=");
  if (q == std::string::npos)
    return out;
  std::string list = member.substr(q + 7);
  list = list.substr(0, list.find('&'));
  size_t at = 0;
  while (at <= list.size()) {
    size_t comma = list.find(',', at);
    std::string c = list.substr(at, comma == std::string::npos ? std::string::npos : comma - at);
    if (c.rfind("%23", 0) == 0)
      c = c.substr(3);
    if (!c.empty() && c[0] == '#')
      c = c.substr(1);
    bool hex = (c.size() == 6 || c.size() == 8) && c.find_first_not_of("0123456789abcdefABCDEF") == std::string::npos;
    if (!hex)
      return {};
    uint32_t v = static_cast<uint32_t>(std::stoul(c, nullptr, 16));
    out.push_back(c.size() == 6 ? 0xFF000000u | v : v);
    if (comma == std::string::npos)
      break;
    at = comma + 1;
  }
  return out;
}
} // namespace

std::optional<Composition> composeNamed(const std::string &spec) {
  // Markers and fill are taken out of the list; what remains (looks and trend)
  // composes exactly as before, so they never change what moves the text.
  Composition c;
  std::string looks;
  bool trend = false;
  std::vector<std::string> kept;
  size_t at = 0;
  while (true) {
    size_t bar = spec.find('|', at);
    std::string member = spec.substr(at, bar == std::string::npos ? std::string::npos : bar - at);
    std::string name = member.substr(0, member.find('?'));
    if (name == "figure") {
      c.markers.push_back("figure");
    } else if (name == "fill") {
      c.fill = fillColors(member);
      if (c.fill.empty())
        return std::nullopt;
    } else {
      trend = trend || name == "trend";
      kept.push_back(member);
    }
    if (bar == std::string::npos)
      break;
    at = bar + 1;
  }
  c.trend = trend;
  // Under a fill, trend's flash isn't drawn (they don't compose yet): its
  // members leave the list (a lone trend still moves as classic).
  for (auto &m : kept) {
    bool isTrend = m.substr(0, m.find('?')) == "trend";
    std::string member = isTrend && !c.fill.empty() ? std::string("classic") : m;
    looks += (looks.empty() ? "" : "|") + member;
  }
  c.look = looksNamed(looks.empty() ? std::string("classic") : looks);
  if (!c.look)
    return std::nullopt;
  return c;
}

std::shared_ptr<const Preset> presetNamed(const std::string &spec) {
  auto c = composeNamed(spec);
  return c ? c->look : nullptr;
}

namespace {
std::shared_ptr<const Preset> lookNamed(const std::string &spec) {
  // "name?key=value&key=value": upstream's plugin options.
  auto q = spec.find('?');
  std::string name = spec.substr(0, q);
  std::map<std::string, std::string> opts;
  if (q != std::string::npos) {
    std::string rest = spec.substr(q + 1);
    size_t at = 0;
    while (at <= rest.size()) {
      size_t amp = rest.find('&', at);
      std::string pair = rest.substr(
          at, amp == std::string::npos ? std::string::npos : amp - at);
      if (auto eq = pair.find('='); eq != std::string::npos)
        opts[pair.substr(0, eq)] = pair.substr(eq + 1);
      if (amp == std::string::npos)
        break;
      at = amp + 1;
    }
  }
  auto get = [&](const char *key) -> const std::string * {
    auto f = opts.find(key);
    return f == opts.end() ? nullptr : &f->second;
  };
  if (name == "classic")
    return std::make_shared<const Preset>(classicPreset());
  if (name == "blur") {
    BlurOptions o;
    if (auto v = get("amount"); v && em(*v))
      o.amountEm = *em(*v);
    if (auto v = get("rise"); v && em(*v))
      o.riseEm = *em(*v);
    if (auto v = get("stagger"); v && number(*v))
      o.stagger = *number(*v);
    return std::make_shared<const Preset>(blurPreset(o));
  }
  if (name == "slot") {
    auto d = get("direction");
    return std::make_shared<const Preset>(slotPreset(!(d && *d == "down")));
  }
  if (name == "mask") {
    MaskOptions o;
    if (auto v = get("stagger"); v && number(*v))
      o.stagger = *number(*v);
    if (auto v = get("clear"); v && number(*v))
      o.clear = *number(*v);
    if (auto v = get("cascade"))
      o.lineCascade = *v == "line";
    if (auto v = get("letters"))
      o.letters = *v == "true";
    if (auto v = get("bounce"))
      o.bounce = *v == "true";
    auto from = get("from");
    o.fromAbove = from && *from == "above";
    auto look = std::make_shared<Preset>(maskPreset(o));
    if (from && *from == "auto") {
      // Upstream went(): below as the figure rises, from above as it falls.
      MaskOptions down = o;
      down.fromAbove = true;
      look->whenDown = std::make_shared<const Preset>(maskPreset(down));
    }
    return look;
  }
  if (name == "odometer") {
    auto t = get("trend");
    int trend = t && *t == "up" ? 1 : t && *t == "down" ? 2 : 0;
    auto look = std::make_shared<Preset>(odometerPreset(trend, true));
    // The latest figure went down: its leaving places go down too.
    look->whenDown = std::make_shared<const Preset>(odometerPreset(trend, false));
    return look;
  }
  if (name == "counter") {
    // A host app's counting label; mode: roll (its default), direction
    // (rollFollowingValueDirection) or shift.
    auto m = get("mode");
    int mode = m && *m == "direction" ? 1 : m && *m == "shift" ? 2 : m && *m == "none" ? 3 : 0;
    return std::make_shared<const Preset>(counterPreset(mode));
  }
  if (name == "trend") {
    // "#rrggbb" (or "rrggbb") from the query; the defaults otherwise.
    auto colour = [&](const char *key, uint32_t fallback) {
      auto v = get(key);
      if (!v)
        return fallback;
      std::string h = *v;
      if (!h.empty() && h[0] == '#')
        h = h.substr(1);
      if (h.size() != 6 || h.find_first_not_of("0123456789abcdefABCDEF") != std::string::npos)
        return fallback;
      return 0xFF000000u | static_cast<uint32_t>(std::stoul(h, nullptr, 16));
    };
    return std::make_shared<const Preset>(trendPreset(colour("up", 0xFF4ADE80), colour("down", 0xFFFF6B6B)));
  }
  if (name == "slot-down")
    return std::make_shared<const Preset>(slotPreset(false));
  if (name == "wave") {
    WaveOptions o;
    if (auto v = get("height"); v && em(*v))
      o.heightEm = *em(*v);
    if (auto v = get("stagger"); v && number(*v))
      o.stagger = *number(*v);
    return std::make_shared<const Preset>(wavePreset(o));
  }
  return nullptr;
}
} // namespace
} // namespace legacy
