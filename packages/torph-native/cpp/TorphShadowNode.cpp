#include "TorphShadowNode.hpp"
#include "TorphContainer.hpp"
#include "Session.hpp"

#include <NitroModules/ReactNativeCore.hpp>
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

#ifdef ANDROID
#include <fbjni/fbjni.h>
#endif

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

// Nitro v1 keeps string props in the platform's own type: a Swift String on Apple, a JNI string on Android.
#ifdef ANDROID
static std::string toStd(const jni::global_ref<jni::JString>& value) {
  if (!value) return {};
  // Layout runs on React Native's own threads; make sure this one can talk to the JVM.
  jni::ThreadScope scope;
  return value->toStdString();
}
#else
static std::string toStd(const swift::String& value) {
  return std::string(value);
}
#endif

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
#ifdef ANDROID
  if (!props.markStyles.get()) return out;
  jni::ThreadScope scope;
  auto styles = jni::make_local(props.markStyles.get());
  for (size_t i = 0; i < styles->size(); ++i) {
    auto m = styles->getElement(i);
    auto str = [](jni::local_ref<jni::JString> s) { return s ? s->toStdString() : std::string(); };
    add(str(m->getName()), str(m->getFontFamily()), m->getFontSize(), m->getFontWeight(), str(m->getColor()), m->getLetterSpacing());
  }
#else
  const auto& styles = props.markStyles.get();
  for (swift::Int i = 0; i < styles.getCount(); ++i) {
    auto m = styles[i];
    add(std::string(m.getName()), std::string(m.getFontFamily()), m.getFontSize(), m.getFontWeight(), std::string(m.getColor()),
        m.getLetterSpacing());
  }
#endif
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
#ifdef ANDROID
  if (!props.numberSymbols.get()) return out;
  jni::ThreadScope scope;
  auto sym = jni::make_local(props.numberSymbols.get());
  auto d = sym->getDecimal(), g = sym->getGroup();
  if (d) out.decimal = utf16(d->toStdString());
  if (g) out.group = utf16(g->toStdString());
#else
  const auto& sym = props.numberSymbols.get();
  out.decimal = utf16(std::string(sym.getDecimal()));
  out.group = utf16(std::string(sym.getGroup()));
#endif
  return out;
}

// The text's runs: the plugin list's marks styled by markStyles (Marks.hpp), one resolver for
// every surface.
static std::vector<torph::StyledRun> runsFor(const HybridTorphNativeProps& props, const torph::Text& text) {
  auto composed = torph::composeNamed(toStd(props.preset.get()));
  if (!composed || composed->markers.empty()) return {{0, static_cast<uint32_t>(text.size()), {}}};
  auto marks = torph::marksOf(composed->markers, text, symbolsOf(props));
  return torph::resolveRuns(text, marks, markStylesOf(props));
}

react::AttributedString TorphShadowNode::attributedStringFor(const HybridTorphNativeProps& props,
                                                              react::Float fontSizeMultiplier, const std::string& text) {
  // ParagraphShadowNode::getContent: defaults, the layout context's multiplier, then the props.
  auto attributes = react::TextAttributes::defaultTextAttributes();
  attributes.fontSizeMultiplier = fontSizeMultiplier;
  if (!toStd(props.fontFamily.get()).empty()) {
    attributes.fontFamily = toStd(props.fontFamily.get());
  }
  attributes.fontSize = static_cast<react::Float>(props.fontSize.get());
  // NaN = unset, exactly as <Text> leaves an unset style prop empty.
  if (!std::isnan(props.fontWeight.get())) {
    attributes.fontWeight = static_cast<react::FontWeight>(static_cast<int>(props.fontWeight.get()));
  }
  attributes.lineHeight = static_cast<react::Float>(props.lineHeight.get());
  attributes.letterSpacing = static_cast<react::Float>(props.letterSpacing.get());
  attributes.allowFontScaling = props.allowFontScaling.get();
  if (auto variant = fontVariantOf(toStd(props.fontVariant.get()))) attributes.fontVariant = variant;
  attributes.foregroundColor = colorFromHex(toStd(props.color.get()));
  const auto align = toStd(props.textAlign.get());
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
  valueKey += toStd(props.fontFamily.get());
  valueKey += '\0';
  valueKey += toStd(props.textAlign.get());
  if (auto variant = toStd(props.fontVariant.get()); !variant.empty()) {
    valueKey += '\0';
    valueKey += variant;
  }
  for (double v : {props.fontSize.get(), props.fontWeight.get(), props.lineHeight.get(), props.letterSpacing.get()}) {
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
  if (!std::isnan(props.duration.get())) {
    out.timing.durationMs = props.duration.get();
  }
  if (auto ease = toStd(props.ease.get()); !ease.empty()) {
    if (auto spring = torph::parseSpring(ease)) {
      out.timing.easing = spring->curve;
      out.timing.durationMs = spring->durationMs;
    } else if (auto curve = torph::parseEasing(ease)) {
      out.timing.easing = *curve;
    }
  }
  out.timing.preset = torph::presetNamed(toStd(props.preset.get()));
  return out;
}
} // namespace

react::Size TorphShadowNode::measureContent(const react::LayoutContext& layoutContext,
                                            const react::LayoutConstraints& layoutConstraints) const {
  if (!textLayoutManager_) {
    return layoutConstraints.clamp({0, 0});
  }
  // What is shown: the prop, or text native code set since (a shared value).
  const auto text = container::textFor(getTag(), toStd(getConcreteProps().text.get()));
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
    : ConcreteComponentDescriptor(parameters),
      textLayoutManager_(std::make_shared<const react::TextLayoutManager>(parameters.contextContainer)) {}

std::shared_ptr<const react::Props> TorphComponentDescriptor::cloneProps(const react::PropsParserContext& context,
                                                                         const std::shared_ptr<const react::Props>& props,
                                                                         react::RawProps rawProps) const {
  rawProps.parse(this->rawPropsParser_);
  return TorphShadowNode::Props(context, /* & */ rawProps, props);
}

void TorphComponentDescriptor::adopt(react::ShadowNode& shadowNode) const {
  ConcreteComponentDescriptor::adopt(shadowNode);
  auto& node = static_cast<TorphShadowNode&>(shadowNode);
  node.setTextLayoutManager(textLayoutManager_);
  // Where the renderer's container ticks re-apply state (TorphContainer).
  container::track(node.getTag(), node.getState());
#ifdef ANDROID
  // nitro::ViewComponentDescriptor::adopt: Android routes props to the Kotlin view through State.
  auto constProps = std::static_pointer_cast<const HybridTorphNativeProps>(node.getProps());
  const auto& previousProps = node.getStateData().getProps();
  if (previousProps != nullptr && constProps->hasSameProps(*previousProps)) {
    return;
  }
  HybridTorphNativeState state{std::move(constProps)};
  node.setStateData(std::move(state));
#endif
}

} // namespace margelo::nitro::torphnative::views
