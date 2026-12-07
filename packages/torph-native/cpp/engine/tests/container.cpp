// The container size a host layout reports (Container.hpp): holds, eases, snaps.
#include "../Container.hpp"
#include <cmath>
#include <cstdio>

using namespace torph;

namespace {
int failures = 0;
#define CHECK(cond)                                                                                                    \
  do {                                                                                                                 \
    if (!(cond)) {                                                                                                     \
      std::fprintf(stderr, "%s:%d: CHECK(%s)\n", __FILE__, __LINE__, #cond);                                           \
      ++failures;                                                                                                      \
    }                                                                                                                  \
  } while (0)
bool same(Size a, Size b) { return a.width == b.width && a.height == b.height; }
} // namespace

int main() {
  TransitionOptions timing;
  timing.durationMs = 400;
  ContainerSize c;
  CHECK(same(c.sizeFor({100, 50}, "a", timing, true, 0), {100, 50})); // first layout: as measured
  // A new value of another size holds the old one until the renderer starts it, then eases.
  CHECK(same(c.sizeFor({140, 50}, "b", timing, true, 10), {100, 50}));
  CHECK(c.holding());
  c.tick(20, 20);
  CHECK(same(c.sizeFor({140, 50}, "b", timing, true, 20), {100, 50}));
  CHECK(!c.holding() && c.active(100));
  c.tick(20, 220);
  auto mid = c.sizeFor({140, 50}, "b", timing, true, 220);
  CHECK(mid.width > 100 && mid.width < 140);
  c.tick(20, 2000);
  CHECK(same(c.sizeFor({140, 50}, "b", timing, true, 2000), {140, 50}) && !c.active(2000));
  // A new value at the size it already has, at rest: no hold, nothing to start.
  CHECK(same(c.sizeFor({140, 50}, "c", timing, true, 2010), {140, 50}));
  CHECK(!c.holding() && !c.active(2010));
  CHECK(same(c.target(), {140, 50}));
  // ...and the next value of another size still eases from there.
  CHECK(same(c.sizeFor({90, 50}, "d", timing, true, 2020), {140, 50}) && c.holding());
  c.tick(2030, 2030);
  c.sizeFor({90, 50}, "d", timing, true, 2030);
  c.tick(2030, 2230);
  auto down = c.sizeFor({90, 50}, "d", timing, true, 2230);
  CHECK(down.width < 140 && down.width > 90);
  // Same size while still easing: holds as before (the ease keeps its momentum).
  CHECK(same(c.sizeFor({down.width, 50}, "e", timing, true, 2235), down) && c.holding());
  if (failures) {
    std::fprintf(stderr, "%d failure(s)\n", failures);
    return 1;
  }
  std::puts("container: ok");
  return 0;
}
