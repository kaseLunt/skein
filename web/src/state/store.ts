import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { SessionInfo, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;

export interface SkeinState {
  transport: SimTransport | null;
  session: SessionInfo | null;
  error: string | null;
  prev: Frame | null;
  curr: Frame | null;
  prevAt: number;
  currAt: number;
  rate: number;
  playing: boolean;
  selectedDrone: number | null;
  receiveFrame(frame: Frame, now: number): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
  pause(): void;
  setRate(rate: number): void;
  seek(tick: number): Promise<void>;
  select(id: number | null): void;
}

export const useStore = create<SkeinState>()((set, get) => ({
  transport: null,
  session: null,
  error: null,
  prev: null,
  curr: null,
  prevAt: 0,
  currAt: 0,
  rate: RATES[1],
  playing: false,
  selectedDrone: null,
  receiveFrame: (frame, now) => {
    const { curr, currAt } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({ prev: snap ? frame : curr, prevAt: snap ? now : currAt, curr: frame, currAt: now });
  },
  setSession: (transport, session) => set({ transport, session, error: null }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
    transport?.setRate(rate);
    set({ playing: true });
  },
  pause: () => {
    get().transport?.setRate(0);
    set({ playing: false });
  },
  setRate: (rate) => {
    const { transport, playing } = get();
    if (playing) transport?.setRate(rate);
    set({ rate });
  },
  seek: async (tick) => {
    await get().transport?.seek(tick);
  },
  select: (id) => set({ selectedDrone: id }),
}));
