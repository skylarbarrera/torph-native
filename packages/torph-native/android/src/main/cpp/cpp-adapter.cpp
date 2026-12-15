#include "torphnativeOnLoad.hpp"
#include "TorphShadowNode.hpp"

#include <fbjni/fbjni.h>
#include <jni.h>
#include <react/fabric/CoreComponentsRegistry.h>
#include <react/renderer/componentregistry/ComponentDescriptorProvider.h>

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() {
    // The first provider registered for a component name wins, so ours goes in before nitrogen's
    // plain one (registered by registerAllNatives): TorphShadowNode measures like <Text>, with no
    // edits to generated code.
    facebook::react::CoreComponentsRegistry::sharedProviderRegistry()->add(
        facebook::react::concreteComponentDescriptorProvider<margelo::nitro::torphnative::views::TorphComponentDescriptor>());
    margelo::nitro::torphnative::registerAllNatives();
  });
}
