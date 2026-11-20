import { create } from 'zustand';
import type { InterferenceTruth } from '../transport/types';

/** Privileged exercise data stays outside the operator knowledge store. */
export const useRadio = create<{ placing: 1 | 10 | null; truth: InterferenceTruth | null }>(() => ({ placing: null, truth: null }));

/** Polling a paused tick returns new JSON objects. Publish only a changed answer, so demand rendering stays idle. */
export function setTruth(truth: InterferenceTruth | null): void {
  const before = useRadio.getState().truth;
  if (before === truth || JSON.stringify(before) === JSON.stringify(truth)) return;
  useRadio.setState({ truth });
}
