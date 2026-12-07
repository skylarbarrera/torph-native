// Pages not mirrored yet: the site's sections, so the app's map is complete from day one.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Footer, Header, Page, Section } from '../components';
import { useRouter, type RouteName } from '../router';
import { color, font } from '../theme';

type Spec = { title: string; source: string; sections: string[]; extra?: { label: string; route: RouteName } };

const PAGES: Record<'plugins' | 'docs' | 'showcase' | 'testbench', Spec> = {
  plugins: {
    title: 'Plugins',
    source: 'site/src/surfaces/plugins',
    sections: ['Catalog: blur, mask, slot, flap, odometer, trend, wave and more', 'Compare: the same change under each plugin', 'Showcase frames: auth, boarding, player, terminal, weather'],
  },
  docs: {
    title: 'Docs',
    source: 'site/src/app/docs/*.mdx',
    sections: ['Getting started', 'Options', 'Numbers', 'Plugins', 'Writing plugins', 'Plugin reference', 'Debugging'],
  },
  showcase: { title: 'Showcase', source: 'site/src/surfaces/showcase', sections: ['Product screens built on torph'] },
  testbench: {
    title: 'Testbench',
    source: 'site/src/surfaces/testbench',
    sections: ['Every corpus case, scrubbable', 'Kerning, line height, long text, ticker, input and rest demos'],
    extra: { label: 'Open the native parity lab', route: 'parity' },
  },
};

export function Pending({ page }: { page: keyof typeof PAGES }) {
  const spec = PAGES[page];
  const { push } = useRouter();
  return (
    <Page>
      <Header />
      <Section title={spec.title}>
        <Text style={styles.note}>Not mirrored yet. Source: {spec.source}</Text>
        <View style={styles.list}>
          {spec.sections.map((s) => (
            <Text key={s} style={styles.item}>
              · {s}
            </Text>
          ))}
        </View>
        {spec.extra && (
          <Pressable onPress={() => push(spec.extra!.route)} style={styles.cta}>
            <Text style={styles.ctaText}>{spec.extra.label} →</Text>
          </Pressable>
        )}
      </Section>
      <Footer />
    </Page>
  );
}

const styles = StyleSheet.create({
  note: { fontFamily: font.primary, fontSize: 14, color: color.muted },
  list: { gap: 6 },
  item: { fontFamily: font.primary, fontSize: 15, lineHeight: 24, color: color.text },
  cta: { alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: color.card },
  ctaText: { fontFamily: font.primary, fontSize: 14, fontWeight: '500', color: color.white },
});
