// site/src/surfaces/testbench/number-detail.tsx.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { TextMorph } from 'react-native-torph-native';
import type { Result } from '@torph/test-cases';
import { AlignmentInspector } from './number-demos';
import { DECIMALS, EASINGS, Header, Primary, SPEEDS, Scrubber, Toggle, Verdict, morphText, s, tabularStyle, useMorphRefs, type Align, type DecimalsKey, type EasingKey, type Locale, type Speed } from './kit';
import { decimalSeparator, formatValue, type NumberBenchCase } from './tests';

export function NumberDetail({
  test,
  result,
  speed,
  easing,
  align: globalAlign,
  locale: globalLocale,
  decimals: globalDecimals,
  tabular: globalTabular,
  onTagClick,
}: {
  test: NumberBenchCase;
  result: Result | null;
  speed: Speed;
  easing: EasingKey;
  align: Align;
  locale: Locale;
  decimals: DecimalsKey;
  tabular: boolean;
  onTagClick?: (tag: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [showInspector, setShowInspector] = useState(false);
  const [useCursors, setUseCursors] = useState(true);
  const [auto, setAuto] = useState(false);
  const { at, seek } = useMorphRefs();

  // A case that pins a setting is testing it, so it wins over the toolbar.
  const align = test.align ?? globalAlign;
  const locale = test.locale ?? globalLocale;
  const decimals = test.decimals ?? DECIMALS[globalDecimals];
  const decimalChar = decimalSeparator(locale);
  // …except tabular, which the toolbar can switch on but not off.
  const tabular = test.tabular || globalTabular;

  const advance = useCallback(() => setIndex((i) => (i + 1) % test.values.length), [test.values.length]);

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(advance, 150);
    return () => clearInterval(id);
  }, [auto, advance]);

  const prev = (index - 1 + test.values.length) % test.values.length;
  const cursor = useCursors && test.cursors ? test.cursors[index] : undefined;

  return (
    <View style={s.detail}>
      <Header title={test.label} tags={test.tags} onTag={onTagClick} />
      <Text style={s.description}>{test.description}</Text>

      {/* A convenience, not a control: the Morph button is that. */}
      <Pressable onPress={advance} style={s.stage} accessible={false}>
        <TextMorph
          ref={at(0)}
          duration={SPEEDS[speed]}
          ease={EASINGS[easing]}
          locale={locale}
          decimals={decimals}
          cursorIndex={cursor}
          style={[morphText, { textAlign: align, width: '100%' }, tabularStyle(tabular)]}
        >
          {test.values[index]!}
        </TextMorph>
      </Pressable>

      <View style={s.bar}>
        <Text style={s.step}>
          {index + 1} / {test.values.length}
        </Text>
        <Primary label="Morph" onPress={advance} />
        {test.tags.includes('spam') && <Toggle on={auto} label={auto ? 'Stop' : 'Auto'} onPress={() => setAuto((a) => !a)} />}
        {test.cursors && <Toggle on={useCursors} label="cursor" onPress={() => setUseCursors((c) => !c)} />}
        {test.tabular && <Text style={s.step}>tabular</Text>}
        <Toggle on={showInspector} label="Places" onPress={() => setShowInspector((v) => !v)} />
        <Scrubber seek={seek} duration={SPEEDS[speed]} resetKey={index} />
        <View style={s.spacer} />
        <Verdict result={result} />
      </View>

      {result && (
        <Text style={s.assertion} selectable>
          {result.detail}
        </Text>
      )}

      {showInspector && (
        <AlignmentInspector
          from={formatValue(test.values[prev]!, locale, decimals)}
          to={formatValue(test.values[index]!, locale, decimals)}
          cursor={cursor}
          decimalChar={decimalChar}
        />
      )}
    </View>
  );
}
