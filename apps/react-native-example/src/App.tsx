import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Dev, useHarness } from './dev';
import { Testbench } from './testbench';
import { color, font } from './theme';

export default function App() {
  // A host script (tools/motion-compare) opens a dev screen alone; else the testbench, with a Dev button.
  const harness = useHarness();
  const [dev, setDev] = useState(false);
  if (harness === null) return <View style={{ flex: 1, backgroundColor: color.body }} />;
  if (harness) return <Dev initial={harness} />;
  if (dev) return <Dev onExit={() => setDev(false)} />;
  return (
    <View style={{ flex: 1, backgroundColor: color.body }}>
      <Testbench />
      <Pressable onPress={() => setDev(true)} style={styles.dev} hitSlop={8} accessibilityRole="button" accessibilityLabel="Dev screens">
        <Text style={styles.devText}>Dev</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dev: { position: 'absolute', bottom: 40, right: 16, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: color.white(0.08) },
  devText: { fontFamily: font.primary, fontWeight: '500', fontSize: 13, color: color.white(0.7) },
});
