// What the dev runner draws with: the light palette and the morph style its device results were
// measured with (Inter 28 on white), kept apart from the testbench's dark styles on purpose.
import { StyleSheet, type TextStyle } from 'react-native';
import { font } from '../theme';

export const ink = '#111114';
export const muted = '#8A8A93';
export const hairline = '#ECECF0';
export const passColor = '#1F9D55';
export const failColor = '#D93025';

export { EASINGS, SPEEDS } from '../testbench/config';

export const morphText: TextStyle = { fontFamily: font.primary, fontWeight: '500', fontSize: 28, lineHeight: 36, color: ink };

export const s = StyleSheet.create({
  title: { fontFamily: font.primary, fontWeight: '600', fontSize: 18, color: ink },
  description: { fontFamily: font.primary, fontWeight: '400', fontSize: 14, lineHeight: 20, color: muted },
  primary: { paddingVertical: 7, paddingHorizontal: 16, borderRadius: 999, backgroundColor: ink },
  primaryText: { fontFamily: font.primary, fontWeight: '600', fontSize: 13, color: '#FFFFFF' },
});
