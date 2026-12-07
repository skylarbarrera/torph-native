// How a host script (tools/motion-compare/testbench-device.ts) takes over the app: launch arguments
// on iOS (`simctl launch … -torphRunPort 8099 -torphRunShard 0 -torphRunShards 2`, read through
// NSUserDefaults), or, on any platform, a host answering on localhost:8099 (Android reaches it
// through `adb reverse`). The host's /run/config then says which cases this device runs.
import { Platform, Settings } from 'react-native';

export const DEFAULT_RUN_PORT = 8099;

/** What the host asked for: its address and this device's share of the cases. */
export type RunConfig = {
  host: string;
  shard: number;
  shards: number;
  /** Morphs mounted and checked together on one screen. */
  perScreen: number;
  /** Cases also played on the live clock for the dropped-frames check, by label. */
  live: string[];
  /** Only cases whose label contains one of these (case-insensitive). */
  only?: string[];
  /** Only the first `limit` cases of the corpus, before sharding. */
  limit?: number;
};

/** A launch argument (`-name value`), iOS only; undefined elsewhere or unset. */
export function launchArg(name: string): string | undefined {
  if (Platform.OS !== 'ios') return undefined;
  try {
    const v = Settings.get(name);
    return v == null || v === '' ? undefined : String(v);
  } catch {
    return undefined;
  }
}

/** Whether launch arguments asked for a screen directly (no harness probing). */
export const launchRoute = () => launchArg('torphRoute');

const timeout = (ms: number) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  return { signal: abort.signal, done: () => clearTimeout(timer) };
};

/**
 * The run the host wants, or null: with launch arguments it is asked for patiently (the host is
 * known to be there); without, localhost:8099 is probed once, briefly.
 */
export async function readRunConfig(): Promise<RunConfig | null> {
  const port = Number(launchArg('torphRunPort') ?? DEFAULT_RUN_PORT);
  const asked = launchArg('torphRunPort') !== undefined;
  const shard = launchArg('torphRunShard');
  const host = `http://localhost:${port}`;
  const t = timeout(asked ? 10000 : 400);
  try {
    const r = await fetch(`${host}/run/config?platform=${Platform.OS}${shard !== undefined ? `&shard=${shard}` : ''}`, { signal: t.signal });
    if (!r.ok) return null;
    const c = (await r.json()) as Partial<RunConfig>;
    return {
      host,
      shard: c.shard ?? Number(shard ?? 0),
      shards: c.shards ?? Number(launchArg('torphRunShards') ?? 1),
      perScreen: Math.max(1, c.perScreen ?? 1),
      live: c.live ?? [],
      only: c.only,
      limit: c.limit,
    };
  } catch {
    return null;
  } finally {
    t.done();
  }
}

/** The run the app was launched for, handed to the Testbench once. */
let pending: RunConfig | null = null;
export const setPendingRun = (run: RunConfig | null) => {
  pending = run;
};
export const takePendingRun = () => {
  const run = pending;
  pending = null;
  return run;
};
