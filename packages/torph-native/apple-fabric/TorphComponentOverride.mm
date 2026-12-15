#import <React/RCTComponentViewFactory.h>
#import <React/RCTViewComponentView.h>
#import <react/renderer/componentregistry/ComponentDescriptorProvider.h>

#import "TorphShadowNode.hpp"
#import "TorphContainer.hpp"
#import "TorphContainerClock.h"


// nitrogen's generated component view (nitrogen/generated/ios/c++/views/HybridTorphNativeComponent.mm);
// declared here only to attach the category.
@interface HybridTorphNativeComponent : RCTViewComponentView
@end

using namespace facebook;

/// Swaps nitrogen's 0x0 leaf shadow node for TorphShadowNode, without editing generated code.
@implementation HybridTorphNativeComponent (TorphMeasuredShadowNode)

/// Hands the renderer (Swift, which can't see this target) the container clock's calls.
+ (void)load
{
  namespace container = margelo::nitro::torphnative::container;
  [TorphContainerClock installTick:^(NSInteger tag, double startMs, double nowMs) {
    container::tick(static_cast<int>(tag), startMs, nowMs);
  }
      active:^BOOL(NSInteger tag, double nowMs) {
        return container::active(static_cast<int>(tag), nowMs);
      }
      target:^CGSize(NSInteger tag) {
        auto size = container::target(static_cast<int>(tag));
        return CGSizeMake(size.width, size.height);
      }
      forget:^(NSInteger tag) {
        container::forget(static_cast<int>(tag));
      }];
  [TorphContainerClock installSetText:^(NSInteger tag, NSString *base, NSString *text) {
    container::setText(static_cast<int>(tag), std::string(base.UTF8String), std::string(text.UTF8String));
  }];
}

+ (react::ComponentDescriptorProvider)componentDescriptorProvider
{
  return react::concreteComponentDescriptorProvider<margelo::nitro::torphnative::views::TorphComponentDescriptor>();
}

@end
