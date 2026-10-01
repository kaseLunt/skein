/** The scenario the app opens without `?scenario=`. */
export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The scenario and seed the URL asks for (`?scenario=…&seed=…`). */
export function startParams(search: string = window.location.search): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}
