cmake_minimum_required(VERSION 3.22.1)
project(torphnative LANGUAGES C CXX)

set(ENGINE
        ../cpp/engine/Container.cpp
        ../cpp/engine/Engine.cpp
        ../cpp/engine/Motion.cpp
        ../cpp/engine/Marks.cpp
        ../cpp/engine/Presets.cpp
        ../cpp/engine/Session.cpp
        ../cpp/engine/Tween.cpp
)
# Keeps the bezier search's float decisions identical to JavaScript's (engine README).
set_source_files_properties(${ENGINE} PROPERTIES COMPILE_OPTIONS "-ffp-contract=off")

# The core's library (../android-core), unless the app builds android-core as its own project.
option(TORPH_BUILD_CORE "Build libtorphcore here" ON)
set(TORPH_ROOT ${CMAKE_CURRENT_SOURCE_DIR}/..)
if (TORPH_BUILD_CORE)
  include(${TORPH_ROOT}/android-core/torphcore.cmake)
endif()
find_library(LOG_LIB log)

# React Native's binding: nitrogen's specs, the measuring shadow node and its size clock by tag.
# It builds the engine in too, for the shadow node's container size and timing.
set (PACKAGE_NAME torphnative)
add_library(${PACKAGE_NAME} SHARED
        src/main/cpp/cpp-adapter.cpp
        src/main/cpp/TorphReactJni.cpp
        ../cpp/TorphShadowNode.cpp
        ../cpp/TorphContainer.cpp
        ${ENGINE}
)
target_compile_features(${PACKAGE_NAME} PUBLIC cxx_std_20)

# Nitrogen specs
include(${CMAKE_CURRENT_SOURCE_DIR}/../nitrogen/generated/android/torphnative+autolinking.cmake)

target_include_directories(${PACKAGE_NAME} PRIVATE
        "src/main/cpp"
        "../cpp/engine"
        "../cpp"
        # nitrogen's view component, which the measuring shadow node (../cpp) builds on
        "../nitrogen/generated/shared/c++/views"
)
target_link_libraries(${PACKAGE_NAME} ${LOG_LIB} android)
