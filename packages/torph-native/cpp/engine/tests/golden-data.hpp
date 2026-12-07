#pragma once
// Upstream reference data, read at run time from tab-separated files written by
// export-motion.ts and export-anchors.ts. Kept out of the compiled sources: as
// initializer lists they made every (sanitizer) build of the tests slow.
#include "Motion.hpp"
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

struct EasingGolden {
  std::string ease;
  double t, value, slope;
};
struct CarryGolden {
  std::string ease;
  double velocity, t, k, value;
};
struct SpringGolden {
  torph::SpringParams params;
  double duration;
  std::vector<double> points;
};
struct SampleGolden {
  std::string ease;
  double duration;
  std::vector<double> points;
};
struct NearestGolden {
  std::vector<std::string> ids, persistent;
  size_t index;
  bool backwardFirst;
  std::string anchor;
  bool found;
};
struct ExitPair {
  std::string id, anchor;
  bool found;
};
struct ExitGolden {
  std::vector<std::string> ids, leaving, newIds;
  std::vector<ExitPair> anchors;
};
struct Goldens {
  std::vector<EasingGolden> easing;
  std::vector<CarryGolden> carry;
  std::vector<SpringGolden> springs;
  std::vector<SampleGolden> samples;
  std::vector<NearestGolden> nearest;
  std::vector<ExitGolden> exits;
};

inline std::vector<std::string> splitOn(const std::string &s, char by) {
  std::vector<std::string> out;
  if (s.empty())
    return out;
  std::string part;
  std::istringstream in(s);
  while (std::getline(in, part, by))
    out.push_back(part);
  if (s.back() == by)
    out.emplace_back();
  return out;
}
// strtod reads JavaScript's shortest round-trip output back exactly.
inline double number(const std::string &s) {
  char *end = nullptr;
  double v = std::strtod(s.c_str(), &end);
  if (s.empty() || *end)
    throw std::runtime_error("bad number in goldens: " + s);
  return v;
}
inline std::vector<double> numbers(const std::string &s) {
  std::vector<double> out;
  for (auto &p : splitOn(s, ','))
    out.push_back(number(p));
  return out;
}

inline Goldens loadGoldens(const std::string &dir) {
  Goldens g;
  for (auto name : {"/motion-goldens.tsv", "/anchor-goldens.tsv"}) {
    std::ifstream in(dir + name);
    if (!in)
      throw std::runtime_error(std::string("missing ") + dir + name);
    std::string line;
    while (std::getline(in, line)) {
      if (line.empty() || line[0] == '#')
        continue;
      auto f = splitOn(line, '\t');
      auto &k = f.at(0);
      if (k == "E")
        g.easing.push_back(
            {f.at(1), number(f.at(2)), number(f.at(3)), number(f.at(4))});
      else if (k == "C")
        g.carry.push_back({f.at(1), number(f.at(2)), number(f.at(3)),
                           number(f.at(4)), number(f.at(5))});
      else if (k == "S")
        g.springs.push_back({{number(f.at(1)), number(f.at(2)), number(f.at(3)),
                              number(f.at(4))},
                             number(f.at(5)),
                             numbers(f.at(6))});
      else if (k == "P")
        g.samples.push_back({f.at(1), number(f.at(2)), numbers(f.at(3))});
      else if (k == "N")
        g.nearest.push_back({splitOn(f.at(1), ','), splitOn(f.at(2), ','),
                             static_cast<size_t>(number(f.at(3))),
                             f.at(4) == "1", f.at(5), f.at(6) == "1"});
      else if (k == "X") {
        ExitGolden e{splitOn(f.at(1), ','),
                     splitOn(f.at(2), ','),
                     splitOn(f.at(3), ','),
                     {}};
        for (auto &pair : splitOn(f.at(4), ';')) {
          auto p = splitOn(pair, ':');
          e.anchors.push_back({p.at(0), p.at(1), p.at(2) == "1"});
        }
        g.exits.push_back(std::move(e));
      } else
        throw std::runtime_error("unknown golden row: " + k);
    }
  }
  return g;
}
