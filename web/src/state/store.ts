import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;

/** The tactical map (default) or 3D perspective (spec §7.2). */
export type ViewMode = 'map' | '3d';

/** What the operator selected: a drone by id, or an operator track by identity. */
export type Selection = { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number };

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
  selection: Selection | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
  viewMode: ViewMode;
  setViewMode(mode: ViewMode): void;
  receiveFrame(frame: Frame, now: number): void;
  resetEvents(events: SimEvent[]): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
  pause(): void;
  setRate(rate: number): void;
  seek(tick: number): Promise<void>;
  select(selection: Selection | null): void;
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
  selection: null,
  events: [],
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
  receiveFrame: (frame, now) => {
    const { curr, currAt, events } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({
      prev: snap ? frame : curr,
      prevAt: snap ? now : currAt,
      curr: frame,
      currAt: now,
      events: frame.events.length > 0 ? [...events, ...frame.events] : events,
    });
  },
  resetEvents: (events) => set({ events }),
  setSession: (transport, session) => set({ transport, session, error: null, events: [] }),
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
  select: (selection) => set({ selection }),
}));
