/** The scenario the app opens without `?scenario=`. */
export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The scenario and seed the URL asks for (`?scenario=…&seed=…`). */
export function startParams(search: string = window.location.search): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

/**
 * URL flags for tests, captures, devices and the cold visitor (U14), applied once when a session starts: `?lens=truth`,
 * `?comms=1`, and `?at=<s>`, a simulated second to seek to first (OD30's visitor gets only a URL, so OD26's scene must open
 * from one). View as needs a drone, so `?lens=view` is ignored; a negative or unreadable `at` is too.
 */
export function startFlags(search: string = window.location.search): { lens: 'picture' | 'truth'; comms: boolean; at: number | null } {
  const q = new URLSearchParams(search);
  const at = Number(q.get('at') ?? NaN);
  return { lens: q.get('lens') === 'truth' ? 'truth' : 'picture', comms: q.get('comms') === '1', at: Number.isFinite(at) && at >= 0 ? at : null };
}
