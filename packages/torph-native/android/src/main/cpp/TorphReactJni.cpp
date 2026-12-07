// JNI for React Native's side of the container size: the shadow node's entries, by React tag
// (cpp/TorphContainer.hpp). The core's Kotlin reaches it through TorphReactSizing.
#include "TorphContainer.hpp"

#include <jni.h>
#include <string>

// ── The container: the view's own size, eased as upstream's root (see TorphContainer.hpp) ──
extern "C" {

JNIEXPORT void JNICALL Java_com_margelo_nitro_torphnative_TorphReactSizing_nativeTick(JNIEnv *, jclass, jint tag,
                                                                                       jdouble startMs, jdouble nowMs) {
  margelo::nitro::torphnative::container::tick(tag, startMs, nowMs);
}

JNIEXPORT jboolean JNICALL Java_com_margelo_nitro_torphnative_TorphReactSizing_nativeActive(JNIEnv *, jclass, jint tag,
                                                                                             jdouble nowMs) {
  return margelo::nitro::torphnative::container::active(tag, nowMs) ? JNI_TRUE : JNI_FALSE;
}

// The size the new value lays out at, in dp: [width, height], NaN when unknown.
JNIEXPORT jdoubleArray JNICALL Java_com_margelo_nitro_torphnative_TorphReactSizing_nativeTarget(JNIEnv *env, jclass,
                                                                                                 jint tag) {
  auto size = margelo::nitro::torphnative::container::target(tag);
  jdouble values[2] = {size.width, size.height};
  auto out = env->NewDoubleArray(2);
  env->SetDoubleArrayRegion(out, 0, 2, values);
  return out;
}

JNIEXPORT void JNICALL Java_com_margelo_nitro_torphnative_TorphReactSizing_nativeForget(JNIEnv *, jclass, jint tag) {
  margelo::nitro::torphnative::container::forget(tag);
}

// Native code set the text: it stands in for the `text` prop while that prop is still `base`.
JNIEXPORT void JNICALL Java_com_margelo_nitro_torphnative_TorphReactSizing_nativeSetText(JNIEnv *env, jclass, jint tag,
                                                                                     jstring base, jstring text) {
  auto str = [env](jstring s) {
    const char *c = env->GetStringUTFChars(s, nullptr);
    std::string out(c);
    env->ReleaseStringUTFChars(s, c);
    return out;
  };
  margelo::nitro::torphnative::container::setText(tag, str(base), str(text));
}

} // extern "C"
