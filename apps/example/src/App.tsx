// The gallery first; then torph.dev, mirrored natively (one screen per site page, demos in
// demos/registry.ts), and the labs.
import { useEffect, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { RouterProvider, useRouter, type RouteName } from './router';
import { Examples } from './screens/Examples';
import { Home } from './screens/Home';
import { LAB_HOST, Lab } from './screens/Lab';
import { LabApi } from './screens/LabApi';
import { BenchCountup } from './screens/BenchCountup';
import { ParityLab } from './screens/ParityLab';
import { Balance, BalanceTour } from './screens/Balance';
import { Pending } from './screens/Pending';
import { Gallery } from './screens/Gallery';
import { Testbench } from './screens/Testbench';
import { local } from './local';
import { launchRoute, readRunConfig, setPendingRun } from './run-config';
import { color } from './theme';

/** A bare lab opened from the gallery gets a way back (iOS has no back button); a harness opens it alone, without one. */
const withBack = (Screen: React.ComponentType) => () => {
  const { depth, back } = useRouter();
  if (depth <= 1) return <Screen />;
  return (
    <View style={{ flex: 1 }}>
      <Screen />
      <Pressable onPress={back} style={styles.back} hitSlop={8} accessibilityRole="button">
        <Text style={styles.backText}>‹ Back</Text>
      </Pressable>
    </View>
  );
};

const ROUTES: Record<string, React.ComponentType> = {
  ...local.routes,
  gallery: Gallery,
  home: Home,
  examples: Examples,
  plugins: () => <Pending page="plugins" />,
  docs: () => <Pending page="docs" />,
  showcase: () => <Pending page="showcase" />,
  testbench: Testbench,
  parity: ParityLab,
  lab: withBack(Lab),
  labApi: withBack(LabApi),
  benchCountup: withBack(BenchCountup),
  balance: withBack(() => <Balance />),
  balanceTour: withBack(BalanceTour),
} satisfies Record<RouteName, React.ComponentType> & Record<string, React.ComponentType>;

/**
 * A host takes over the app: a testbench run (tools/motion-compare/testbench-device.ts, launch
 * arguments or localhost:8099), else a visual-lab harness (tools/motion-compare/visual.ts). A
 * `-torphRoute <name>` launch argument opens that screen and asks no host.
 */
function useHarness() {
  // null while asking; false: no harness; else the screen it wants: 'api' and 'parity' by name, else 'lab'.
  const [found, setFound] = useState<string | false | null>(() => launchRoute() ?? null);
  useEffect(() => {
    if (launchRoute()) return;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 400);
    const lab = fetch(`${LAB_HOST}/ping`, { signal: abort.signal })
      .then(async (r) => {
        const want = r.ok ? await r.text() : '';
        const named: Record<string, string> = { api: 'labApi', parity: 'parity', balance: 'balance', tour: 'balanceTour', 'bench-countup': 'benchCountup', ...local.harness };
        return !r.ok ? false : named[want] ?? 'lab';
      })
      .catch(() => false as const)
      .finally(() => clearTimeout(timer));
    // A testbench run wins: its host answers first or not at all.
    readRunConfig().then(async (run) => {
      if (run) {
        abort.abort();
        setPendingRun(run);
        setFound('testbench');
      } else setFound(await lab);
    });
  }, []);
  return found;
}

export default function App() {
  const harness = useHarness();
  if (harness === null) return <View style={{ flex: 1, backgroundColor: color.body }} />;
  return (
    <View style={{ flex: 1, backgroundColor: color.body }}>
      <StatusBar barStyle="light-content" />
      <RouterProvider routes={ROUTES} initial={harness || 'gallery'} />
    </View>
  );
}

const styles = StyleSheet.create({
  back: { position: 'absolute', top: 56, left: 16, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(17, 17, 20, 0.06)' },
  backText: { fontFamily: 'Inter', fontWeight: '500', fontSize: 14, color: '#111114' },
});
