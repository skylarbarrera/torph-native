// Countup's load on device (a host answering /ping with "bench-countup"): the same change as one classic
// morph, and as countup's steps (upstream's tween() values at its times, each its own change),
// timed by the host per phase. On Android countup's tween can't reach the view natively yet, so
// the steps are driven from here: each is the same native change the native tween makes.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TextMorph, classic } from 'react-native-torph-native';
import { pluginsOf } from './plugins';

type TextMorphPreset = string;
import { LAB_HOST } from './Lab';

// plugins/countup tween('$100', '$1,250') and back, as upstream computes them.
const STEPS: { up: { value: string; at: number }[]; down: { value: string; at: number }[] } = {"up":[{"value":"$238","at":0},{"value":"$364","at":41.666666666666664},{"value":"$480","at":83.33333333333333},{"value":"$584","at":125},{"value":"$679","at":166.66666666666666},{"value":"$765","at":208.33333333333334},{"value":"$841","at":250},{"value":"$909","at":291.6666666666667},{"value":"$969","at":333.3333333333333},{"value":"$1,022","at":375},{"value":"$1,067","at":416.6666666666667},{"value":"$1,106","at":458.3333333333333},{"value":"$1,139","at":500},{"value":"$1,167","at":541.6666666666666},{"value":"$1,189","at":583.3333333333334},{"value":"$1,207","at":625},{"value":"$1,221","at":666.6666666666666},{"value":"$1,232","at":708.3333333333334},{"value":"$1,240","at":750},{"value":"$1,245","at":791.6666666666666},{"value":"$1,248","at":833.3333333333334},{"value":"$1,249","at":875},{"value":"$1,250","at":916.6666666666666}],"down":[{"value":"$1112","at":0},{"value":"$986","at":41.666666666666664},{"value":"$870","at":83.33333333333333},{"value":"$766","at":125},{"value":"$671","at":166.66666666666666},{"value":"$585","at":208.33333333333334},{"value":"$509","at":250},{"value":"$441","at":291.6666666666667},{"value":"$381","at":333.3333333333333},{"value":"$328","at":375},{"value":"$283","at":416.6666666666667},{"value":"$244","at":458.3333333333333},{"value":"$211","at":500},{"value":"$183","at":541.6666666666666},{"value":"$161","at":583.3333333333334},{"value":"$143","at":625},{"value":"$129","at":666.6666666666666},{"value":"$118","at":708.3333333333334},{"value":"$110","at":750},{"value":"$105","at":791.6666666666666},{"value":"$102","at":833.3333333333334},{"value":"$101","at":875},{"value":"$100","at":916.6666666666666}]};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const PLUGINS = [classic()];
// First-change setup, per look: each a fresh view, its first value, then the change timed.
const SETUP: { preset: TextMorphPreset; a: string; b: string }[] = [
  ...(['classic', 'blur', 'slot', 'wave', 'mask', 'trend', 'odometer', 'inflate', 'caseless', 'tokens', 'ripple'] as const).map(
    (preset) => ({ preset, a: 'Processing payment 1,204.42', b: 'Processed payment 1,299.07' }),
  ),
  { preset: 'rows', a: 'alpha\nbeta\ngamma', b: 'gamma\nalpha\nbeta' },
  { preset: 'countup', a: '$100', b: '$1,250' },
  { preset: 'stamp', a: 'Processing payment 1,204.42', b: 'Processed payment 1,299.07' },
  { preset: 'typewriter', a: 'Processing payment 1,204.42', b: 'Processed payment 1,299.07' },
  // Step 6, the 3D looks (mask's options as the engine member).
  ...(['roll', 'reveal', 'mask?tilt=30', 'mask?from=right&tilt=20', 'lookalike', 'scramble', 'flap', 'smoke', 'squash', 'neon'] as TextMorphPreset[]).map(
    (preset) => ({ preset, a: 'Processing payment 1,204.42', b: 'Processed payment 1,299.07' }),
  ),
];
// Steady state: the same change back and forth, per look, UI-thread ms per frame.
const STEADY: TextMorphPreset[] = ['classic', 'stamp', 'typewriter', 'roll', 'reveal', 'mask?tilt=30' as TextMorphPreset, 'lookalike', 'scramble', 'flap', 'smoke', 'squash', 'neon'];

export function BenchCountup() {
  const [value, setValue] = useState('$100');
  const [status, setStatus] = useState('bench…');
  const [setup, setSetup] = useState<{ n: number; preset: TextMorphPreset; value: string } | null>(null);
  const [steady, setSteady] = useState<{ look: TextMorphPreset; value: string } | null>(null);
  useEffect(() => {
    const phase = (name: string, edge: 'start' | 'end') => fetch(`${LAB_HOST}/phase?name=${encodeURIComponent(name)}&edge=${edge}`);
    (async () => {
      await wait(2500);
      // Steady state per look: 2 warm-up and 10 measured changes each.
      for (const look of STEADY) {
        await phase(`steady:${look}`, 'start');
        for (let rep = 0; rep < 10; rep++) {
          setSteady({ look, value: rep % 2 ? 'Processing payment 1,204.42' : 'Processed payment 1,299.07' });
          await wait(1800);
        }
        await phase(`steady:${look}`, 'end');
      }
      setSteady(null);
      for (const name of ['classic', 'steps'] as const) {
        // 2 warm-up changes, then 10 measured (5 there and back).
        for (let rep = 0; rep < 12; rep++) {
          if (rep === 2) await phase(name, 'start');
          const up = rep % 2 === 0;
          if (name === 'classic') setValue(up ? '$1,250' : '$100');
          else for (const s of up ? STEPS.up : STEPS.down) setTimeout(() => setValue(s.value), s.at);
          await wait(1800);
        }
        await phase(name, 'end');
        setStatus(`${name} done`);
      }
      // First-change setup: 2 warm-up and 20 measured fresh views per look, each look traced alone.
      let n = 0;
      for (const c of SETUP) {
        await phase(`setup:${c.preset}`, 'start');
        for (let rep = 0; rep < 22; rep++) {
          setSetup({ n: ++n, preset: c.preset, value: c.a });
          await wait(300);
          setSetup({ n, preset: c.preset, value: c.b });
          await wait(c.preset === 'countup' ? 1500 : 550);
        }
        await phase(`setup:${c.preset}`, 'end');
      }
      setSetup(null);
      await fetch(`${LAB_HOST}/done`);
      setStatus('done');
    })();
  }, []);
  return (
    <View style={styles.stage}>
      <View style={styles.slot}>
        <TextMorph plugins={PLUGINS} style={{ fontFamily: 'Inter', fontSize: 34, color: '#000000' }}>
          {value}
        </TextMorph>
      </View>
      {steady && (
        <View style={styles.setup}>
          <TextMorph key={steady.look} plugins={pluginsOf(steady.look)} style={{ fontFamily: 'Inter', fontSize: 20, color: '#000000' }}>
            {steady.value}
          </TextMorph>
        </View>
      )}
      {setup && (
        <View style={styles.setup}>
          <TextMorph key={setup.n} plugins={pluginsOf(setup.preset)} style={{ fontFamily: 'Inter', fontSize: 20, color: '#000000' }}>
            {setup.value}
          </TextMorph>
        </View>
      )}
      <Text style={styles.status}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#ffffff' },
  slot: { position: 'absolute', left: 40, top: 160, flexDirection: 'row' },
  setup: { position: 'absolute', left: 40, top: 300, flexDirection: 'row' },
  status: { position: 'absolute', bottom: 40, left: 20, fontSize: 11, color: '#999999' },
});
