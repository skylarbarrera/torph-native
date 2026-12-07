# The core's native library: the engine and its JNI for torph.core's Kotlin. No React Native.
# Included by android-core's own CMakeLists.txt and, when it builds the core too, React Native's.
# TORPH_ROOT: the package root (the folder holding cpp/ and android-core/).
set(TORPH_ENGINE
        ${TORPH_ROOT}/cpp/engine/Container.cpp
        ${TORPH_ROOT}/cpp/engine/Engine.cpp
        ${TORPH_ROOT}/cpp/engine/Motion.cpp
        ${TORPH_ROOT}/cpp/engine/Marks.cpp
        ${TORPH_ROOT}/cpp/engine/Presets.cpp
        ${TORPH_ROOT}/cpp/engine/Session.cpp
        ${TORPH_ROOT}/cpp/engine/Tween.cpp
)
# Keeps the bezier search's float decisions identical to JavaScript's (engine README).
set_source_files_properties(${TORPH_ENGINE} PROPERTIES COMPILE_OPTIONS "-ffp-contract=off")

add_library(torphcore SHARED ${TORPH_ENGINE} ${TORPH_ROOT}/android-core/src/main/cpp/TorphCoreJni.cpp)
target_compile_features(torphcore PUBLIC cxx_std_20)
target_include_directories(torphcore PRIVATE "${TORPH_ROOT}/cpp/engine")
find_library(LOG_LIB log)
target_link_libraries(torphcore ${LOG_LIB} android icu) # NDK ICU (API 31+): word and grapheme breaks
