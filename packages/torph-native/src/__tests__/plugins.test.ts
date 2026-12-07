import { expect, it } from '@jest/globals';
import { fill, mask, neon, presetOf, trend, words } from '../plugins';

// The engine's parser (cpp/engine Session.cpp parseMember): split on the raw "|", "?", "&", "=",
// then a list on the raw ",", each piece decoded.
const parse = (preset: string) =>
  preset.split('|').map((member) => {
    const [name, query = ''] = member.split('?') as [string, string?];
    const options = Object.fromEntries(
      query
        .split('&')
        .filter(Boolean)
        .map((pair) => pair.split('=') as [string, string])
        .map(([k, v]) => [decodeURIComponent(k), v.split(',').map(decodeURIComponent)]),
    );
    return { name, options };
  });

it('encodes option values so the separators survive', () => {
  const nasty = 'a&b|c=d?e%f,g #h é';
  const preset = presetOf([mask({ cascade: nasty as 'line' }), fill({ colors: ['#7B61FF', 'x,y'] }), words()]);
  // A scalar's "," is encoded, so it reads as one item; a list's items stay apart.
  expect(parse(preset)).toEqual([
    { name: 'mask', options: { cascade: [nasty] } },
    { name: 'fill', options: { colors: ['#7B61FF', 'x,y'] } },
    { name: 'words', options: {} },
  ]);
});

it('keeps plain values readable', () => {
  expect(presetOf([trend({ up: '#4ade80' })])).toBe('trend?up=%234ade80');
  expect(presetOf(undefined)).toBe('classic');
});

it('writes neon as the engine reads it (C8)', () => {
  expect(presetOf([neon()])).toBe('neon');
  expect(presetOf([neon({ color: '#00E5FF' })])).toBe('neon?color=%2300E5FF');
});
