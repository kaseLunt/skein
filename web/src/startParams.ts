import { tourStep } from './guide/url';
import { decodeExercise, decodeInput } from './transport/decode';
import type { RecordedInput } from './transport/types';
import { probeRequested } from './probe/observe';

/** The scenario the app opens without `?scenario=`. */
export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The scenario and seed the URL asks for (`?scenario=…&seed=…`). */
export function startParams(search: string = window.location.search): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

/**
 * The address a `scenario` value is fetched from: a file under the app's base (`base`, Vite's `BASE_URL`: `/`, or
 * `/skein/` for a site under a sub-path) on the page's own site (`origin`). The value is a path from the base, and a
 * leading slash means "from the app's base", never the domain's root: `/cut-off.json` and `cut-off.json` are one file,
 * wherever the app is served. The scenario's own terrain and road files are named relative to it, so they follow.
 *
 * Anything that names or resolves to another place is refused, in words the failed load shows: an address with a scheme
 * (`https://…`, `data:…`), one that begins with two slashes or holds a backslash (a browser reads both as another
 * host), and a path whose `..` climbs out of the base. So a crafted link cannot make the page load a scenario from
 * someone else's server, or from another site's pages on the same host. What decides is the resolved address, read
 * back from the URL parser: the same origin, under the base.
 */
export function scenarioFileUrl(scenario: string, base: string = import.meta.env.BASE_URL, origin: string = window.location.origin): string {
  const refuse = (why: string): never => {
    throw new Error(`the scenario "${scenario.slice(0, 80)}" ${why}. ?scenario= takes a file of this site by its path under ${base}, such as ${DEFAULT_SCENARIO}`);
  };
  if (scenario.trim() === '') return refuse('names no file');
  // Read by a browser as another site, or a way to write one: said by name, though the resolved address would refuse them too.
  if (/^[a-z][a-z0-9+.-]*:/i.test(scenario.trim())) return refuse('is an address, not a file of this site');
  // A tab or a line break is dropped by the URL parser, which could join what these checks read apart.
  const odd = [...scenario].some((c) => c === '\\' || c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);
  if (odd || scenario.trim().startsWith('//')) return refuse('is not a path of this site');
  const root = new URL(base, origin);
  let at: URL;
  try {
    at = new URL(scenario.trim().replace(/^\//, ''), root);
  } catch {
    return refuse('is not a path');
  }
  if (at.origin !== root.origin || !at.pathname.startsWith(root.pathname)) return refuse('is outside this site');
  at.hash = '';
  return at.href;
}

/**
 * URL flags for tests, captures, devices and shared links (U14), applied once when a session starts: `?lens=truth`,
 * `?comms=1`, and `?at=<s>`, a simulated second to seek to. View as needs a drone, so `?lens=view` is ignored; a negative or
 * unreadable `at` is too. `play` is whether the session plays at its start: it does, as at any start, unless `at` opens a
 * scene, which stays paused at that second so it can be read, until Space or the Play control plays it. The §8.2 probe
 * (`?probe=1`, `?probe=light`) plays from `at`, as its measured playback starts there (`playbackTick`).
 */
export function startFlags(search: string = window.location.search): { lens: 'picture' | 'truth'; comms: boolean; at: number | null; play: boolean } {
  const q = new URLSearchParams(search);
  const raw = Number(q.get('at') ?? NaN);
  const at = Number.isFinite(raw) && raw >= 0 ? raw : null;
  return { lens: q.get('lens') === 'truth' ? 'truth' : 'picture', comms: q.get('comms') === '1', at, play: at === null || probeRequested(search) !== null };
}

/** Mixed operator/exercise inputs for exact replay, validated before reaching the worker. */
export function replayInputs(search: string = window.location.search): RecordedInput[] {
  const raw: unknown = JSON.parse(new URLSearchParams(search).get('inputs') ?? '[]');
  if (!Array.isArray(raw)) throw new Error('Replay inputs must be a list');
  return raw.map((r: unknown) => {
    if (!r || typeof r !== 'object' || !('tick' in r) || !Number.isSafeInteger(r.tick) || Number(r.tick) <= 0) throw new Error('Replay input has an invalid tick');
    if ('exercise' in r && !('input' in r)) return {tick: Number(r.tick), exercise: decodeExercise(r.exercise)};
    if ('input' in r && !('exercise' in r)) return {tick: Number(r.tick), input: decodeInput(r.input)};
    throw new Error('Replay entry must contain exactly one input or exercise');
  });
}

/**
 * URL of a pre-simulated tour checkpoint when the URL opens a guided tour step (`?tour=1..5`), or
 * `undefined` for normal/probe visits so non-tour sessions fetch no extra resource.
 */
export function tourCheckpointUrl(
  search: string = window.location.search,
  base: string = import.meta.env.BASE_URL,
  origin: string = window.location.origin,
): string | undefined {
  const step = tourStep(search);
  return step === null ? undefined : new URL(`tour/step-${step}.bin`, new URL(base, origin)).href;
}
