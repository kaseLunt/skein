import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { Frame } from '../transport/frame';
import { trackPriorityInput } from '../transport/inputs';
import type { OperatorInput, SessionInfo, SimEvent, SimTransport } from '../transport/types';
import { shortcuts } from './keys';

const press = (key: string) => shortcuts().find((k) => k.key === key)!.run();

/** A frame at `tick` whose operator picture holds track (4, 7), HIGH or not. */
function frameWith(tick: number, high: boolean): Frame {
  const tracks = new Float32Array(TRACK_STRIDE);
  tracks[TRACK.origin] = 4;
  tracks[TRACK.seq] = 7;
  tracks[TRACK.high] = high ? 1 : 0;
  tracks[TRACK.slots] = high ? 2 : 1;
  const none = new Float32Array(0);
  return { tick, drones: none, vehicles: none, fleet: none, tracks, links: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: tick } };
}

describe('the operator input keys (spec §7.5)', () => {
  beforeEach(() => {
    useStore.setState({ curr: null, prev: null, events: [], selection: null, pending: [], drawing: false, viewMode: 'map', keysOpen: false, toast: null });
    useStore.setState({ lens: 'picture', viewDrone: null, viewResult: null });
  });

  test('W and H are listed with the other keys', () => {
    const keys = shortcuts();
    expect(keys.find((k) => k.key === 'w')?.label).toBe('Draw a priority watch area');
    expect(keys.find((k) => k.key === 'h')?.label).toBe('Set or clear high priority on the selected track');
  });

  test('W draws on the map; Esc cancels the drawing before it clears the selection', () => {
    useStore.setState({ viewMode: '3d', selection: { kind: 'drone', id: 3 } });
    press('w');
    expect([useStore.getState().drawing, useStore.getState().viewMode]).toEqual([true, 'map']);
    press('escape');
    expect(useStore.getState().drawing).toBe(false);
    expect(useStore.getState().selection).toEqual({ kind: 'drone', id: 3 });
    press('escape');
    expect(useStore.getState().selection).toBeNull();
    // Under View as, W returns to the operator picture, where the area will show pending.
    useStore.setState({ lens: 'view', viewDrone: 3 });
    press('w');
    expect(useStore.getState().lens).toBe('picture');
  });

  test('H sends the selected track the opposite of its HIGH flag, once: pressed again while pending it does nothing', async () => {
    const send = vi.fn<(input: OperatorInput) => Promise<number>>(() => Promise.resolve(3101));
    useStore.setState({ transport: { send } as unknown as SimTransport, curr: frameWith(3100, false), selection: { kind: 'track', origin: 4, seq: 7 } });
    press('h');
    press('h');
    await Promise.resolve();
    expect(send.mock.calls).toEqual([[trackPriorityInput({ origin: 4, seq: 7 }, true)]]);
    // Once applied the track is HIGH, and H clears it.
    useStore.setState({ pending: [], curr: frameWith(3102, true) });
    press('h');
    expect(send.mock.calls[1]).toEqual([trackPriorityInput({ origin: 4, seq: 7 }, false)]);
    // Nothing selected, or a drone: nothing sent, and a notice says why (M11).
    useStore.setState({ pending: [], selection: { kind: 'drone', id: 3 }, toast: null });
    press('h');
    expect(send).toHaveBeenCalledTimes(2);
    expect(useStore.getState().toast).toBe('High priority needs a selected track');
    useStore.setState({ selection: null, toast: null });
    press('h');
    expect(useStore.getState().toast).toBe('High priority needs a selected track');
    // A track the picture no longer holds at this tick: nothing sent, and the notice names it.
    useStore.setState({ selection: { kind: 'track', origin: 9, seq: 9 }, toast: null });
    press('h');
    expect(send).toHaveBeenCalledTimes(2);
    // In the operator's words: the time shown, not a tick (#10).
    expect(useStore.getState().toast).toBe('High priority refused: T9.9 is not in the operator picture at the time shown');
  });

  test('3 with no drone selected says why rather than doing nothing (M11)', () => {
    press('3');
    expect([useStore.getState().lens, useStore.getState().toast]).toEqual(['picture', 'View as needs a selected drone: select one first']);
  });
});

describe('the event keys say where they land, in the timeline, not over the stage (C6)', () => {
  const events: SimEvent[] = [{ tick: 400, kind: { Custody: { drone: 12, track: { origin: 3, seq: 0 }, from: 3 } } }];
  beforeEach(() => {
    const session = { tickHz: 10, durationTicks: 12_000 } as unknown as SessionInfo;
    useStore.setState({ session, transport: null, curr: frameWith(100, false), seekTo: null, seekSince: null, events, horizon: 1000, toast: null, jumpNote: null });
  });
  afterEach(() => useStore.setState({ session: null, seekTo: null, seekSince: null }));

  test('] jumps to the next event and says what it landed on in the jump line; the stage notice stays clear', () => {
    press(']');
    expect(useStore.getState().seekTo).toBe(400);
    expect(useStore.getState().jumpNote).toBe('Jumped to T+00:40 · D3 → D12 · T3.0');
    expect(useStore.getState().toast).toBeNull();
  });

  test('with no event to jump to, the same line says why', () => {
    press('[');
    expect(useStore.getState().jumpNote).toBe('No earlier event');
    useStore.setState({ curr: frameWith(900, false) });
    press(']');
    expect(useStore.getState().jumpNote).toBe('No event simulated yet');
    expect(useStore.getState().toast).toBeNull();
  });

  test('the same words again count as a new notice (its time restarts)', () => {
    press('[');
    const first = useStore.getState().jumpSeq;
    press('[');
    expect(useStore.getState().jumpSeq).toBe(first + 1);
  });
});
