import { useEffect, useLayoutEffect, useState } from 'react';
import { PULSE_MS } from './rates';

/** A one-shot pulse's state: how many have started (a new key restarts the CSS animation) and whether its class is on. */
export interface PulseState {
  count: number;
  on: boolean;
}

const IDLE: PulseState = { count: 0, on: false };

/**
 * The clock of a figure's one pulse (spec §9 rule 8): `ask` only marks a pulse, a new one restarting one that still runs;
 * `committed`, called at the commit that puts its class on the page (a layout effect), starts its `ms` once per pulse; the
 * class goes when they have run. Timed from the commit, never from the ask: a frame drawn between the two (the canvas, in
 * software on CI) would otherwise come off the pulse the operator sees, as it did off the Alerts rows (513 ms of 600 on
 * M1.5c's PR, fixed there by 96c9d80). `set` is React's state setter; `dispose` clears the timer when the element goes.
 */
export function pulseClock(set: (update: (p: PulseState) => PulseState) => void, ms = PULSE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The pulse whose timer runs, by its count: a commit that draws it again restarts nothing.
  let started = 0;
  return {
    ask: () => set((p) => ({ count: p.count + 1, on: true })),
    committed: (p: PulseState) => {
      if (!p.on || p.count === started) return;
      started = p.count;
      clearTimeout(timer);
      const count = p.count;
      timer = setTimeout(() => set((q) => (q.count === count ? { ...q, on: false } : q)), ms);
    },
    dispose: () => {
      clearTimeout(timer);
      timer = undefined;
      started = 0;
    },
  };
}

/**
 * A figure's one pulse (spec §9 rule 8; the bell's and the custody figure's, `Hud.tsx`): its state, for the class and the
 * key, and `ask`, which marks a pulse; its `PULSE_MS` runs from the commit that applies the class (`pulseClock`).
 */
export function usePulse(): [PulseState, () => void] {
  const [pulse, setPulse] = useState(IDLE);
  const [clock] = useState(() => pulseClock(setPulse));
  useLayoutEffect(() => clock.committed(pulse), [clock, pulse]);
  useEffect(() => () => clock.dispose(), [clock]);
  return [pulse, clock.ask];
}
