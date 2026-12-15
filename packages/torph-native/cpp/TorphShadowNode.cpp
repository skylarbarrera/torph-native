#include "TorphShadowNode.hpp"
#include "TorphContainer.hpp"
#include "Session.hpp"

#include <react/renderer/attributedstring/AttributedStringBox.h>
#include <react/renderer/attributedstring/ParagraphAttributes.h>
#include <react/renderer/attributedstring/TextAttributes.h>
#include <react/renderer/attributedstring/conversions.h>
#include <react/renderer/graphics/Color.h>
#include <react/renderer/core/LayoutContext.h>
#include <react/renderer/textlayoutmanager/TextLayoutContext.h>

#include <cmath>
#include <cstring>
#include <optional>
#include <string>

namespace margelo::nitro::torphnative::views {

react::ShadowNodeTraits TorphShadowNode::BaseTraits() {
  auto traits = ConcreteViewShadowNode::BaseTraits();
  traits.set(react::ShadowNodeTraits::Trait::LeafYogaNode);
  traits.set(react::ShadowNodeTraits::Trait::MeasurableYogaNode);
  return traits;
}

void TorphShadowNode::setTextLayoutManager(std::shared_ptr<const react::TextLayoutManager> textLayoutManager) {
  ensureUnsealed();
  textLayoutManager_ = std::move(textLayoutManager);
}

static react::SharedColor colorFromHex(const std::string& hex) {
  unsigned int value = 0;
  const char* digits = hex.c_str() + (hex.rfind('#', 0) == 0 ? 1 : 0);
  value = static_cast<unsigned int>(std::strtoul(digits, nullptr, 16));
  return react::colorFromRGBA((value >> 16) & 0xFF, (value >> 8) & 0xFF, value & 0xFF, 0xFF);
}

// RN's fontVariant from the prop's space-joined names, by RN's own parser (a style string, as <Text>
// takes one); nullopt for '' (unset), so nothing changes without one.
static std::optional<react::FontVariant> fontVariantOf(const std::string& names) {
  if (names.empty()) return std::nullopt;
  auto variant = react::FontVariant::Default;
  react::parseUnprocessedFontVariantString(names, variant);
  return variant;
}

// The engine's style fields for each named range, from the prop ('' and NaN unset).
static std::vector<torph::MarkStyle> markStylesOf(const HybridTorphNativeProps& props) {
  std::vector<torph::MarkStyle> out;
  auto add = [&](std::string name, std::string family, double size, double weight, std::string color, double spacing) {
    torph::MarkStyle m;
    m.name = std::move(name);
    if (!family.empty()) m.style.fontFamily = family;
    if (!std::isnan(size)) m.style.fontSize = size;
    if (!std::isnan(weight)) m.style.fontWeight = weight;
    if (!std::isnan(spacing)) m.style.letterSpacing = spacing;
    if (!color.empty()) {
      const char* digits = color.c_str() + (color.rfind('#', 0) == 0 ? 1 : 0);
      auto v = static_cast<uint32_t>(std::strtoul(digits, nullptr, 16));
      m.style.color = std::strlen(digits) > 6 ? v : (0xFF000000u | v);
    }
    out.push_back(std::move(m));
  };
  for (const auto& m : props.markStyles.value) {
    add(m.name, m.fontFamily, m.fontSize, m.fontWeight, m.color, m.letterSpacing);
  }
  return out;
}

// UTF-8 text as UTF-16, with each UTF-16 offset's byte offset (size UTF-16 + 1).
static torph::Text toUtf16(const std::string& s, std::vector<size_t>& byteAt) {
  torph::Text t;
  byteAt.clear();
  for (size_t i = 0; i < s.size();) {
    unsigned char c = s[i];
    uint32_t cp = c;
    size_t n = 1;
    if (c >= 0xF0 && i + 3 < s.size()) { cp = ((c & 0x07) << 18) | ((s[i + 1] & 0x3F) << 12) | ((s[i + 2] & 0x3F) << 6) | (s[i + 3] & 0x3F); n = 4; }
    else if (c >= 0xE0 && i + 2 < s.size()) { cp = ((c & 0x0F) << 12) | ((s[i + 1] & 0x3F) << 6) | (s[i + 2] & 0x3F); n = 3; }
    else if (c >= 0xC0 && i + 1 < s.size()) { cp = ((c & 0x1F) << 6) | (s[i + 1] & 0x3F); n = 2; }
    if (cp >= 0x10000) {
      cp -= 0x10000;
      t += static_cast<char16_t>(0xD800 + (cp >> 10));
      byteAt.push_back(i);
      t += static_cast<char16_t>(0xDC00 + (cp & 0x3FF));
      byteAt.push_back(i); // inside a pair: never a run boundary (resolveRuns snaps outward)
    } else {
      t += static_cast<char16_t>(cp);
      byteAt.push_back(i);
    }
    i += n;
  }
  byteAt.push_back(s.size());
  return t;
}

static torph::NumberSymbols symbolsOf(const HybridTorphNativeProps& props) {
  torph::NumberSymbols out;
  auto utf16 = [](const std::string& s) {
    std::vector<size_t> unused;
    return toUtf16(s, unused);
  };
  const auto& sym = props.numberSymbols.value;
  out.decimal = utf16(sym.decimal);
  out.group = utf16(sym.group);
  return out;
}

// The text's runs: the plugin list's marks styled by markStyles (Marks.hpp), one resolver for
// every surface.
static std::vector<torph::StyledRun> runsFor(const HybridTorphNativeProps& props, const torph::Text& text) {
  auto composed = torph::composeNamed(props.preset.value);
  if (!composed || composed->markers.empty()) return {{0, static_cast<uint32_t>(text.size()), {}}};
  auto marks = torph::marksOf(composed->markers, text, symbolsOf(props));
  return torph::resolveRuns(text, marks, markStylesOf(props));
}

react::AttributedString TorphShadowNode::attributedStringFor(const HybridTorphNativeProps& props,
                                                              react::Float fontSizeMultiplier, const std::string& text) {
  // ParagraphShadowNode::getContent: defaults, the layout context's multiplier, then the props.
  auto attributes = react::TextAttributes::defaultTextAttributes();
  attributes.fontSizeMultiplier = fontSizeMultiplier;
  if (!props.fontFamily.value.empty()) {
    attributes.fontFamily = props.fontFamily.value;
  }
  attributes.fontSize = static_cast<react::Float>(props.fontSize.value);
  // NaN = unset, exactly as <Text> leaves an unset style prop empty.
  if (!std::isnan(props.fontWeight.value)) {
    attributes.fontWeight = static_cast<react::FontWeight>(static_cast<int>(props.fontWeight.value));
  }
  attributes.lineHeight = static_cast<react::Float>(props.lineHeight.value);
  attributes.letterSpacing = static_cast<react::Float>(props.letterSpacing.value);
  attributes.allowFontScaling = props.allowFontScaling.value;
  if (auto variant = fontVariantOf(props.fontVariant.value)) attributes.fontVariant = variant;
  attributes.foregroundColor = colorFromHex(props.color.value);
  const auto align = props.textAlign.value;
  if (align == "left") {
    attributes.alignment = react::TextAlignment::Left;
  } else if (align == "center") {
    attributes.alignment = react::TextAlignment::Center;
  } else if (align == "right") {
    attributes.alignment = react::TextAlignment::Right;
  }

  react::AttributedString attributedString;
  std::vector<size_t> byteAt;
  const auto utf16 = toUtf16(text, byteAt);
  for (const auto& run : runsFor(props, utf16)) {
    const size_t from = byteAt[std::min<size_t>(run.start, byteAt.size() - 1)];
    const size_t to = byteAt[std::min<size_t>(run.end, byteAt.size() - 1)];
    if (to <= from) continue;
    auto styled = attributes;
    const auto& f = run.style;
    if (f.fontFamily) styled.fontFamily = *f.fontFamily;
    if (f.fontSize) styled.fontSize = static_cast<react::Float>(*f.fontSize);
    if (f.fontWeight) styled.fontWeight = static_cast<react::FontWeight>(static_cast<int>(*f.fontWeight));
    if (f.letterSpacing) styled.letterSpacing = static_cast<react::Float>(*f.letterSpacing);
    if (f.color) {
      const uint32_t c = *f.color;
      styled.foregroundColor = react::colorFromRGBA((c >> 16) & 0xFF, (c >> 8) & 0xFF, c & 0xFF, (c >> 24) & 0xFF);
    }
    react::AttributedString::Fragment fragment;
    fragment.string = text.substr(from, to - from);
    fragment.textAttributes = styled;
    attributedString.appendFragment(std::move(fragment));
  }
  return attributedString;
}

namespace {
/** What the shadow node measures for `text`: the text's own size, the value it is, its timing. */
container::Measured measureFor(const HybridTorphNativeProps& props, const react::TextLayoutManager& textLayoutManager,
                               react::Float fontSizeMultiplier, const react::TextLayoutContext& textLayoutContext,
                               const react::LayoutConstraints& layoutConstraints, const std::string& text) {
  const auto attributedString = TorphShadowNode::attributedStringFor(props, fontSizeMultiplier, text);
  const auto measurement = textLayoutManager.measure(
      react::AttributedStringBox{attributedString}, react::ParagraphAttributes{}, textLayoutContext, layoutConstraints);
  container::Measured out;
  out.target = layoutConstraints.clamp(measurement.size);

  // What a change of value is: the text and everything that shapes it.
  std::string valueKey = text;
  valueKey += '\0';
  valueKey += props.fontFamily.value;
  valueKey += '\0';
  valueKey += props.textAlign.value;
  if (auto variant = props.fontVariant.value; !variant.empty()) {
    valueKey += '\0';
    valueKey += variant;
  }
  for (double v : {props.fontSize.value, props.fontWeight.value, props.lineHeight.value, props.letterSpacing.value}) {
    valueKey += '\0';
    valueKey += std::to_string(v);
  }
  // What the marks change in shape (colour alone is not a new value).
  {
    std::vector<size_t> byteAt;
    valueKey += '\0';
    valueKey += torph::metricKey(runsFor(props, toUtf16(text, byteAt)));
  }
  out.valueKey = std::move(valueKey);
  if (!std::isnan(props.duration.value)) {
    out.timing.durationMs = props.duration.value;
  }
  if (auto ease = props.ease.value; !ease.empty()) {
    if (auto spring = torph::parseSpring(ease)) {
      out.timing.easing = spring->curve;
      out.timing.durationMs = spring->durationMs;
    } else if (auto curve = torph::parseEasing(ease)) {
      out.timing.easing = *curve;
    }
  }
  out.timing.preset = torph::presetNamed(props.preset.value);
  return out;
}
} // namespace

react::Size TorphShadowNode::measureContent(const react::LayoutContext& layoutContext,
                                            const react::LayoutConstraints& layoutConstraints) const {
  if (!textLayoutManager_) {
    return layoutConstraints.clamp({0, 0});
  }
  // What is shown: the prop, or text native code set since (a shared value).
  const auto text = container::textFor(getTag(), getConcreteProps().text.value);
  react::TextLayoutContext textLayoutContext{
      .pointScaleFactor = layoutContext.pointScaleFactor,
      .surfaceId = getSurfaceId(),
  };
  auto props = std::static_pointer_cast<const HybridTorphNativeProps>(getProps());
  auto measured =
      measureFor(*props, *textLayoutManager_, layoutContext.fontSizeMultiplier, textLayoutContext, layoutConstraints, text);
  // The same measure in this layout's context, for text set natively before the next layout.
  container::remember(getTag(), [props, textLayoutManager = textLayoutManager_,
                                 fontSizeMultiplier = layoutContext.fontSizeMultiplier, textLayoutContext,
                                 layoutConstraints](const std::string& next) {
    return measureFor(*props, *textLayoutManager, fontSizeMultiplier, textLayoutContext, layoutConstraints, next);
  });
  return container::sizeFor(getTag(), measured.target, measured.valueKey, measured.timing, true);
}

bool TorphShadowNode::shouldNewRevisionDirtyMeasurement(const react::ShadowNode& sourceShadowNode,
                                                        const react::ShadowNodeFragment& fragment) const {
  return fragment.state != nullptr ||
         ConcreteViewShadowNode::shouldNewRevisionDirtyMeasurement(sourceShadowNode, fragment);
}

TorphComponentDescriptor::TorphComponentDescriptor(const react::ComponentDescriptorParameters& parameters)
    : ConcreteComponentDescriptor(parameters, react::RawPropsParser()),
      textLayoutManager_(std::make_shared<const react::TextLayoutManager>(parameters.contextContainer)) {}

std::shared_ptr<const react::Props> TorphComponentDescriptor::cloneProps(const react::PropsParserContext& context,
                                                                         const std::shared_ptr<const react::Props>& props,
                                                                         react::RawProps rawProps) const {
  // As nitrogen's descriptor: parse once, then copy with Nitro's cached props constructor.
  rawProps.parse(this->rawPropsParser_);
  return TorphShadowNode::Props(context, /* & */ rawProps, props);
}

void TorphComponentDescriptor::adopt(react::ShadowNode& shadowNode) const {
  ConcreteComponentDescriptor::adopt(shadowNode);
  auto& node = static_cast<TorphShadowNode&>(shadowNode);
  node.setTextLayoutManager(textLayoutManager_);
#ifdef ANDROID
  // As nitrogen's descriptor: Android routes props to the Kotlin view through State.
  const std::shared_ptr<const HybridTorphNativeProps>& constProps = node.getConcreteSharedProps();
  const std::shared_ptr<HybridTorphNativeProps>& props = std::const_pointer_cast<HybridTorphNativeProps>(constProps);
  HybridTorphNativeState state{props};
  node.setStateData(std::move(state));
#endif
  // Where the renderer's container ticks re-apply state (TorphContainer).
  container::track(node.getTag(), node.getState());
}

} // namespace margelo::nitro::torphnative::views
