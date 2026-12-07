// bun test tools/motion-compare/goldens/waapi.test.ts
import { describe, expect, test } from "bun:test";
import { computedOffsets, keyframeList, parseEasing, progress, REST, samplePose } from "./waapi";

describe("computedOffsets", () => {
  test("first 0, last 1, missing spaced evenly between known", () => {
    expect(computedOffsets([undefined, 0.6, undefined])).toEqual([0, 0.6, 1]);
    expect(computedOffsets([undefined, undefined, undefined])).toEqual([0, 0.5, 1]);
    expect(computedOffsets([0, undefined, undefined, 0.9])).toEqual([0, 0.3, 0.6, 0.9]);
    expect(computedOffsets([{} as never].map(() => undefined))).toEqual([1]); // a lone keyframe ends the effect
  });
});

describe("progress", () => {
  const t = { duration: 400, delay: 40 };
  test("fill decides before and after", () => {
    expect(progress({ ...t, fill: "none" }, 10)).toBeNull();
    expect(progress({ ...t, fill: "backwards" }, 10)).toBe(0);
    expect(progress({ ...t, fill: "backwards" }, 440)).toBeNull();
    expect(progress({ ...t, fill: "both" }, 440)).toBe(1);
    expect(progress({ ...t, fill: "forwards" }, 10)).toBeNull();
  });
  test("active phase is [delay, delay + duration)", () => {
    expect(progress(t, 40)).toBe(0);
    expect(progress(t, 240)).toBe(0.5);
    expect(progress(t, 439.999)).toBeCloseTo(1, 4);
  });
  test("effect easing on the whole iteration", () => {
    const e = parseEasing("ease-in");
    expect(progress({ duration: 100, easing: "ease-in" }, 50)).toBeCloseTo(e(0.5), 12);
    expect(e(0.5)).toBeCloseTo(0.3153568, 6); // cubic-bezier(.42,0,1,1) at x = .5
  });
});

describe("samplePose", () => {
  // inflate's exit: scale explicit throughout, opacity implicit at 0, transform only at 1.
  const exit = [
    { scale: "1", offset: 0 },
    { scale: "1.2", opacity: 1, offset: 0.4 },
    { transform: "translate(10px, 0px)", scale: "0", opacity: 0, offset: 1 },
  ];
  const timing = { duration: 200, easing: "linear", fill: "both" as const };
  test("implicit start reads the underlying value", () => {
    const under = { ...REST, opacity: 0.5 };
    expect(samplePose(exit, timing, 0, under)).toEqual({ ...REST, opacity: 0.5 });
    const mid = samplePose(exit, timing, 40, under); // p = .2
    expect(mid.opacity).toBeCloseTo(0.75, 12); // halfway from .5 to 1 over [0, .4]
    expect(mid.scale).toBeCloseTo(1.1, 12);
    expect(mid.tx).toBeCloseTo(2, 12); // transform keyframes only at 0 (neutral) and 1
  });
  test("after the end, fill both holds the last keyframe", () => {
    expect(samplePose(exit, timing, 500, REST)).toEqual({ ...REST, tx: 10, scale: 0, opacity: 0 });
  });
  test("fill none after the end: the underlying value", () => {
    expect(samplePose(exit, { ...timing, fill: "none" }, 500, REST)).toEqual(REST);
  });
  test("a lone keyframe with offset 1 starts from the underlying value", () => {
    const r = samplePose({ opacity: 0, offset: 1 }, { duration: 100, fill: "both" }, 25, { ...REST, opacity: 0.8 });
    expect(r.opacity).toBeCloseTo(0.6, 12);
  });
  test("composite add stacks translation and multiplies scale", () => {
    const r = samplePose([{ transform: "translate(4px, 0px)", scale: "2" }, { transform: "none", scale: "1" }], { duration: 100, composite: "add" }, 0, { ...REST, tx: 1, scale: 0.5 });
    expect(r.tx).toBe(5);
    expect(r.scale).toBe(1);
  });
  test("per-interval easing applies between its keyframe and the next", () => {
    const kf = [{ opacity: 0, easing: "ease-in" }, { opacity: 1 }];
    expect(samplePose(kf, { duration: 100 }, 50, REST).opacity).toBeCloseTo(parseEasing("ease-in")(0.5), 12);
  });
  test("a transform's scale interpolates with its translation, none as identity", () => {
    const kf = [{ transform: "translate(10px, 4px) scale(0.4)", opacity: 0 }, { transform: "none", opacity: 1 }];
    const r = samplePose(kf, { duration: 100 }, 50, REST);
    expect(r.tx).toBeCloseTo(5, 12);
    expect(r.ty).toBeCloseTo(2, 12);
    expect(r.ts).toBeCloseTo(0.7, 12);
    expect(r.scale).toBe(1);
  });
  test("a box-shadow caret: none is 0, the bar 1, interpolated; em translations", () => {
    const kf = [{ opacity: 0 }, { boxShadow: "0.06em 0 0 0 currentColor", opacity: 1, offset: 0.5 }, { boxShadow: "none", transform: "translate(0, 0.05em)" }];
    const r = samplePose(kf, { duration: 100 }, 25, REST);
    expect(r.caret).toBeCloseTo(0.5, 12);
    expect(r.ty).toBeCloseTo(0.2, 12); // a quarter of the way to 0.05em of 16px (0.8px)
  });
  test("property-indexed keyframes", () => {
    expect(keyframeList({ opacity: [0, 1] })).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });
});
