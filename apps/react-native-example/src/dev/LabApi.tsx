// API checks on device: drives a real TextMorph through torph's options and reports what
// happened to the harness (tools/motion-compare/api.ts). Each check states upstream's rule.
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { runOnUI, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import {
  TextMorph,
  blur,
  classic,
  caseless,
  countup,
  inflate,
  mask,
  odometer,
  reveal,
  roll,
  lookalike,
  scramble,
  flap,
  ripple,
  rows,
  stamp,
  smoke,
  squash,
  tokens,
  typewriter,
  neon,
  trend,
  wave,
  type TextMorphHandle,
  type TextMorphProps,
} from 'react-native-torph-native';
import { counter, figure, fill } from 'react-native-torph-native/additions';

// The shared value's view turns its figures as an odometer: the earned-ticker pairing.
const ODOMETER = [odometer()];
import { LAB_HOST } from './Lab';

type Result = { name: string; pass: boolean; detail: string };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function LabApi() {
  const [props, setProps] = useState<TextMorphProps>({ children: 'Copy' });
  // Extra views, mounted then dropped: their container entries must go with them.
  const [crowd, setCrowd] = useState<string[]>([]);
  // A shared value, set on the UI thread: the view morphs and its layout moves with no React render.
  const shared = useSharedValue<string | number>('Copy');
  const [showShared, setShowShared] = useState(false);
  const sharedWidth = useRef(0);
  // Every width Yoga gave the views, in order: an eased size passes through the widths between.
  const sharedWidths = useRef<number[]>([]);
  const slotWidths = useRef<number[]>([]);
  const morph = useRef<TextMorphHandle>(null);
  // Its own view for the script-clock check, so the shared one never enters script mode.
  const rowsMorph = useRef<TextMorphHandle>(null);
  const [rowsProps, setRowsProps] = useState<TextMorphProps | null>(null);
  const renders = useRef(0);
  // Scrubbing: a new value every UI frame, and the frame gaps seen meanwhile (on the UI thread).
  const scrub = useSharedValue({ on: false, drive: false, frames: 0, slow: 0, worst: 0 });
  useFrameCallback((frame) => {
    'worklet';
    const s = scrub.value;
    if (!s.on) return;
    const gap = frame.timeSincePreviousFrame ?? 0;
    if (s.frames > 0) {
      s.worst = Math.max(s.worst, gap);
      if (gap > 25) s.slow++;
    }
    s.frames++;
    if (s.drive) shared.value = Math.round(frame.timestamp * 7.3) / 100;
    scrub.value = { ...s };
  });
  const [status, setStatus] = useState('api checks…');
  const events = useRef<{ e: string; t: number }[]>([]);
  const log = (e: string) => events.current.push({ e, t: Date.now() });
  const on = { onAnimationStart: () => log('start'), onAnimationComplete: () => log('complete'), onAnimationCancel: () => log('cancel') };

  useEffect(() => {
    const results: Result[] = [];
    const check = (name: string, pass: boolean, detail: string) => results.push({ name, pass, detail });
    const show = async (p: TextMorphProps, settle = 900) => {
      setProps({ ...on, ...p });
      await wait(settle);
    };
    const seen = () => events.current.map((x) => x.e).join(',');
    (async () => {
      await show({ children: 'Copy' }, 600);

      events.current = [];
      await show({ children: 'Copied' });
      check('start then complete', seen() === 'start,complete', seen());

      events.current = [];
      setProps({ ...on, children: 'Copy' });
      await wait(60);
      await show({ children: 'Copied again' });
      check('cancel on interrupt', seen() === 'start,cancel,start,complete', seen());

      events.current = [];
      await show({ children: 'Disabled', disabled: true });
      check('disabled: no callbacks', seen() === '', seen());
      events.current = [];
      await show({ children: 'After disabled' });
      check('the change after disabled appears without a morph', seen() === '', seen());
      events.current = [];
      await show({ children: 'Morphs again' });
      check('then morphs again', seen() === 'start,complete', seen());

      events.current = [];
      await show({ children: 'Spring', ease: { stiffness: 80, damping: 20 } }, 2500);
      const s = events.current.find((x) => x.e === 'start')?.t;
      const c = events.current.find((x) => x.e === 'complete')?.t;
      const took = s && c ? c - s : NaN;
      // A soft spring settles well past the default 400ms.
      check('a spring sets the duration', took > 700, `${took}ms`);

      events.current = [];
      await show({ children: 'Wave', plugins: [wave({ height: '0.8em', stagger: 0.2 })] }, 1800);
      check('plugins with options', seen() === 'start,complete', seen());
      events.current = [];
      await show({ children: 'Blur', plugins: [blur({ amount: '0.2em' })] }, 1500);
      check('blur with options', seen() === 'start,complete', seen());
      // inflate (keyframe effects): it morphs there and back, then rests as the whole text, the
      // same frame classic rests on (rest.ts holds that to 0 px against <Text>).
      await show({ children: 'Pop', plugins: [classic()] }, 900);
      const restFrame = await morph.current!.testing.snapshot(8);
      events.current = [];
      await show({ children: 'Popped', plugins: [inflate({ overshoot: 0.3, stagger: 0.08 })] }, 1500);
      await show({ children: 'Pop', plugins: [inflate()] }, 1500);
      const inflatedFrame = await morph.current!.testing.snapshot(8);
      check(
        'inflate: morphs, settles to plain text',
        seen() === 'start,complete,start,complete' && inflatedFrame === restFrame,
        `${seen()} ${inflatedFrame === restFrame ? 'rest frame = classic' : 'rest frame differs'}`,
      );
      // caseless, tokens, ripple: each morphs there and back and rests on classic's frame.
      for (const [name, plugins, a, b] of [
        ['caseless', [caseless()], 'Save draft', 'SAVE DRAFT'],
        ['tokens', [tokens()], 'getUserName', 'getUserEmail'],
        ['ripple', [ripple({ spread: 0.08 })], 'hello world', 'hello there'],
        ['rows', [rows()], 'alpha\nbeta\ngamma', 'gamma\nalpha\nbeta'],
        ['stamp', [stamp({ lift: 1.5 })], 'Draft', 'Approved'],
        ['typewriter', [typewriter({ keystroke: 30 })], 'Saving', 'Saved'],
        // Step 6, C5/C10: the 3D looks and mask's sideways and function sides.
        ['mask tilt', [mask({ tilt: 30 })], 'Direct', 'Friendly'],
        ['mask from right, tilted', [mask({ from: 'right', tilt: 20 })], 'Direct', 'Friendly'],
        ['mask from a function', [mask({ from: ({ from, to }) => (to.length > from.length ? 'right' : 'left') })], 'Direct', 'Friendly'],
        ['roll', [roll()], 'Monday', 'Tuesday'],
        ['roll down', [roll({ direction: 'down' })], 'Monday', 'Tuesday'],
        ['reveal', [reveal()], '1234', '5678'],
        // Step 7, C6 glyph programs.
        ['lookalike', [lookalike({ rate: 40 })], 'Hello', 'Help!'],
        ['scramble', [scramble({ glyphs: '#*', rate: 30 })], 'hello', 'world'],
        ['flap', [flap({ flips: 4 })], 'NYC', 'LAX'],
        // Step 8, C5 2D: skew, uneven scale about the baseline, per-letter tables.
        ['smoke', [smoke({ rise: 1.2 })], 'fire', 'smoke'],
        ['squash', [squash({ stretch: 0.4, hop: '0.5em' })], 'red blue', 'blue red'],
        // Step 8, C8 glyph copies.
        ['neon', [neon({ color: '#00E5FF' })], 'OPEN', 'CLOSED'],
      ] as const) {
        await show({ children: a, plugins: [classic()] }, 900);
        const rest = await morph.current!.testing.snapshot(8);
        events.current = [];
        await show({ children: b, plugins: [...plugins] }, 1200);
        await show({ children: a, plugins: [...plugins] }, 1200);
        const frame = await morph.current!.testing.snapshot(8);
        check(
          `${name}: morphs, settles to plain text`,
          seen() === 'start,complete,start,complete' && frame === rest,
          `${seen()} ${frame === rest ? 'rest frame = classic' : 'rest frame differs'}`,
        );
      }
      // countup: one start and one complete for the whole count, however many steps, and it rests
      // on classic's frame for the destination.
      {
        await show({ children: '$1,250', plugins: [classic()] }, 900);
        const rest = await morph.current!.testing.snapshot(8);
        await show({ children: '$100', plugins: [classic()] }, 900);
        events.current = [];
        const began = Date.now();
        await show({ children: '$1,250', plugins: [countup()] }, 2200);
        const c = events.current.find((x) => x.e === 'complete')?.t;
        const frame = await morph.current!.testing.snapshot(8);
        check(
          'countup: counts, one start and complete, rests on the value',
          seen() === 'start,complete' && frame === rest && c !== undefined && c - began > 1000,
          `${seen()} in ${c ? c - began : NaN}ms ${frame === rest ? 'rest frame = classic' : 'rest frame differs'}`,
        );
      }
      // rows' key: a row renamed under the same key keeps its box (it stays, sliding), where
      // without one it is a new row (it arrives). Held 120ms into the change (script clock), box by box.
      const rowPhase = async (plugins: TextMorphProps['plugins']) => {
        setRowsProps({ children: 'apple: 1\nbanana: 2', plugins });
        await wait(900);
        rowsMorph.current!.testing.seekScript(0);
        setRowsProps({ children: 'banana: 3\napple: 1', plugins });
        await wait(300);
        rowsMorph.current!.testing.seekScript(120);
        await wait(200);
        const shot = JSON.parse(await rowsMorph.current!.testing.capture(0)) as { boxes: { text: string; phase: number }[] };
        setRowsProps(null);
        await wait(300);
        return shot.boxes.find((b) => b.text === 'banana: 3')?.phase;
      };
      // mask's `from` function: its side reaches the native view with the change. Held 100ms in on
      // the script clock, the frame from the left differs from the frame from the right, and the
      // left again is the same frame (the script clock is deterministic).
      const sideShot = async (side: 'left' | 'right') => {
        const plugins = [mask({ from: () => side, clear: 0 })];
        setRowsProps({ children: 'Direct', plugins });
        await wait(900);
        rowsMorph.current!.testing.seekScript(0);
        setRowsProps({ children: 'Friendly', plugins });
        await wait(300);
        rowsMorph.current!.testing.seekScript(100);
        await wait(200);
        const shot = JSON.parse(await rowsMorph.current!.testing.capture(0)) as { png: string };
        setRowsProps(null);
        await wait(300);
        return shot.png;
      };
      const left = await sideShot('left');
      const right = await sideShot('right');
      const again = await sideShot('left');
      check("mask: a function's side reaches the view", left !== right && left === again, `left ${left === right ? '=' : '≠'} right, left ${left === again ? '=' : '≠'} left again`);
      const keyed = await rowPhase([rows({ key: (line) => line.split(':')[0]! })]);
      const unkeyed = await rowPhase([rows()]);
      check("rows: a custom key keeps a renamed row's box", keyed === 1 && unkeyed === 0, `keyed phase ${keyed}, unkeyed ${unkeyed}`);

      const de = (1234.5).toLocaleString('de', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      check('numbers format with locale and decimals', de === '1.234,50', de);
      await show({ children: 1234.5, locale: 'de', decimals: 2 });
      events.current = [];
      await show({ children: 1299.75, locale: 'de', decimals: 2 });
      check('a number morphs in its locale', seen() === 'start,complete', seen());

      events.current = [];
      await show({ children: '$4,020', cursorIndex: 2 });
      await show({ children: '$420', cursorIndex: 2 });
      check('cursorIndex', seen() === 'start,complete,start,complete', seen());

      events.current = [];
      await show({ children: 'Debug', debug: true });
      check('debug outlines', seen() === 'start,complete', seen());

      events.current = [];
      setShowShared(true);
      await wait(600);
      const before = sharedWidth.current;
      const rendersBefore = renders.current;
      runOnUI(() => {
        'worklet';
        shared.value = 'Copied to clipboard';
      })();
      await wait(900);
      check('shared value: morphs from the UI thread', seen() === 'start,complete', seen());
      check('shared value: layout follows', sharedWidth.current > before + 40, `${before} -> ${sharedWidth.current}`);
      check('shared value: no React render', renders.current === rendersBefore, `${renders.current - rendersBefore} renders`);
      events.current = [];
      runOnUI(() => {
        'worklet';
        shared.value = 1234.5;
      })();
      await wait(900);
      check('shared value: numbers', seen() === 'start,complete', seen());

      // The same 2s twice: idle, then a new number every frame. Emulators drop frames on their
      // own, so the scrub is measured against the idle run.
      const measure = async (drive: boolean) => {
        runOnUI((d: boolean) => {
          'worklet';
          scrub.value = { on: true, drive: d, frames: 0, slow: 0, worst: 0 };
        })(drive);
        await wait(2000);
        runOnUI(() => {
          'worklet';
          scrub.value = { ...scrub.value, on: false };
        })();
        await wait(100);
        return scrub.value;
      };
      const idle = await measure(false);
      const scrubbed = await measure(true);
      await wait(600);
      check(
        'shared value: scrubbing keeps frame rate',
        scrubbed.frames >= idle.frames * 0.9 && scrubbed.slow <= idle.slow + 3,
        `idle ${idle.frames}f ${idle.slow} slow (worst ${idle.worst.toFixed(0)}ms); scrub ${scrubbed.frames}f ${scrubbed.slow} slow (worst ${scrubbed.worst.toFixed(0)}ms)`,
      );
      setShowShared(false);

      // ── Plugins on every surface: markers, fill, and their keys ──
      const cents = { 'figure.point': { fontSize: 16 }, 'figure.fraction': { fontSize: 16 } };
      const marked = { children: '$1,204.42', plugins: [counter(), figure()] };
      const last = () => slotWidths.current[slotWidths.current.length - 1] ?? 0;
      await show({ ...marked, markStyles: cents });
      let w = last();
      let snap = await morph.current!.testing.snapshot(8);
      events.current = [];
      await show({ ...marked, markStyles: { ...cents, 'figure.fraction': { fontSize: 16, color: '#E0245E' } } }, 500);
      let snap2 = await morph.current!.testing.snapshot(8);
      check('marks: a colour repaints with no morph', seen() === '' && last() === w && snap !== snap2, `${seen()} ${w}->${last()} ${snap === snap2 ? 'same' : 'repainted'}`);
      const filled = { ...marked, plugins: [counter(), figure(), fill({ colors: ['#7B61FF', '#3AD1FF'] })] };
      await show({ ...filled, markStyles: cents });
      snap = await morph.current!.testing.snapshot(8);
      events.current = [];
      await show({ ...filled, markStyles: { ...cents, 'figure.fraction': { fontSize: 16, color: '#E0245E' } } }, 500);
      snap2 = await morph.current!.testing.snapshot(8);
      check('fill: a colour under it changes nothing', seen() === '' && snap === snap2, `${seen()} ${snap === snap2 ? 'same' : 'changed'}`);
      await show({ ...marked, markStyles: cents });
      w = last();
      slotWidths.current = [];
      await show({ ...marked, markStyles: { 'figure.point': { fontSize: 12 }, 'figure.fraction': { fontSize: 12 } } }, 900);
      const end = last();
      const between = slotWidths.current.some((x) => x < w - 0.5 && x > end + 0.5);
      check('marks: a size change eases', end < w && between, `${w} -> ${end} via ${slotWidths.current.map((x) => x.toFixed(1)).join(',')}`);
      await show({ children: '$1,204.42', plugins: [counter()], markStyles: cents });
      const plain = last();
      await show({ ...marked, markStyles: cents });
      const withFigure = last();
      await show({ ...marked, markStyles: cents, locale: 'de' });
      const german = last();
      check('marks: the marker and locale reshape', plain !== withFigure && german !== withFigure, `${plain} / ${withFigure} / de ${german}`);
      // A frozen frame: trend's flash shows alone; under a fill, in either order, the frame is the fill's.
      const frozen = async (plugins: TextMorphProps['plugins']) => {
        await show({ children: '$1,204.42', plugins }, 500);
        morph.current!.testing.seek(120);
        await show({ children: '$21,207.95', plugins }, 500);
        const png = await morph.current!.testing.snapshot(8);
        morph.current!.testing.seek(NaN);
        await wait(300);
        return png;
      };
      const two = fill({ colors: ['#7B61FF', '#3AD1FF'] });
      const one = fill({ colors: ['#7B61FF'] });
      const plainFrame = await frozen([counter()]);
      const flash = await frozen([counter(), trend()]);
      const filledFrame = await frozen([counter(), two]);
      const solidFrame = await frozen([counter(), one]);
      check('fill + trend: the flash shows alone', flash !== plainFrame, flash === plainFrame ? 'no flash' : 'flash');
      check(
        'fill + trend: under a fill, either order, the frame is the fill\'s',
        (await frozen([counter(), trend(), two])) === filledFrame &&
          (await frozen([counter(), two, trend()])) === filledFrame &&
          (await frozen([counter(), trend(), one])) === solidFrame,
        'compared 3 frames',
      );
      setProps({ children: 'Copy' });

      // A shared value that widens the text: Yoga's width eases through the widths between.
      setShowShared(true);
      await wait(500);
      runOnUI(() => {
        'worklet';
        shared.value = '$9.50';
      })();
      await wait(900);
      const narrow = sharedWidth.current;
      sharedWidths.current = [];
      runOnUI(() => {
        'worklet';
        shared.value = '$1,204.42';
      })();
      await wait(900);
      const wide = sharedWidth.current;
      check(
        'shared value: a wider value eases the width',
        wide > narrow && sharedWidths.current.some((x) => x > narrow + 0.5 && x < wide - 0.5),
        `${narrow} -> ${wide} via ${sharedWidths.current.length} widths`,
      );
      setShowShared(false);

      setCrowd(Array.from({ length: 8 }, (_, i) => `Row ${i}`));
      await wait(400);
      setCrowd(Array.from({ length: 8 }, (_, i) => `Row ${i} changed`));
      await wait(900);
      setCrowd([]);
      await wait(400);

      await fetch(`${LAB_HOST}/result`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform: Platform.OS, results }),
      });
      setStatus(`done: ${results.filter((r) => r.pass).length}/${results.length}`);
    })().catch((e) => setStatus(`error: ${String(e)}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  renders.current++;
  return (
    <View style={styles.stage}>
      {showShared && (
        <View
          style={styles.shared}
          onLayout={(e) => {
            sharedWidth.current = e.nativeEvent.layout.width;
            sharedWidths.current.push(e.nativeEvent.layout.width);
          }}
        >
          <TextMorph value={shared} {...on} plugins={ODOMETER} style={{ fontFamily: 'Inter', fontSize: 24, color: '#000000' }} />
        </View>
      )}
      {rowsProps && (
        <View style={styles.rows}>
          <TextMorph ref={rowsMorph} {...rowsProps} style={{ fontFamily: 'Inter', fontSize: 18, color: '#000000' }} />
        </View>
      )}
      <View style={styles.slot} onLayout={(e) => slotWidths.current.push(e.nativeEvent.layout.width)}>
        <TextMorph ref={morph} {...props} style={{ fontFamily: 'Inter', fontSize: 24, color: '#000000' }} />
      </View>
      {crowd.map((t, i) => (
        <TextMorph key={i} style={{ fontSize: 14, color: '#000000' }}>
          {t}
        </TextMorph>
      ))}
      <Text style={styles.status}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#ffffff' },
  slot: { position: 'absolute', left: 40, top: 160, flexDirection: 'row' },
  rows: { position: 'absolute', left: 40, top: 360, flexDirection: 'row' },
  shared: { position: 'absolute', left: 40, top: 260, flexDirection: 'row' },
  status: { position: 'absolute', bottom: 40, left: 20, fontSize: 11, color: '#999999' },
});
