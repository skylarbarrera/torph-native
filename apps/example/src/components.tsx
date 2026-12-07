import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { TextMorph, blur } from 'react-native-torph-native';
import { useRouter, type RouteName } from './router';
import { color, font, rem } from './theme';

/** site .page/.container: 4rem top, 1rem sides, 2.5rem between sections. */
export function Page({ children, gap = rem(2.5) }: { children: ReactNode; gap?: number }) {
  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.pageContent, { gap }]}>
      {children}
    </ScrollView>
  );
}

const LINKS: { route: RouteName; label: string }[] = [
  { route: 'gallery', label: 'Gallery' },
  { route: 'docs', label: 'Docs' },
  { route: 'plugins', label: 'Plugins' },
  { route: 'examples', label: 'Examples' },
  { route: 'balance', label: 'Balance' },
];

/** components/header. */
export function Header() {
  const { push } = useRouter();
  return (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        <Pressable onPress={() => push('home')}>
          <Text style={styles.h1}>{'<TextMorph />'}</Text>
        </Pressable>
        <Text style={styles.tagline}>Text continuity for interfaces on the web.</Text>
      </View>
      <View style={styles.nav}>
        {LINKS.map((l) => (
          <Pressable key={l.route} onPress={() => push(l.route)} hitSlop={8}>
            <Text style={styles.link}>{l.label}</Text>
          </Pressable>
        ))}
        <GitHubMark />
      </View>
    </View>
  );
}

/** components/footer. */
export function Footer() {
  const { push } = useRouter();
  return (
    <View style={styles.footer}>
      <View style={styles.credits}>
        <Text style={styles.footerText}>Crafted for the web by</Text>
        <View style={styles.author}>
          <Image source={{ uri: 'https://lochie.me/avatar.jpg' }} style={styles.avatar} />
          <Text style={styles.footerText}>Lochie</Text>
        </View>
      </View>
      <View style={styles.details}>
        <Text style={styles.footerMuted}>v0.2.0</Text>
        <Text style={styles.dot}>•</Text>
        <Text style={styles.footerMuted}>GitHub</Text>
        <Text style={styles.dot}>•</Text>
        <Pressable onPress={() => push('showcase')}>
          <Text style={styles.footerMuted}>Showcase</Text>
        </Pressable>
        <Text style={styles.dot}>•</Text>
        <Pressable onPress={() => push('testbench')}>
          <Text style={styles.footerMuted}>Testbench</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A section with the site's small white h2. */
export function Section({ title, children, gap = rem(1) }: { title: string; children: ReactNode; gap?: number }) {
  return (
    <View style={{ gap }}>
      <Text style={styles.h2}>{title}</Text>
      {children}
    </View>
  );
}

/** components/button: scales to 0.96 while pressed; pressed-state background #131313. */
export function Button({ pressed, onPress, children, style }: { pressed?: boolean; onPress?: () => void; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.timing(scale, { toValue: v, duration: 100, useNativeDriver: true }).start();
  return (
    <Pressable onPress={onPress} onPressIn={() => to(0.96)} onPressOut={() => to(1)}>
      <Animated.View style={[styles.button, pressed && styles.buttonPressed, style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

const COPY_BLUR = [blur()];

/** components/codeblock: the morphing code with a Copy → Copied control. */
export function CodeBlock({ children }: { children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <View style={styles.code}>
      {/* Lines stay whole, as the site's <pre>: long ones scroll sideways. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
        {children}
      </ScrollView>
      <Pressable onPress={() => setCopied(true)} hitSlop={10} style={styles.copy}>
        <TextMorph plugins={COPY_BLUR} style={styles.copyLabel}>
          {copied ? 'Copied' : 'Copy'}
        </TextMorph>
      </Pressable>
    </View>
  );
}

/** A rotating arc, as the site's spinner SVG (demos/action.tsx). */
export function Spinner({ size = 21, tint = color.white }: { size?: number; tint?: string }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 500, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const ring = { width: size, height: size, borderRadius: size / 2, borderWidth: 3 };
  return (
    <View style={{ width: size, height: size }}>
      <View style={[StyleSheet.absoluteFill, ring, { borderColor: tint, opacity: 0.1 }]} />
      <Animated.View style={[StyleSheet.absoluteFill, ring, { borderColor: 'transparent', borderRightColor: tint, borderBottomColor: tint, transform: [{ rotate }, { rotate: '-45deg' }] }]} />
    </View>
  );
}

/** The site's filled check (demos/action.tsx). */
export function Check({ size = 21 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.42, height: size * 0.22, borderLeftWidth: 2.5, borderBottomWidth: 2.5, borderColor: '#000000d9', transform: [{ rotate: '-45deg' }, { translateY: -size * 0.04 }] }} />
    </View>
  );
}

function GitHubMark() {
  return (
    <View style={styles.github}>
      <Text style={styles.githubGlyph}>GH</Text>
    </View>
  );
}

/** Not on the native side yet: names what a demo is waiting for. */
export function NeedsBadge({ needs }: { needs: readonly string[] }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>needs {needs.join(' + ')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.body },
  pageContent: { paddingTop: rem(4), paddingBottom: rem(4), paddingHorizontal: rem(1) },
  header: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  headerLeft: { flex: 1, gap: 4 },
  h1: { fontFamily: font.primary, fontSize: 16, fontWeight: '500', color: color.white, lineHeight: 25.6 },
  tagline: { fontFamily: font.primary, fontSize: 16, color: color.text, lineHeight: 25.6 },
  nav: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', columnGap: 14, rowGap: 4, maxWidth: 110, alignSelf: 'flex-start' },
  link: { fontFamily: font.primary, fontSize: 13, color: color.muted, lineHeight: 20.8 },
  github: { width: 16, height: 16, borderRadius: 8, backgroundColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  githubGlyph: { fontSize: 6, fontWeight: '700', color: color.body },
  h2: { fontFamily: font.primary, fontSize: 14, fontWeight: '500', color: color.white },
  footer: { alignItems: 'center', gap: 8, paddingTop: rem(4) },
  credits: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, paddingRight: 10.8 },
  avatar: { width: 20, height: 20, borderRadius: 10, backgroundColor: color.border },
  footerText: { fontFamily: font.primary, fontSize: 14, lineHeight: 20, color: color.text },
  details: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  footerMuted: { fontFamily: font.primary, fontSize: 14, lineHeight: 20, color: color.muted },
  dot: { fontSize: 14, color: 'rgba(255,255,255,0.12)' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: color.card },
  buttonPressed: { backgroundColor: color.card },
  code: { flexDirection: 'row', alignItems: 'flex-start', padding: 16, borderRadius: 12, backgroundColor: color.code, gap: 8 },
  copy: { paddingTop: 1 },
  copyLabel: { fontFamily: font.primary, fontSize: 13, color: color.muted },
  badge: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: 'rgba(255, 206, 68, 0.12)' },
  badgeText: { fontFamily: font.primary, fontSize: 11, fontWeight: '500', color: color.primary },
});

export const shared = styles;
