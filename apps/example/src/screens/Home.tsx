// site/src/surfaces/homepage.
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { TextMorph } from 'react-native-torph-native';
import { Button, CodeBlock, Footer, Header, Page, Section } from '../components';
import { HOME_DEMOS } from '../demos/registry';
import { color, font, rem } from '../theme';

const PKG = { npm: 'npm i torph', pnpm: 'pnpm i torph', yarn: 'yarn add torph', bun: 'bun i torph' } as const;
type Pkg = keyof typeof PKG;

const TEXT = 'Hello world';
const FRAMEWORKS = [
  { name: 'React', entry: 'torph/react', logo: { glyph: '⚛', tint: '#58c4dc' }, example: `<TextMorph>{"${TEXT}"}</TextMorph>` },
  {
    name: 'TypeScript',
    entry: 'torph',
    logo: { glyph: 'TS', tint: '#3178c6', box: true },
    example: `const textmorph = new TextMorph({\n  element: document.getElementById('morph'),\n  // options\n});\n\ntextmorph.update('${TEXT}');\n`,
  },
  {
    name: 'Vue',
    entry: 'torph/vue',
    logo: { glyph: 'V', tint: '#41b883' },
    example: `<template>\n  <TextMorph :text="${TEXT}" />\n</template>\n\n<script setup>\n  import { TextMorph } from "torph/vue";\n</script>`,
  },
  { name: 'Svelte', entry: 'torph/svelte', logo: { glyph: 'S', tint: '#ff3e00' }, example: `<TextMorph text="${TEXT}" />` },
];

/** homepage/examples: a 2-up grid on desktop, a snapping row of 80% cards under 600px. */
function Examples() {
  const { width } = useWindowDimensions();
  const card = (width - rem(2)) * 0.8;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={card + rem(1.5)}
      decelerationRate="fast"
      style={{ marginHorizontal: -rem(1) }}
      contentContainerStyle={{ paddingHorizontal: rem(1), gap: rem(1.5) }}
    >
      {HOME_DEMOS.map((Demo, i) => (
        <View key={i} style={[styles.card, { width: card, height: card / 1.6 }]}>
          <Demo />
        </View>
      ))}
    </ScrollView>
  );
}

function InstallCommands() {
  const [pkg, setPkg] = useState<Pkg>('npm');
  return (
    <View style={{ marginTop: -rem(1) }}>
      <View style={styles.commands}>
        {(Object.keys(PKG) as Pkg[]).map((k) => (
          <Text key={k} onPress={() => setPkg(k)} style={[styles.command, k === pkg && styles.commandActive]}>
            {k}
          </Text>
        ))}
      </View>
      <CodeBlock>
        <View style={{ flexDirection: 'row' }}>
          <Text style={[styles.mono, { opacity: 0.4 }]}>{'$ '}</Text>
          <TextMorph style={styles.mono}>{PKG[pkg]}</TextMorph>
        </View>
      </CodeBlock>
    </View>
  );
}

function Usage() {
  const [i, setI] = useState(0);
  const f = FRAMEWORKS[i]!;
  const code = `import { TextMorph } from '${f.entry}'\n\n${f.example}`;
  return (
    <View>
      <View style={styles.controls}>
        {FRAMEWORKS.map((fw, k) => (
          <Button key={fw.name} pressed={k === i} onPress={() => setI(k)} style={styles.logoButton}>
            <View style={[styles.logo, fw.logo.box && { backgroundColor: fw.logo.tint, borderRadius: 3 }]}>
              <Text style={[styles.logoGlyph, { color: fw.logo.box ? color.white : fw.logo.tint }]}>{fw.logo.glyph}</Text>
            </View>
          </Button>
        ))}
      </View>
      <CodeBlock>
        <TextMorph style={styles.codeText}>{code}</TextMorph>
      </CodeBlock>
    </View>
  );
}

export function Home() {
  return (
    <Page>
      <Header />
      <Examples />
      <Section title="Install">
        <InstallCommands />
      </Section>
      <Section title="Usage">
        <Usage />
      </Section>
      <Footer />
    </Page>
  );
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: color.card },
  commands: { flexDirection: 'row', gap: 16 },
  command: { paddingVertical: 16, fontFamily: font.primary, fontSize: 13, fontWeight: '500', color: color.white, opacity: 0.35 },
  commandActive: { opacity: 1 },
  mono: { fontFamily: font.mono, fontSize: 16, color: color.white },
  codeText: { fontFamily: font.mono, fontSize: 14, lineHeight: 22, color: color.white },
  controls: { flexDirection: 'row', gap: 8, paddingBottom: 16 },
  logoButton: { padding: 12, paddingHorizontal: 12 },
  logo: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  logoGlyph: { fontSize: 15, fontWeight: '700' },
});
