import { StyleSheet } from 'react-native';
import { color, font, rem } from '../theme';

/** site/src/surfaces/demos/inline.module.scss, the preview primitives. */
export const s = StyleSheet.create({
  // The value under test.
  stage: { fontFamily: font.secondary, fontSize: rem(1.5), fontWeight: '600', lineHeight: rem(1.5) * 1.35, color: color.white },
  stageLarge: { fontSize: rem(2.25), lineHeight: rem(2.25) * 1.35 },
  stageSmall: { fontSize: rem(1.125), lineHeight: rem(1.125) * 1.35 },
  mono: { fontFamily: font.mono, fontWeight: '400' },
  prompt: { color: color.muted },
  caption: { fontFamily: font.secondary, fontSize: rem(0.6875), fontWeight: '500', color: color.muted },
  split: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', width: '100%', paddingHorizontal: rem(2) },
  splitItem: { alignItems: 'center', justifyContent: 'center', gap: rem(0.375) },
  row: { flexDirection: 'row', alignItems: 'center' },
  // A pill that reads as a button.
  chip: { flexDirection: 'row', alignItems: 'center', gap: rem(0.5), paddingVertical: rem(0.625), paddingHorizontal: rem(1.125), borderRadius: 999, backgroundColor: color.bodyLight },
  chipText: { fontFamily: font.secondary, fontSize: rem(1), fontWeight: '500', color: color.white },
  badge: { flexDirection: 'row', alignItems: 'center', paddingVertical: rem(0.375), paddingHorizontal: rem(0.875), borderRadius: 999, backgroundColor: color.bodyLight },
  badgeText: { fontFamily: font.secondary, fontSize: rem(1.375), fontWeight: '600', color: color.white },
  driven: { alignItems: 'center', gap: rem(1.25), width: '100%' },
  prose: { justifyContent: 'flex-end', width: '100%', maxWidth: rem(14), height: rem(10), overflow: 'hidden' },
  proseText: { fontFamily: font.secondary, fontSize: rem(0.9375), fontWeight: '500', lineHeight: rem(0.9375) * 1.6, color: color.white },
});

/** TextMorph's root is nowrap on the web, so breaks are explicit (demos/wrap.ts). */
export const wrap = (text: string, maxChars: number) => {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
};

/** The springs the site passes as `ease`. */
export const SPRING = { stiffness: 150, damping: 19, mass: 1.2 };
