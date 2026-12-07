// Number separators, read from a formatted number (Hermes has no formatToParts).

/** The locale's decimal and group separators. */
export const symbolsOf = (locale: string) => {
  try {
    const digits = new Set(Array.from({ length: 10 }, (_, i) => i.toLocaleString(locale)));
    const s = Array.from((1234567.5).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: true }));
    const decimal = s[s.length - 2] ?? '.';
    let group = '';
    for (let i = 0; i < s.length - 2; i++) if (!digits.has(s[i]!)) group += s[i];
    return { decimal: digits.has(decimal) ? '.' : decimal, group: Array.from(new Set(Array.from(group))).join('') || ',' };
  } catch {
    return { decimal: '.', group: ',' };
  }
};

/** The decimal separator `locale` writes, as torph's `decimalSeparator`. */
export function decimalSeparator(locale: Intl.LocalesArgument): string {
  const tag = locale === undefined ? 'en' : typeof locale === 'string' ? locale : Array.isArray(locale) ? String(locale[0] ?? 'en') : locale.toString();
  return symbolsOf(tag).decimal;
}
