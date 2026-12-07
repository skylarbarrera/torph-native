// torph's plugins, as the native engine has them: the same factories and option names
// (torph/plugins/blur, slot, wave, mask, trend, odometer, inflate, caseless, ripple, words,
// tokens, neon…), composed in a list exactly as upstream
// composes them. Two roles torph-native adds sit beside them and never change what moves the text:
// `fill()`, a decoration, and `figure()`, a marker that names ranges for `markStyles`.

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
  /**
   * Where new text comes in from. "auto" follows the figure: below as it rises, above as it falls. A
   * function picks per change: on JS for the `children` prop, and on the UI runtime for a shared
   * `value`, where it must be a worklet. Only its result reaches the native view, with the change.
   */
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

export type OdometerOptions = {
  /** "auto" turns with the value; or always "up" or "down". */
  trend?: 'auto' | 'up' | 'down';
};

export type CounterOptions = {
  /**
   * How a changed digit moves, as an app's counting label does it. "roll" (its default):
   * straight from the old digit to the new, through the digits between, a new place turning up
   * from 0. "direction": the way the whole value went, wrapping (9 to 0 going up). "shift": the
   * digit swaps; only places move. "none": the whole value swaps with no motion (the app's
   * rapid chart scrub).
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
  /**
   * What identifies a line between values; the whole line by default. Called with each line of
   * every new value: on JS for the `children` prop, and on the UI runtime for a shared `value`,
   * where it must be a worklet. Only its results reach the native view, with the change.
   */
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

/** What arrives comes into place from behind its line (below, above or from either side), and what leaves goes out of it. */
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

/**
 * Identifiers and paths change at their joins: getUserName → getUserEmail keeps getUser. No
 * motion of its own: it moves by the other plugins in the list (or the engine's own).
 */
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

/**
 * Like a cartoon: letters hop to new places, crouching, stretching and landing with a splat; new
 * ones drop in and bounce, old ones pop away.
 */
export const squash = (options: SquashOptions = {}): TorphPlugin => ({ name: 'squash', options });
/** New text flickers on like a neon tube warming up, glowing as it does; leaving text buzzes off. */
export const neon = (options: NeonOptions = {}): TorphPlugin => ({ name: 'neon', options });

// glitch is cut (step 8): its device oracle didn't pass after one optimisation pass (see tools/motion-compare/README.md); the engine keeps glitchSpec, goldens-tested, with no public surface.

/** Figures count like a car's odometer: each place turns through every digit between. */
export const odometer = (options: OdometerOptions = {}): TorphPlugin => ({ name: 'odometer', options });

/**
 * A host app's counting label (iOS (a reference counting label): digits on cap-height wheels seen
 * through a fading window, new places out from behind the currency sign, one 350ms critically
 * damped spring. Not upstream torph: the app's own look.
 */
export const counter = (options: CounterOptions = {}): TorphPlugin => ({ name: 'counter', options });

/**
 * A changed word swaps whole, instead of morphing the letters it shares. No motion of its own: it
 * moves by the other plugins in the list (or the engine's own fade).
 */
export const words = (): TorphPlugin => ({ name: 'words' });

/**
 * A marker: names each figure's parts for `markStyles`, in the locale's separators:
 * 'figure.prefix', 'figure.whole', 'figure.group', 'figure.point', 'figure.fraction', 'figure.suffix'.
 */
export const figure = (): TorphPlugin => ({ name: 'figure' });

/**
 * A decoration: fills the text with a gradient across its lines, replacing its colour (trend's
 * flash isn't drawn under it).
 */
export const fill = (options: FillOptions): TorphPlugin => ({ name: 'fill', options });

/**
 * The engine's preset string for a plugin list: each plugin with its options as a query, joined by
 * "|". Values are percent-encoded (so "&", "|", "=", "?", "%" and "," survive); a list is its
 * encoded items joined by ",". Composed as upstream: a look's text override (blur, slot, wave,
 * mask, counter) wins unless an earlier plugin handles that phase, so `[classic(), wave()]`
 * moves text by wave; trend adds its flash.
 */
export function presetOf(plugins: readonly TorphPlugin[] | undefined): string {
  if (!plugins?.length) return 'classic';
  // Every plugin in order, classic included: the engine composes them as upstream does.
  return plugins
    .map((plugin) => {
      const options: Record<string, unknown> = ('options' in plugin && plugin.options) || {};
      const query = Object.entries(options)
        .filter(([, v]) => v !== undefined)
        // A function option (mask's `from`) is never serialised: the engine is told "fn" and gets
        // each change's result with the change.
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
