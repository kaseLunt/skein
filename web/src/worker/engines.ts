/** What a session's engine is let go with: `WasmSim` has it. */
export interface Freeable {
  free(): void;
}

/**
 * The operator's notice when the look-ahead is off (it failed, or could not be built): a seek past
 * what playback has simulated then simulates the whole way. The reason goes to the console.
 */
export const LOOK_AHEAD_OFF_NOTICE = 'Seeking ahead may be slower for the rest of this session: background simulation stopped';

/**
 * Build a session's engines: playback's, then the look-ahead's when `lookAhead` builds one.
 * Playback's failure is the start's: it throws, and nothing else is built. The look-ahead's is not:
 * built from the files playback has already read, it is no fault of theirs (on a small device, the
 * memory for a second engine), so the session goes on without one and `lookAheadFailed` hears why,
 * once. If anything throws once playback's engine is built, that engine is freed before the error
 * goes on.
 */
export function buildEngines<E extends Freeable>(
  playback: () => E,
  lookAhead: (() => E) | null,
  lookAheadFailed: (error: unknown) => void,
): { sim: E; ahead: E | null } {
  const sim = playback();
  try {
    let ahead: E | null = null;
    if (lookAhead) {
      try {
        ahead = lookAhead();
      } catch (e) {
        lookAheadFailed(e);
      }
    }
    return { sim, ahead };
  } catch (e) {
    sim.free();
    throw e;
  }
}

/**
 * Free the last session's engines before a new start. A look-ahead that failed is kept until then,
 * and playback's after a trap in playback; each is freed if it can be: after a trap, a wasm-bindgen
 * object can still be marked as in use and refuse. It is dropped all the same.
 */
export function freeEngines(sim: Freeable | null, ahead: Freeable | null): void {
  try {
    ahead?.free();
  } catch {
    // A failed look-ahead.
  }
  try {
    sim?.free();
  } catch {
    // Playback's engine after a trap in playback: the new start goes on.
  }
}
