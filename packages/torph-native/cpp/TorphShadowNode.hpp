#pragma once

#include <TorphNative/private/views/HybridTorphNativeComponent.hpp>

#include <react/renderer/components/view/ConcreteViewShadowNode.h>
#include <react/renderer/core/ConcreteComponentDescriptor.h>
#include <react/renderer/textlayoutmanager/TextLayoutManager.h>

namespace margelo::nitro::torphnative::views {

using namespace facebook;

/**
 * Sizes the view the way ParagraphShadowNode sizes <Text>: the same AttributedString, measured by
 * React Native's own TextLayoutManager. Replaces nitrogen's plain (0x0 leaf) shadow node.
 */
class TorphShadowNode final : public react::ConcreteViewShadowNode<
                                  HybridTorphNativeComponentName,
                                  HybridTorphNativeProps,
                                  react::ViewEventEmitter,
                                  HybridTorphNativeState> {
 public:
  using ConcreteViewShadowNode::ConcreteViewShadowNode;

  static react::ShadowNodeTraits BaseTraits();

  void setTextLayoutManager(std::shared_ptr<const react::TextLayoutManager> textLayoutManager);

  /** The string and attributes <Text> would build from the same props; shared with the platform views. */
  static react::AttributedString attributedStringFor(const HybridTorphNativeProps& props, react::Float fontSizeMultiplier,
                                                    const std::string& text);

 protected:
  /** The size Yoga gets: the measured text, or while the value changes, the container's eased size. */
  react::Size measureContent(const react::LayoutContext& layoutContext,
                             const react::LayoutConstraints& layoutConstraints) const override;

  /** A state re-application is a container tick (TorphContainer): measure again. */
  bool shouldNewRevisionDirtyMeasurement(const react::ShadowNode& sourceShadowNode,
                                         const react::ShadowNodeFragment& fragment) const override;

 private:
  std::shared_ptr<const react::TextLayoutManager> textLayoutManager_;
};

/** nitro::ViewComponentDescriptor's behaviour (fast cloneProps, Android props-in-state), plus RN's TextLayoutManager. */
class TorphComponentDescriptor final : public react::ConcreteComponentDescriptor<TorphShadowNode> {
 public:
  explicit TorphComponentDescriptor(const react::ComponentDescriptorParameters& parameters);

  std::shared_ptr<const react::Props> cloneProps(const react::PropsParserContext& context,
                                                 const std::shared_ptr<const react::Props>& props,
                                                 react::RawProps rawProps) const override;

  void adopt(react::ShadowNode& shadowNode) const override;

 private:
  std::shared_ptr<const react::TextLayoutManager> textLayoutManager_;
};

} // namespace margelo::nitro::torphnative::views
