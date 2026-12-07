// site/src/surfaces/testbench/test-detail.tsx and sandbox-card.tsx.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { TextMorph } from 'react-native-torph-native';
import type { Result } from '@torph/test-cases';
import { EASINGS, Header, Primary, SPEEDS, Scrubber, Toggle, Verdict, morphText, placeholder, s, useMorphRefs, type Align, type EasingKey, type Speed } from './kit';
import { torph, type BenchCase } from './tests';

/** Segment IDs hold NULs ('\0pclassic\0…'); show them. */
const printable = (text: string) => text.replace(/\0/g, '\\0');

function SegmentInspector({ from, to }: { from: string; to: string }) {
  const engine = torph();
  const old = engine.segmentText(from, 'en');
  const { segments, splits } = engine.diffSegments(old, to, 'en');
  const oldIds = new Set(old.map((seg) => seg.id));
  const show = (v: string) => (v === ' ' ? '·' : v === '\n' ? '↵' : v === '​' ? '∅' : v);

  return (
    <View style={s.inspector}>
      <View style={s.inspectorRow}>
        <Text style={s.label}>before</Text>
        <View style={s.chips}>
          {old.map((seg, i) => (
            <View key={i} style={s.chip}>
              <Text style={s.chipText}>{show(seg.string)}</Text>
              <Text style={s.chipEm} numberOfLines={1}>
                {printable(seg.id)}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <View style={s.inspectorRow}>
        <Text style={s.label}>after</Text>
        <View style={s.chips}>
          {segments.map((seg, i) => {
            const kept = oldIds.has(seg.id);
            return (
              <View key={i} style={[s.chip, kept ? s.chipPersisted : s.chipNew]}>
                <Text style={[s.chipText, kept ? s.chipPersistedText : s.chipNewText]}>{show(seg.string)}</Text>
                <Text style={[s.chipEm, kept ? s.chipPersistedEm : s.chipNewEm]} numberOfLines={1}>
                  {printable(seg.id)}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
      {splits.size > 0 && (
        <View style={s.inspectorRow}>
          <Text style={s.label}>splits</Text>
          <View style={s.chips}>
            {[...splits.entries()].map(([word, chars]) => (
              <View key={word} style={s.chip}>
                <Text style={s.chipText}>{word}</Text>
                <Text style={s.chipEm}>{chars.length} chars</Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

export function TestDetail({
  test,
  result,
  speed,
  easing,
  align: globalAlign,
  debug,
  onTagClick,
}: {
  test: BenchCase;
  result: Result | null;
  speed: Speed;
  easing: EasingKey;
  align: Align;
  debug: boolean;
  onTagClick?: (tag: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [showInspector, setShowInspector] = useState(false);
  const [auto, setAuto] = useState(false);
  const { at, seek } = useMorphRefs();
  const align = test.align ?? globalAlign;

  const advance = useCallback(() => setIndex((i) => (i + 1) % test.values.length), [test.values.length]);

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(advance, 150);
    return () => clearInterval(id);
  }, [auto, advance]);

  const prev = (index - 1 + test.values.length) % test.values.length;

  return (
    <View style={s.detail}>
      <Header title={test.label} tags={test.tags} onTag={onTagClick} />
      <Text style={s.description}>{test.description}</Text>

      {/* A convenience, not a control: the Morph button is that. */}
      <Pressable onPress={advance} style={s.stage} accessible={false}>
        <TextMorph ref={at(0)} duration={SPEEDS[speed]} ease={EASINGS[easing]} debug={debug} style={[morphText, { textAlign: align, width: '100%' }]}>
          {test.values[index]!}
        </TextMorph>
      </Pressable>

      <View style={s.bar}>
        <Text style={s.step}>
          {index + 1} / {test.values.length}
        </Text>
        <Primary label="Morph" onPress={advance} />
        {test.tags.includes('spam') && <Toggle on={auto} label={auto ? 'Stop' : 'Auto'} onPress={() => setAuto((a) => !a)} />}
        <Toggle on={showInspector} label="Segments" onPress={() => setShowInspector((v) => !v)} />
        <Scrubber seek={seek} duration={SPEEDS[speed]} resetKey={index} />
        <View style={s.spacer} />
        <Verdict result={result} />
      </View>

      {result && (
        <Text style={s.assertion} selectable>
          {printable(result.detail)}
        </Text>
      )}

      {showInspector && <SegmentInspector from={test.values[prev]!} to={test.values[index]!} />}
    </View>
  );
}

export function SandboxCard({ speed, easing, align, debug }: { speed: Speed; easing: EasingKey; align: Align; debug: boolean }) {
  const [from, setFrom] = useState('hello world');
  const [to, setTo] = useState('world hello');
  const [current, setCurrent] = useState('hello world');
  const { at, seek } = useMorphRefs();
  const toggle = () => setCurrent((c) => (c === from ? to : from));

  return (
    <View style={s.detail}>
      <Header title="Sandbox" tags={['custom']} />
      <Text style={s.description}>Morph between any two values. Not part of the case corpus — nothing here is asserted.</Text>

      <View style={s.bar}>
        <View style={s.field}>
          <Text style={s.label}>from</Text>
          <TextInput
            style={[s.input, s.mono]}
            value={from}
            onChangeText={(v) => {
              setFrom(v);
              setCurrent(v);
            }}
            placeholderTextColor={placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="from"
          />
        </View>
        <View style={s.field}>
          <Text style={s.label}>to</Text>
          <TextInput style={[s.input, s.mono]} value={to} onChangeText={setTo} placeholderTextColor={placeholder} autoCapitalize="none" autoCorrect={false} accessibilityLabel="to" />
        </View>
      </View>

      <Pressable onPress={toggle} style={s.stage} accessible={false}>
        <TextMorph ref={at(0)} duration={SPEEDS[speed]} ease={EASINGS[easing]} debug={debug} style={[morphText, { textAlign: align, width: '100%' }]}>
          {current}
        </TextMorph>
      </Pressable>

      <View style={s.bar}>
        <Primary label="Morph" onPress={toggle} />
        <Scrubber seek={seek} duration={SPEEDS[speed]} resetKey={current} />
      </View>
    </View>
  );
}
