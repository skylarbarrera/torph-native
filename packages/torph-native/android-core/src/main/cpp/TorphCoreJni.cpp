// JNI bridge from the core's Kotlin (torph.core, no React Native) to the shared engine:
// a Session per view, and a ContainerSize for a self-sizing one.
// ICU (the NDK's stable libicu, API 31+) supplies the same word and grapheme
// boundaries as upstream's Intl.Segmenter.
#include "Session.hpp"
#include "Container.hpp"
#include "Motion.hpp"
#include "Tween.hpp"
#include <cmath>

#include <jni.h>
#include <unicode/ubrk.h>
#include <unicode/uchar.h>

#include <algorithm>
#include <memory>
#include <cstdio>
#include <string>
#include <vector>

using namespace torph;

namespace {
struct Handle {
  std::unique_ptr<Session> session;
  std::vector<Frame> frames; // the last sample, read back by nativeFrameIds
};

Text fromJava(JNIEnv *env, jstring s) {
  if (!s)
    return {};
  const jsize n = env->GetStringLength(s);
  Text out(static_cast<size_t>(n), u'\0');
  env->GetStringRegion(s, 0, n, reinterpret_cast<jchar *>(out.data()));
  return out;
}
jstring toJava(JNIEnv *env, const Text &t) {
  return env->NewString(reinterpret_cast<const jchar *>(t.data()),
                        static_cast<jsize>(t.size()));
}
jobjectArray strings(JNIEnv *env, const std::vector<Text> &v) {
  jclass string = env->FindClass("java/lang/String");
  jobjectArray out = env->NewObjectArray(static_cast<jsize>(v.size()), string, nullptr);
  for (size_t i = 0; i < v.size(); ++i) {
    jstring s = toJava(env, v[i]);
    env->SetObjectArrayElement(out, static_cast<jsize>(i), s);
    env->DeleteLocalRef(s);
  }
  return out;
}

std::vector<Text> pieces(const Text &text, bool byWord, const std::string &locale) {
  std::vector<Text> out;
  UErrorCode status = U_ZERO_ERROR;
  UBreakIterator *it = ubrk_open(byWord ? UBRK_WORD : UBRK_CHARACTER, locale.c_str(), text.data(),
                                 static_cast<int32_t>(text.size()), &status);
  if (U_FAILURE(status)) {
    for (auto c : text)
      out.push_back(Text(1, c));
    return out;
  }
  int32_t start = ubrk_first(it);
  for (int32_t end = ubrk_next(it); end != UBRK_DONE; start = end, end = ubrk_next(it))
    out.push_back(text.substr(static_cast<size_t>(start), static_cast<size_t>(end - start)));
  ubrk_close(it);
  return out;
}

Handle &of(jlong ptr) { return *reinterpret_cast<Handle *>(ptr); }
} // namespace

extern "C" {
// `locale`: ICU's, for splitting words (upstream's Intl.Segmenter locale); `decimal` its separator.
Platform platformFor(JNIEnv *env, jstring decimal, jstring group, jstring locale) {
  const char *chars = env->GetStringUTFChars(locale, nullptr);
  std::string icuLocale(chars);
  env->ReleaseStringUTFChars(locale, chars);
  std::replace(icuLocale.begin(), icuLocale.end(), '-', '_');
  return {[icuLocale](const Text &text, bool byWord) { return pieces(text, byWord, icuLocale); },
          [](char16_t c) { return u_charType(c) == U_CURRENCY_SYMBOL; }, fromJava(env, decimal), fromJava(env, group)};
}

JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeSetLocale(JNIEnv *env, jclass, jlong ptr,
                                                                                     jstring decimal, jstring group, jstring locale) {
  of(ptr).session->setPlatform(platformFor(env, decimal, group, locale));
}

JNIEXPORT jlong JNICALL Java_torph_core_TorphEngine_nativeCreate(JNIEnv *env, jclass,
                                                                                    jstring decimal, jstring group, jstring locale) {
  Platform platform = platformFor(env, decimal, group, locale);
  auto *h = new Handle{std::make_unique<Session>(std::move(platform)), {}};
  return reinterpret_cast<jlong>(h);
}

JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeDestroy(JNIEnv *, jclass, jlong ptr) {
  delete reinterpret_cast<Handle *>(ptr);
}

JNIEXPORT jboolean JNICALL Java_torph_core_TorphEngine_nativeSetPreset(JNIEnv *env, jclass,
                                                                                         jlong ptr, jstring name) {
  const char *chars = env->GetStringUTFChars(name, nullptr);
  auto composed = composeNamed(chars);
  env->ReleaseStringUTFChars(name, chars);
  if (!composed)
    return JNI_FALSE;
  of(ptr).session->setComposition(std::move(*composed));
  return JNI_TRUE;
}

JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeConfigure(
    JNIEnv *, jclass, jlong ptr, jdouble durationMs, jboolean reducedMotion, jdouble fontSize, jdouble lineClear,
    jdouble slotTop, jdouble slotBottom, jboolean rtl) {
  auto &m = of(ptr).session->motion;
  m.durationMs = durationMs;
  m.reducedMotion = reducedMotion;
  m.fontSize = fontSize;
  m.lineClear = lineClear;
  m.slotTop = slotTop;
  m.slotBottom = slotBottom;
  m.rtl = rtl;
}

// A CSS easing, or "spring(...)"; empty restores the default. Returns a spring's own duration,
// NaN for a curve, or -1 for anything the engine can't read.
JNIEXPORT jdouble JNICALL Java_torph_core_TorphEngine_nativeSetEase(JNIEnv *env, jclass, jlong ptr,
                                                                                     jstring ease) {
  const char *chars = env->GetStringUTFChars(ease, nullptr);
  std::string s(chars);
  env->ReleaseStringUTFChars(ease, chars);
  if (auto spring = parseSpring(s)) {
    of(ptr).session->motion.easing = spring->curve;
    return spring->durationMs;
  }
  auto curve = parseEasing(s.empty() ? "cubic-bezier(0.19, 1, 0.22, 1)" : s);
  if (!curve)
    return -1;
  of(ptr).session->motion.easing = std::move(*curve);
  return std::numeric_limits<double>::quiet_NaN();
}

JNIEXPORT jdouble JNICALL Java_torph_core_TorphEngine_nativeMaxBlur(JNIEnv *, jclass, jlong ptr) {
  auto &s = *of(ptr).session;
  return s.preset().maxBlur(s.motion.fontSize);
}

// The new value's segments: [id, text] pairs. With the time, a change from rest makes upstream's runs.
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeSetText(JNIEnv *env, jclass,
                                                                                           jlong ptr, jstring text,
                                                                                           jdouble nowMs, jint cursor,
                                                                                           jobjectArray rowKeys) {
  // cursor < 0: none. Otherwise the caret, for a single-number value (upstream cursorIndex).
  // rowKeys: rows' key option, line by line (null: each line is its own key).
  std::vector<Text> keys;
  if (rowKeys)
    for (jsize i = 0, n = env->GetArrayLength(rowKeys); i < n; ++i) {
      auto s = static_cast<jstring>(env->GetObjectArrayElement(rowKeys, i));
      keys.push_back(fromJava(env, s));
      env->DeleteLocalRef(s);
    }
  const auto &segments = of(ptr).session->setText(fromJava(env, text), nowMs,
                                                  cursor < 0 ? std::nullopt : std::optional<int>(cursor), keys);
  std::vector<Text> out;
  for (auto &s : segments) {
    out.push_back(s.id);
    out.push_back(s.text);
  }
  return strings(env, out);
}

// C7: the values `from` counts through to `to` under the plugin list `preset` (countup's
// tween), flattened [value, atMs, value, atMs, …] as strings; empty when it doesn't tween.
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeTween(JNIEnv *env, jclass, jstring from,
                                                                       jstring to, jstring preset) {
  std::vector<Text> out;
  auto spec = fromJava(env, preset);
  auto composed = torph::composeNamed(std::string(spec.begin(), spec.end()));
  if (composed && composed->look->countup) {
    auto [time, steps] = *composed->look->countup;
    for (auto &f : torph::countupFrames(fromJava(env, from), fromJava(env, to), time, steps)) {
      out.push_back(f.value);
      // Exactly the double: %.17g reads back as itself.
      char buf[32];
      std::snprintf(buf, sizeof buf, "%.17g", f.at);
      std::string at(buf);
      out.push_back(Text(at.begin(), at.end()));
    }
  }
  return strings(env, out);
}

// The whole view's offset at `nowMs` from root effects (stamp's shake), px: [dx, dy].
JNIEXPORT jdoubleArray JNICALL Java_torph_core_TorphEngine_nativeRootOffset(JNIEnv *env, jclass, jlong ptr,
                                                                            jdouble nowMs) {
  auto [x, y] = of(ptr).session->rootOffset(nowMs);
  jdouble v[2] = {x, y};
  jdoubleArray out = env->NewDoubleArray(2);
  env->SetDoubleArrayRegion(out, 0, 2, v);
  return out;
}

// What the last layout drew (runs, ligatures): IDs, and [first, last] segment indices per box.
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeGroupIds(JNIEnv *env, jclass,
                                                                                            jlong ptr) {
  std::vector<Text> ids;
  for (auto &g : of(ptr).session->groups())
    ids.push_back(g.id);
  return strings(env, ids);
}

JNIEXPORT jintArray JNICALL Java_torph_core_TorphEngine_nativeGroupRanges(JNIEnv *env, jclass,
                                                                                            jlong ptr) {
  const auto &groups = of(ptr).session->groups();
  std::vector<jint> ranges;
  for (auto &g : groups) {
    ranges.push_back(static_cast<jint>(g.first));
    ranges.push_back(static_cast<jint>(g.last));
  }
  auto out = env->NewIntArray(static_cast<jsize>(ranges.size()));
  env->SetIntArrayRegion(out, 0, static_cast<jsize>(ranges.size()), ranges.data());
  return out;
}

// Words the last setText split: [wordId, letterId, letterText] triples.
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeSplits(JNIEnv *env, jclass,
                                                                                          jlong ptr) {
  std::vector<Text> out;
  for (auto &[word, letters] : of(ptr).session->splits())
    for (auto &l : letters) {
      out.push_back(word);
      out.push_back(l.id);
      out.push_back(l.text);
    }
  return strings(env, out);
}

JNIEXPORT jstring JNICALL Java_torph_core_TorphEngine_nativeJoinedId(JNIEnv *env, jclass,
                                                                                       jobjectArray ids) {
  Segments parts;
  for (jsize i = 0; i < env->GetArrayLength(ids); ++i) {
    auto s = static_cast<jstring>(env->GetObjectArrayElement(ids, i));
    parts.push_back({fromJava(env, s), {}, {}});
    env->DeleteLocalRef(s);
  }
  return toJava(env, joinedId(parts));
}

// geometry: x, y, w, h per segment. letterBoxes: x, y, w, h per letterIds entry.
JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeLayout(
    JNIEnv *env, jclass, jlong ptr, jfloatArray geometry, jdouble nowMs, jobjectArray letterIds,
    jfloatArray letterBoxes, jbooleanArray joinsNext) {
  std::vector<Box> boxes;
  {
    jsize n = env->GetArrayLength(geometry);
    std::vector<jfloat> g(static_cast<size_t>(n));
    env->GetFloatArrayRegion(geometry, 0, n, g.data());
    // x, y, w, h and the advance of a "0" in the segment's own style.
    for (jsize i = 0; i + 4 < n; i += 5)
      boxes.push_back({{}, g[i], g[i + 1], g[i + 2], g[i + 3], g[i + 4]});
  }
  std::map<Text, Box> letters;
  {
    jsize n = env->GetArrayLength(letterIds);
    std::vector<jfloat> b(static_cast<size_t>(n) * 4);
    if (n)
      env->GetFloatArrayRegion(letterBoxes, 0, n * 4, b.data());
    for (jsize i = 0; i < n; ++i) {
      auto s = static_cast<jstring>(env->GetObjectArrayElement(letterIds, i));
      letters[fromJava(env, s)] = {{}, b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3]};
      env->DeleteLocalRef(s);
    }
  }
  std::vector<bool> joins;
  {
    jsize n = env->GetArrayLength(joinsNext);
    std::vector<jboolean> j(static_cast<size_t>(n));
    env->GetBooleanArrayRegion(joinsNext, 0, n, j.data());
    bool any = false;
    for (auto v : j) {
      joins.push_back(v);
      any = any || v;
    }
    if (!any)
      joins.clear();
  }
  of(ptr).session->layout(std::move(boxes), nowMs, letters, joins);
}

// 43 floats per frame: x, y, w, h, opacity, scale, originX, originY, dx, dy, rotate, blur,
// clipTop, clipBottom, slot, phase, feather, tint, roll, rollFrom, rollDir, rollSteps, slotInset,
// rollSpacing, caret, rotateX, rotateY, perspective, turnX, turnY, turnZ, clipSides, glyph (0–32);
// backfaceHidden (33, C5); ma, mb, mc, md, mOriginX, mOriginY (34–39, C5); glow, glowAlpha, split
// (40–42, C8). Kotlin reads them by name: TorphFrame.kt. IDs follow from nativeFrameIds.
constexpr size_t kStride = 43;
static jfloatArray packFrames(JNIEnv *env, const std::vector<torph::Frame> &frames) {
  std::vector<jfloat> out;
  out.reserve(frames.size() * kStride);
  for (auto &f : frames) {
    size_t at = out.size();
    for (double v : {f.box.x, f.box.y, f.box.width, f.box.height, f.opacity, f.scale, f.originX, f.originY, f.dx,
                     f.dy, f.rotate, f.blur, f.clipTop, f.clipBottom, f.slot ? 1. : 0.,
                     static_cast<double>(f.phase), f.feather ? 1. : 0., f.tint, f.roll,
                     static_cast<double>(f.rollFrom), static_cast<double>(f.rollDir),
                     static_cast<double>(f.rollSteps), f.slotInset, f.rollSpacing, f.caret, f.rotateX,
                     f.rotateY, f.perspective, f.turnX, f.turnY, f.turnZ, f.clipSides,
                     static_cast<double>(f.glyph), static_cast<double>(f.backfaceHidden),
                     // C5's 2D linear part about its origin (slots 34–39).
                     f.ma, f.mb, f.mc, f.md, f.mOriginX, f.mOriginY})
      out.push_back(static_cast<jfloat>(v));
    out.resize(at + kStride, 0.f);
    // C8 (neon, glitch).
    out[at + 40] = static_cast<jfloat>(f.glow);
    out[at + 41] = static_cast<jfloat>(f.glowAlpha);
    out[at + 42] = static_cast<jfloat>(f.split);
  }
  jfloatArray array = env->NewFloatArray(static_cast<jsize>(out.size()));
  env->SetFloatArrayRegion(array, 0, static_cast<jsize>(out.size()), out.data());
  return array;
}

JNIEXPORT jfloatArray JNICALL Java_torph_core_TorphEngine_nativeSample(JNIEnv *env, jclass,
                                                                                         jlong ptr, jdouble nowMs) {
  auto &h = of(ptr);
  h.frames = h.session->sample(nowMs);
  return packFrames(env, h.frames);
}

// Testing (TorphFrame.roundTrip): every field of two Frames set by name to a distinct value; frame
// 1 is frame 0 + 100, its rollDir, bools and phase swapped. The Kotlin side checks each by name.
static std::vector<torph::Frame> debugFrames(bool negative = false) {
  std::vector<torph::Frame> out;
  for (int k = 0; k < 2; k++) {
    // The negative control writes every field of each frame from the other one (and swaps turnX
    // and turnY): every field read back must then fail.
    int v = negative ? 1 - k : k;
    double d = v * 100.;
    torph::Frame f{};
    f.box.segment.id = Text(k ? u"bridge-1" : u"bridge-0");
    f.box.x = 1.25 + d;
    f.box.y = 2.25 + d;
    f.box.width = 3.25 + d;
    f.box.height = 4.25 + d;
    f.opacity = .5 + d;
    f.scale = 6.25 + d;
    f.originX = 7.25 + d;
    f.originY = 8.25 + d;
    f.dx = 9.25 + d;
    f.dy = 10.25 + d;
    f.rotate = 11.25 + d;
    f.blur = 12.25 + d;
    f.clipTop = .125 + d;
    f.clipBottom = .375 + d;
    f.tint = .625 + d;
    f.roll = 18.25 + d;
    f.rollFrom = 19 + v * 100;
    f.rollDir = v ? 1 : -1;
    f.rollSteps = 21 + v * 100;
    f.slotInset = 22.25 + d;
    f.rollSpacing = -23.25 + d;
    f.caret = .875 + d;
    f.rotateX = 25.25 + d;
    f.rotateY = 26.25 + d;
    f.perspective = 27.25 + d;
    f.turnX = 28.25 + d;
    f.turnY = 29.25 + d;
    f.turnZ = -30.25 + d;
    f.clipSides = .0625 + d;
    f.glyph = 31 + v * 100;
    f.backfaceHidden = 33 + v * 100;
    f.ma = 34.25 + d;
    f.mb = 35.25 + d;
    f.mc = -36.25 + d;
    f.md = 37.25 + d;
    f.mOriginX = 38.25 + d;
    f.mOriginY = 39.25 + d;
    f.glow = 40.25 + d;
    f.glowAlpha = .1875 + d;
    f.split = -42.25 + d;
    if (negative)
      std::swap(f.turnX, f.turnY); // the negative control: a writer that mixes two fields up
    f.slot = v == 0;
    f.feather = v == 1;
    f.phase = v ? torph::Phase::Enter : torph::Phase::Exit;
    out.push_back(f);
  }
  return out;
}

JNIEXPORT jfloatArray JNICALL Java_torph_core_TorphEngine_nativeDebugFrames(JNIEnv *env, jclass, jboolean negative) {
  return packFrames(env, debugFrames(negative));
}

JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeDebugFrameIds(JNIEnv *env, jclass) {
  std::vector<Text> ids;
  for (auto &f : debugFrames())
    ids.push_back(f.box.segment.id);
  return strings(env, ids);
}

// C6: each box's substitutes this change, flat: id, count, text…, id, count, text…
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeSubstitutes(JNIEnv *env, jclass, jlong ptr) {
  std::vector<Text> flat;
  for (auto &[id, texts] : of(ptr).session->substitutes()) {
    flat.push_back(id);
    auto n = std::to_string(texts.size());
    flat.push_back(Text(n.begin(), n.end()));
    for (auto &t : texts)
      flat.push_back(t);
  }
  return strings(env, flat);
}

// The oracle's script clock starts: scramble's frame grid from `origin` (60 Hz) and its RNG
// reseeded (mulberry32(1), as the page seeds Math.random).
JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeScriptClock(JNIEnv *, jclass, jlong ptr, jdouble origin) {
  auto &s = *of(ptr).session;
  s.motion.frameOrigin = origin;
  s.motion.frameMs = 1000. / 60;
  s.motion.chainFrames = true;
  s.seed(1);
}

// Device px per CSS px (the density): a plugin option given in CSS px (squash's hop) is scaled by it.
JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeSetCssPx(JNIEnv *, jclass, jlong ptr, jdouble px) {
  of(ptr).session->motion.cssPx = px;
}

// Whether a leaving slot box (or one a transform list scales) starts from whole CSS px, as upstream
// places it, or from where the paragraph drew it (false: no jump at the change from rest).
JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeSetWholePixelExits(JNIEnv *, jclass, jlong ptr, jboolean on) {
  of(ptr).session->motion.wholePixelExits = on;
}

// mask's `from` as a function: the side it picked for the next change ("" none).
JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeSetSide(JNIEnv *env, jclass, jlong ptr, jstring side) {
  const char *c = env->GetStringUTFChars(side, nullptr);
  of(ptr).session->setSide(c ? std::string(c) : std::string());
  if (c)
    env->ReleaseStringUTFChars(side, c);
}

JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeFrameIds(JNIEnv *env, jclass,
                                                                                            jlong ptr) {
  std::vector<Text> ids;
  for (auto &f : of(ptr).frames)
    ids.push_back(f.box.segment.id);
  return strings(env, ids);
}

JNIEXPORT jboolean JNICALL Java_torph_core_TorphEngine_nativeActive(JNIEnv *, jclass, jlong ptr,
                                                                                      jdouble nowMs) {
  return of(ptr).session->active(nowMs) ? JNI_TRUE : JNI_FALSE;
}
}


extern "C" {
// counter: the renderer fades what follows the figure's prefix while they overlap (the
// composition's say: kept or dropped under a fill as the look says).
JNIEXPORT jboolean JNICALL Java_torph_core_TorphEngine_nativePrefixFade(JNIEnv *, jclass, jlong ptr) {
  return of(ptr).session->composition().prefixFade() ? JNI_TRUE : JNI_FALSE;
}

// The fill decoration's colours, ARGB (empty: none).
JNIEXPORT jintArray JNICALL Java_torph_core_TorphEngine_nativeFill(JNIEnv *env, jclass, jlong ptr) {
  const auto &fill = of(ptr).session->composition().fill;
  std::vector<jint> v;
  for (auto c : fill)
    v.push_back(static_cast<jint>(c));
  jintArray out = env->NewIntArray(static_cast<jsize>(v.size()));
  if (!v.empty())
    env->SetIntArrayRegion(out, 0, static_cast<jsize>(v.size()), v.data());
  return out;
}

// The engine's markers and run resolver (Marks.hpp) for one value. Styles: per name, its family
// ("" unset), [size, weight, letterSpacing] (NaN unset) and colour (when hasColor). Returns
// { int[] runs (start, end, hasColor, colour)…, double[] (size, weight, spacing)…, String[]
// families (null unset), metricKey, paintKey, int[] point nudges }.
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphEngine_nativeMarks(
    JNIEnv *env, jclass, jstring text, jstring preset, jstring decimal, jstring group, jobjectArray names,
    jobjectArray families, jdoubleArray numbers, jintArray colors, jbooleanArray hasColors, jdouble baseSize,
    jstring baseFamily, jdouble baseWeight) {
  Text t = fromJava(env, text);
  auto utf8 = [&](jstring s) {
    if (!s)
      return std::string();
    const char *c = env->GetStringUTFChars(s, nullptr);
    std::string out(c);
    env->ReleaseStringUTFChars(s, c);
    return out;
  };
  auto composed = composeNamed(utf8(preset));
  std::vector<Mark> marks;
  if (composed)
    marks = marksOf(composed->markers, t, NumberSymbols{fromJava(env, decimal), fromJava(env, group)});
  std::vector<MarkStyle> styles;
  jsize n = env->GetArrayLength(names);
  std::vector<jdouble> nums(static_cast<size_t>(n) * 3);
  std::vector<jint> cols(static_cast<size_t>(n));
  std::vector<jboolean> has(static_cast<size_t>(n));
  if (n) {
    env->GetDoubleArrayRegion(numbers, 0, n * 3, nums.data());
    env->GetIntArrayRegion(colors, 0, n, cols.data());
    env->GetBooleanArrayRegion(hasColors, 0, n, has.data());
  }
  for (jsize i = 0; i < n; ++i) {
    MarkStyle m;
    auto name = static_cast<jstring>(env->GetObjectArrayElement(names, i));
    auto family = static_cast<jstring>(env->GetObjectArrayElement(families, i));
    m.name = utf8(name);
    if (auto f = utf8(family); !f.empty())
      m.style.fontFamily = f;
    size_t k = static_cast<size_t>(i) * 3;
    if (!std::isnan(nums[k]))
      m.style.fontSize = nums[k];
    if (!std::isnan(nums[k + 1]))
      m.style.fontWeight = nums[k + 1];
    if (!std::isnan(nums[k + 2]))
      m.style.letterSpacing = nums[k + 2];
    if (has[static_cast<size_t>(i)])
      m.style.color = static_cast<uint32_t>(cols[static_cast<size_t>(i)]);
    env->DeleteLocalRef(name);
    if (family)
      env->DeleteLocalRef(family);
    styles.push_back(std::move(m));
  }
  auto runs = resolveRuns(t, marks, styles);
  std::vector<jint> ints;
  std::vector<jdouble> dbl;
  jclass string = env->FindClass("java/lang/String");
  jobjectArray fams = env->NewObjectArray(static_cast<jsize>(runs.size()), string, nullptr);
  for (size_t i = 0; i < runs.size(); ++i) {
    const auto &r = runs[i];
    ints.push_back(static_cast<jint>(r.start));
    ints.push_back(static_cast<jint>(r.end));
    ints.push_back(r.style.color ? 1 : 0);
    ints.push_back(static_cast<jint>(r.style.color.value_or(0)));
    dbl.push_back(r.style.fontSize.value_or(NAN));
    dbl.push_back(r.style.fontWeight.value_or(NAN));
    dbl.push_back(r.style.letterSpacing.value_or(NAN));
    if (r.style.fontFamily) {
      jstring f = env->NewStringUTF(r.style.fontFamily->c_str());
      env->SetObjectArrayElement(fams, static_cast<jsize>(i), f);
      env->DeleteLocalRef(f);
    }
  }
  std::vector<jint> nudges;
  if (composed && composed->look->pointNudge) {
    StyleFields base;
    base.fontSize = baseSize;
    if (auto f = utf8(baseFamily); !f.empty())
      base.fontFamily = f;
    if (!std::isnan(baseWeight))
      base.fontWeight = baseWeight;
    for (auto i : pointNudges(t, marks, runs, base))
      nudges.push_back(static_cast<jint>(i));
  }
  auto intArray = [&](const std::vector<jint> &v) {
    jintArray a = env->NewIntArray(static_cast<jsize>(v.size()));
    if (!v.empty())
      env->SetIntArrayRegion(a, 0, static_cast<jsize>(v.size()), v.data());
    return a;
  };
  jdoubleArray d = env->NewDoubleArray(static_cast<jsize>(dbl.size()));
  if (!dbl.empty())
    env->SetDoubleArrayRegion(d, 0, static_cast<jsize>(dbl.size()), dbl.data());
  jclass object = env->FindClass("java/lang/Object");
  jobjectArray out = env->NewObjectArray(6, object, nullptr);
  env->SetObjectArrayElement(out, 0, intArray(ints));
  env->SetObjectArrayElement(out, 1, d);
  env->SetObjectArrayElement(out, 2, fams);
  env->SetObjectArrayElement(out, 3, env->NewStringUTF(metricKey(runs).c_str()));
  env->SetObjectArrayElement(out, 4, env->NewStringUTF(paintKey(runs).c_str()));
  env->SetObjectArrayElement(out, 5, intArray(nudges));
  return out;
}

// The glyphs every slot of the look must clear (Preset::slotInk): what the slot padding is measured on.
JNIEXPORT jstring JNICALL Java_torph_core_TorphEngine_nativeSlotInk(JNIEnv *env, jclass, jlong ptr) {
  return toJava(env, of(ptr).session->preset().slotInk());
}
// The colour the last change flashes (trend), ARGB; 0 for none.
JNIEXPORT jint JNICALL Java_torph_core_TorphEngine_nativeTint(JNIEnv *, jclass, jlong ptr) {
  return static_cast<jint>(of(ptr).session->tint());
}
// C8, the look's shadow colours, ARGB: neon's glow (0: the text's own), then glitch's split pair
// (right, left) when it has one.
JNIEXPORT jintArray JNICALL Java_torph_core_TorphEngine_nativeShadowColors(JNIEnv *env, jclass, jlong ptr) {
  auto &p = of(ptr).session->preset();
  std::vector<jint> v{static_cast<jint>(p.glowColor)};
  if (p.splitColors) {
    v.push_back(static_cast<jint>(p.splitColors->first));
    v.push_back(static_cast<jint>(p.splitColors->second));
  }
  jintArray out = env->NewIntArray(static_cast<jsize>(v.size()));
  env->SetIntArrayRegion(out, 0, static_cast<jsize>(v.size()), v.data());
  return out;
}
}

// ── A self-sizing view's container size (engine Container.hpp) ──
extern "C" {

JNIEXPORT jlong JNICALL Java_torph_core_TorphEngine_nativeSizeCreate(JNIEnv *, jclass) {
  return reinterpret_cast<jlong>(new ContainerSize());
}

JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeSizeDestroy(JNIEnv *, jclass, jlong ptr) {
  delete reinterpret_cast<ContainerSize *>(ptr);
}

JNIEXPORT void JNICALL Java_torph_core_TorphEngine_nativeSizeBegin(JNIEnv *env, jclass, jlong ptr, jdouble width,
                                                                  jdouble height, jstring valueKey, jdouble durationMs,
                                                                  jstring ease, jstring preset, jdouble startMs,
                                                                  jboolean animate) {
  // The morph's own timing, read as the React Native shadow node reads it.
  TransitionOptions timing;
  if (!std::isnan(durationMs))
    timing.durationMs = durationMs;
  const char *e = env->GetStringUTFChars(ease, nullptr);
  std::string easing(e);
  env->ReleaseStringUTFChars(ease, e);
  if (!easing.empty()) {
    if (auto spring = parseSpring(easing)) {
      timing.easing = spring->curve;
      timing.durationMs = spring->durationMs;
    } else if (auto curve = parseEasing(easing)) {
      timing.easing = *curve;
    }
  }
  const char *p = env->GetStringUTFChars(preset, nullptr);
  timing.preset = presetNamed(std::string(p));
  env->ReleaseStringUTFChars(preset, p);
  const char *k = env->GetStringUTFChars(valueKey, nullptr);
  std::string key(k);
  env->ReleaseStringUTFChars(valueKey, k);
  reinterpret_cast<ContainerSize *>(ptr)->begin({width, height}, key, timing, startMs, animate);
}

// [width, height] at `nowMs`, NaN before the first value.
JNIEXPORT jdoubleArray JNICALL Java_torph_core_TorphEngine_nativeSizeSample(JNIEnv *env, jclass, jlong ptr,
                                                                           jdouble nowMs) {
  auto size = reinterpret_cast<ContainerSize *>(ptr)->sample(nowMs);
  jdouble values[2] = {size.width, size.height};
  auto out = env->NewDoubleArray(2);
  env->SetDoubleArrayRegion(out, 0, 2, values);
  return out;
}

JNIEXPORT jboolean JNICALL Java_torph_core_TorphEngine_nativeSizeActive(JNIEnv *, jclass, jlong ptr, jdouble nowMs) {
  return reinterpret_cast<ContainerSize *>(ptr)->active(nowMs) ? JNI_TRUE : JNI_FALSE;
}

// ── TorphSegmenter: the engine's own segmentText / diffSegments / segmentNumber (the testbench) ──
// One Engine per segmenter, so its ID counter carries from call to call. Segments cross as flat
// UTF-16 strings (IDs hold NULs): id, text, kind for each.

JNIEXPORT jlong JNICALL Java_torph_core_TorphSegmenter_nativeCreate(JNIEnv *, jclass) {
  return reinterpret_cast<jlong>(new Engine(Platform{}));
}

JNIEXPORT void JNICALL Java_torph_core_TorphSegmenter_nativeDestroy(JNIEnv *, jclass, jlong ptr) {
  delete reinterpret_cast<Engine *>(ptr);
}

// op 0: segment(value). 1: diff(previous, value). 2: number(value, previous, cursor, decimal);
// cursor < 0 none. Returns [n, (id, text, kind) × n, splits, (id, k, (id, text, kind) × k) × splits].
JNIEXPORT jobjectArray JNICALL Java_torph_core_TorphSegmenter_nativeCall(JNIEnv *env, jclass, jlong ptr, jint op,
                                                                       jstring value, jobjectArray previous,
                                                                       jint cursor, jstring decimal, jstring group,
                                                                       jstring locale) {
  auto &engine = *reinterpret_cast<Engine *>(ptr);
  engine.setPlatform(platformFor(env, decimal, group, locale));
  Segments prev;
  const jsize n = previous ? env->GetArrayLength(previous) : 0;
  for (jsize i = 0; i + 2 < n; i += 3) {
    Segment s;
    for (int k = 0; k < 3; ++k) {
      auto str = static_cast<jstring>(env->GetObjectArrayElement(previous, i + k));
      (k == 0 ? s.id : k == 1 ? s.text : s.kind) = fromJava(env, str);
      env->DeleteLocalRef(str);
    }
    prev.push_back(std::move(s));
  }
  Diff result;
  try {
    const Text text = fromJava(env, value);
    if (op == 0)
      result.segments = engine.segment(text);
    else if (op == 1)
      result = engine.diff(prev, text);
    else
      result.segments = engine.number(text, prev, cursor < 0 ? std::nullopt : std::optional<int>(cursor),
                                      fromJava(env, decimal));
  } catch (const std::exception &e) {
    env->ThrowNew(env->FindClass("java/lang/IllegalArgumentException"), e.what());
    return nullptr;
  }
  std::vector<Text> flat;
  auto number = [](size_t n) {
    auto digits = std::to_string(n);
    return Text(digits.begin(), digits.end());
  };
  auto put = [&](const Segments &segs) {
    flat.push_back(number(segs.size()));
    for (auto &s : segs) {
      flat.push_back(s.id);
      flat.push_back(s.text);
      flat.push_back(s.kind);
    }
  };
  put(result.segments);
  flat.push_back(number(result.splits.size()));
  for (auto &[id, segs] : result.splits) {
    flat.push_back(id);
    put(segs);
  }
  return strings(env, flat);
}

} // extern "C"
