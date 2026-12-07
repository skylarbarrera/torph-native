// The dev harness: the screens tools/motion-compare drives, behind the testbench's "Dev" button.
// A host script takes the app over at launch (useHarness); otherwise they open from the menu.
//
//   lab           Lab: the visual lab's cases, frame by frame (visual.ts, oracle.ts, app.ts)
//   labApi        LabApi: the ref and plugin API over the bridge (api.ts)
//   parity        ParityLab: specimens at rest against the platform's own text (rest.ts)
//   benchCountup  BenchCountup: countup's frame cost (/ping answers "bench-countup")
//   run           RunChecks: the testbench's checks for a host (testbench-device.ts)
import { useEffect, useState, type ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { font } from '../theme';
import { BenchCountup } from './BenchCountup';
import { LAB_HOST, Lab } from './Lab';
import { LabApi } from './LabApi';
import { ParityLab } from './ParityLab';
import { RouterProvider, useRouter } from './router';
import { RunChecks } from './runner';
import { launchRoute, readRunConfig, setPendingRun, takePendingRun } from './run-config';

/** A screen opened from the menu gets a way back (iOS has no back button); one a host opened alone doesn't. */
const withBack = (Screen: ComponentType) => () => {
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

/** Cases the in-app run also plays live, for the dropped-frames check (a host picks its own). */
const LIVE = ['Word reorder + exit', 'Multiline reorder', 'Long paragraph', 'Tabular currency counter', 'Typing a currency field'];

function Run() {
  const { back } = useRouter();
  const [run] = useState(() => takePendingRun() ?? { shard: 0, shards: 1, perScreen: 8, live: LIVE });
  return <RunChecks config={run} onExit={back} />;
}

function Menu() {
  const { push, back } = useRouter();
  const items: [string, string][] = [
    ['lab', 'Lab'],
    ['labApi', 'Lab: API'],
    ['parity', 'Parity lab'],
    ['benchCountup', 'Bench: countup'],
    ['run', 'Run checks'],
  ];
  return (
    <ScrollView style={styles.menu} contentContainerStyle={styles.menuContent}>
      <Pressable onPress={back} hitSlop={8} accessibilityRole="button">
        <Text style={styles.link}>‹ Testbench</Text>
      </Pressable>
      <Text style={styles.title}>Dev</Text>
      {items.map(([route, label]) => (
        <Pressable key={route} onPress={() => push(route)} style={styles.item} accessibilityRole="button">
          <Text style={styles.itemText}>{label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const ROUTES: Record<string, ComponentType> = {
  menu: Menu,
  lab: withBack(Lab),
  labApi: withBack(LabApi),
  parity: ParityLab,
  benchCountup: withBack(BenchCountup),
  run: Run,
};

/**
 * Whether a host takes over the app, and which screen it wants: a testbench run (launch arguments
 * or localhost:8099), else a lab harness answering on localhost:8098 (its /ping names the screen),
 * else none. A `-torphRoute <name>` launch argument opens that screen and asks no host.
 * null while asking; false: no host.
 */
export function useHarness() {
  const [found, setFound] = useState<string | false | null>(() => launchRoute() ?? null);
  useEffect(() => {
    if (launchRoute()) return;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 400);
    const lab = fetch(`${LAB_HOST}/ping`, { signal: abort.signal })
      .then(async (r) => {
        const want = r.ok ? await r.text() : '';
        const named: Record<string, string> = { api: 'labApi', parity: 'parity', 'bench-countup': 'benchCountup' };
        return !r.ok ? false : named[want] ?? 'lab';
      })
      .catch(() => false as const)
      .finally(() => clearTimeout(timer));
    // A testbench run wins: its host answers first or not at all.
    readRunConfig().then(async (run) => {
      if (run) {
        abort.abort();
        setPendingRun(run);
        setFound('run');
      } else setFound(await lab);
    });
  }, []);
  return found;
}

export function Dev({ initial = 'menu', onExit }: { initial?: string; onExit?: () => void }) {
  return <RouterProvider routes={ROUTES} initial={initial} onExit={onExit} />;
}

const styles = StyleSheet.create({
  back: { position: 'absolute', top: 56, left: 16, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(17, 17, 20, 0.06)' },
  backText: { fontFamily: font.primary, fontWeight: '500', fontSize: 14, color: '#111114' },
  menu: { flex: 1, backgroundColor: '#000000' },
  menuContent: { paddingTop: 64, paddingHorizontal: 20, gap: 8 },
  link: { fontFamily: font.primary, fontSize: 14, color: 'rgba(255, 255, 255, 0.6)' },
  title: { fontFamily: font.primary, fontWeight: '600', fontSize: 28, color: '#ffffff', marginVertical: 12 },
  item: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, backgroundColor: 'rgba(255, 255, 255, 0.06)' },
  itemText: { fontFamily: font.primary, fontWeight: '500', fontSize: 16, color: '#ffffff' },
});
