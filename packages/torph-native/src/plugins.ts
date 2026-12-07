// torph's plugins with upstream's factory and option names (torph/plugins/*), composed in a list as
// upstream does. Each is a description the native engine runs, not torph's hooks object.
// Native additions (exported from `react-native-torph-native/additions`, not the main entry):
// `figure()`, `fill()` and `counter()`, at the end of this file.

export type TorphPlugin =
  | { name: 'classic' }
  | { name: 'blur'; options: BlurOptions }
  | { name: 'slot'; options: SlotOptions }
  | { name: 'wave'; options: WaveOptions }
  | { name: 'mask'; options: MaskOptions }
  | { name: 'roll'; options: RollOptions }
  | { name: 'reveal'; options: RevealOptions }
  | { name: 'lookalike'; options: LookalikeOptions }
  | { name: 'scramble'; options: ScrambleOptions }
  | { name: 'flap'; options: FlapOptions }
  | { name: 'trend'; options: TrendOptions }
  | { name: 'odometer'; options: OdometerOptions }
  | { name: 'counter'; options: CounterOptions }
  | { name: 'inflate'; options: InflateOptions }
  | { name: 'caseless'; options?: undefined }
  | { name: 'ripple'; options: RippleOptions }
  | { name: 'tokens'; options?: undefined }
  | { name: 'rows'; options?: undefined; key?: (line: string) => string }
  | { name: 'countup'; options: CountupOptions }
  | { name: 'stamp'; options: StampOptions }
  | { name: 'typewriter'; options: TypewriterOptions }
  | { name: 'smoke'; options: SmokeOptions }
  | { name: 'squash'; options: SquashOptions }
  | { name: 'neon'; options: NeonOptions }
  | { name: 'words'; options?: undefined }
  | { name: 'figure'; options?: undefined }
  | { name: 'fill'; options: FillOptions };

export type BlurOptions = {
  /** Blur on arrival and exit, as a CSS length in em (e.g. "0.1em"). */
  amount?: string;
  /** How far a letter rises, as a CSS length in em. */
  rise?: string;
  /** Delay between letters, as a share of the duration. */
  stagger?: number;
};

export type SlotOptions = {
  /** Which way text rolls. */
  direction?: 'up' | 'down';
};

export type WaveOptions = {
  /** How far letters drop in and fall away, as a CSS length in em (e.g. "0.6em"). */
  height?: string;
  /** Delay between letters, as a share of the duration. */
  stagger?: number;
};

export type MaskSide = 'below' | 'above' | 'left' | 'right';

export type MaskOptions = {
  /** Delay between words, as a share of the duration. */
  stagger?: number;
  /** Stagger by word, or by line (the line breaks in the text). */
  cascade?: 'word' | 'line';
  /** A mask per letter, not per word. */
  letters?: boolean;
  /** Where new text comes from; "auto" follows the figure's direction. A function must be a worklet with a shared `value`. */
  from?: MaskSide | 'auto' | ((change: { from: string; to: string }) => MaskSide);
  /** How far text tips back as it goes behind its line, in degrees; 0 slides flat. */
  tilt?: number;
  /** New text overshoots, then settles. */
  bounce?: boolean;
  /** Share of the duration old text leaves first; 0 moves both together. */
  clear?: number;
};

export type TrendOptions = {
  /** The flash as the figure rises (a "#rrggbb" colour). */
  up?: string;
  /** The flash as it falls. */
  down?: string;
};

/** Which way every wheel of a figure turns: with its value, or always one way. */
export type Trend = 'auto' | 'up' | 'down';

export type OdometerOptions = {
  /** "auto" turns with the value; or always "up" or "down". */
  trend?: Trend;
};

/** Native addition. */
export type CounterOptions = {
  /**
   * How a changed digit moves: "roll" (default) through the digits between; "direction" the way the
   * value went, wrapping; "shift" swaps digits, only places move; "none" swaps with no motion.
   */
  mode?: 'roll' | 'direction' | 'shift' | 'none';
};

export type InflateOptions = {
  /** How far past full size a letter swells, as a share of its size (default 0.2). */
  overshoot?: number;
  /** Delay between letters, as a share of the duration (default 0.1). */
  stagger?: number;
};

export type RippleOptions = {
  /** Most delay per letter out from the change, as a share of the duration (default 0.06). */
  spread?: number;
};

export type RowsOptions = {
  /** Identifies a line between values (default: the whole line). Must be a worklet with a shared `value`. */
  key?: (line: string) => string;
};

export type CountupOptions = {
  /** Length of the count, in ms (default 1000). */
  time?: number;
  /** Values passed through on the way (default 24). */
  steps?: number;
};

export type StampOptions = {
  /** How much bigger new text starts (default 1.8). */
  lift?: number;
};

export type TypewriterOptions = {
  /** Time per keystroke, in ms (default 45). */
  keystroke?: number;
};

export type SmokeOptions = {
  /** How far leaving text rises, in em (default 1.4). */
  rise?: number;
};

export type SquashOptions = {
  /** Most a letter stretches, as a share of its size (default 0.5). */
  stretch?: number;
  /** How high a letter hops, as a CSS length in em or px (default "0.6em"). */
  hop?: string;
};

export type NeonOptions = {
  /** The glow ('#rrggbb' or '#rrggbbaa'). Defaults to the text's colour. */
  color?: string;
};

/** Native addition. */
export type FillOptions = {
  /** Fills the text left to right with these colours ('#rrggbb'); one colour fills it solid. */
  colors: readonly string[];
};

/** Fades and slides each word; digits roll by place. The default. */
export const classic = (): TorphPlugin => ({ name: 'classic' });
/** Letter by letter, text rises into focus and blurs away upwards. */
export const blur = (options: BlurOptions = {}): TorphPlugin => ({ name: 'blur', options });
/** Each change rolls through a window the size of its box. */
export const slot = (options: SlotOptions = {}): TorphPlugin => ({ name: 'slot', options });
/** Letter by letter, text drops in with a bounce and falls away under its own weight. */
export const wave = (options: WaveOptions = {}): TorphPlugin => ({ name: 'wave', options });

/** Text enters and leaves from behind its line. */
export const mask = (options: MaskOptions = {}): TorphPlugin => ({ name: 'mask', options });

export type RollOptions = {
  /** Which way the barrel turns (default up). */
  direction?: 'up' | 'down';
};
/** The whole value is one face of a turning barrel: the old one rolls away as the new one comes round. */
export const roll = (options: RollOptions = {}): TorphPlugin => ({ name: 'roll', options });

export type RevealOptions = {
  /** Delay between characters, as a share of the duration (default 0.08). */
  stagger?: number;
};
/** Each place keeps its box and turns over in place to its new character: a masked value revealed. */
export const reveal = (options: RevealOptions = {}): TorphPlugin => ({ name: 'reveal', options });

export type LookalikeOptions = {
  /** Groups of look-alike glyphs a letter passes through. */
  families?: string[];
  /** How long each glyph shows, in ms (default 45). */
  rate?: number;
};
/** Each changing letter steps through glyphs that look like it on its way to the new one. */
export const lookalike = (options: LookalikeOptions = {}): TorphPlugin => ({ name: 'lookalike', options });

export type ScrambleOptions = {
  /** Characters to scramble through (default a–z and 0–9). */
  glyphs?: string;
  /** How often they change, in ms (default 40). */
  rate?: number;
  /** Delay between letters, as a share of the duration (default 0.08). */
  stagger?: number;
};
/** Letter by letter, arriving text scrambles into place and leaving text scrambles away. */
export const scramble = (options: ScrambleOptions = {}): TorphPlugin => ({ name: 'scramble', options });

export type FlapOptions = {
  /** The drum each flap turns through (default a space, A–Z, 0–9 and ':'). */
  glyphs?: string;
  /** Most flips a letter makes (default 6). */
  flips?: number;
};
/** Like a departure board, each place flips round its drum to the new letter, and nothing slides. */
export const flap = (options: FlapOptions = {}): TorphPlugin => ({ name: 'flap', options });

/** What changes in a figure flashes green as it rises and red as it falls, then fades back. */
export const trend = (options: TrendOptions = {}): TorphPlugin => ({ name: 'trend', options });

/** Letter by letter, text inflates in past full size and settles; old text swells and pops away. */
export const inflate = (options: InflateOptions = {}): TorphPlugin => ({ name: 'inflate', options });

/** A letter that only changes case keeps its box, and pops to the new one in place. */
export const caseless = (): TorphPlugin => ({ name: 'caseless' });

/** New letters pop in outward from where the text changed, like a stone dropped in water. */
export const ripple = (options: RippleOptions = {}): TorphPlugin => ({ name: 'ripple', options });

/** Identifiers change at their joins (getUserName → getUserEmail keeps getUser). No motion of its own. */
export const tokens = (): TorphPlugin => ({ name: 'tokens' });

/** Each line is one box, known by its key, so a reordered list slides every row to its new place. */
export const rows = (options: RowsOptions = {}): TorphPlugin => ({ name: 'rows', key: options.key });

/** A figure counts through the values between, quick at first and slowing as it arrives. */
export const countup = (options: CountupOptions = {}): TorphPlugin => ({ name: 'countup', options });

/** New text slams down like a rubber stamp, and the line shudders when it lands. */
export const stamp = (options: StampOptions = {}): TorphPlugin => ({ name: 'stamp', options });

/** Old text backspaces from the end, then the new text types in, caret and all. */
export const typewriter = (options: TypewriterOptions = {}): TorphPlugin => ({ name: 'typewriter', options });

/** Leaving text curls up and away like smoke, a letter at a time; new text condenses out of the haze. */
export const smoke = (options: SmokeOptions = {}): TorphPlugin => ({ name: 'smoke', options });

/** Cartoon squash and stretch: letters hop to new places, new ones bounce in, old ones pop away. */
export const squash = (options: SquashOptions = {}): TorphPlugin => ({ name: 'squash', options });
/** New text flickers on like a neon tube warming up, glowing as it does; leaving text buzzes off. */
export const neon = (options: NeonOptions = {}): TorphPlugin => ({ name: 'neon', options });

/** Figures count like a car's odometer: each place turns through every digit between. */
export const odometer = (options: OdometerOptions = {}): TorphPlugin => ({ name: 'odometer', options });

/** A changed word swaps whole instead of morphing shared letters. No motion of its own. */
export const words = (): TorphPlugin => ({ name: 'words' });

// ---- Native additions: not in torph (see README "Native additions") ----

/** App: an odometer for counting labels, digits on wheels behind a fading window, one 350ms spring. */
export const counter = (options: CounterOptions = {}): TorphPlugin => ({ name: 'counter', options });

/** A marker: names a figure's parts for `markStyles`: figure.prefix, .whole, .group, .point, .fraction, .suffix. */
export const figure = (): TorphPlugin => ({ name: 'figure' });

/** App: fills the text with a gradient, replacing its colour. */
export const fill = (options: FillOptions): TorphPlugin => ({ name: 'fill', options });

/**
 * The engine's preset string: plugins joined by "|", each with percent-encoded options as a query;
 * list values are joined by ",".
 */
export function presetOf(plugins: readonly TorphPlugin[] | undefined): string {
  if (!plugins?.length) return 'classic';
  return plugins
    .map((plugin) => {
      const options: Record<string, unknown> = ('options' in plugin && plugin.options) || {};
      const query = Object.entries(options)
        .filter(([, v]) => v !== undefined)
        // Function options are sent as "fn"; their result arrives with each change.
        .map(([k, v]) => [k, typeof v === 'function' ? 'fn' : v] as const)
        .map(([k, v]) => {
          const value = Array.isArray(v) ? v.map((item) => encodeURIComponent(String(item))).join(',') : encodeURIComponent(String(v));
          return `${encodeURIComponent(k)}=${value}`;
        })
        .join('&');
      return query ? `${plugin.name}?${query}` : plugin.name;
    })
    .join('|');
}
