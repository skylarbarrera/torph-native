// The harness hosts name looks as the engine's preset strings ("blur", "mask?cascade=line",
// "counter|figure"); TextMorph takes plugins. This turns one into the other: the library's
// presetOf gives the same string back.
import type { TorphPlugin } from 'react-native-torph-native';

export function pluginsOf(preset: string | undefined): TorphPlugin[] {
  if (!preset) return [];
  return preset.split('|').map((part) => {
    const [name, query = ''] = part.split('?') as [string, string?];
    const options: Record<string, string | string[]> = {};
    for (const pair of query.split('&').filter(Boolean)) {
      const [k, v = ''] = pair.split('=') as [string, string?];
      options[decodeURIComponent(k)] = v.includes(',') ? v.split(',').map(decodeURIComponent) : decodeURIComponent(v);
    }
    return { name, options } as TorphPlugin;
  });
}
