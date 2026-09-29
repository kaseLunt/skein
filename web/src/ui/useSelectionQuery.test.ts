import { describe, expect, test } from 'vitest';
import { useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import type { QueryKind } from '../transport/types';
import { QueryPoller, queriedDrone, selectionWatch } from './useSelectionQuery';

// Links (drone, origin, seq, kind): drone 4 hands (1, 0) over to drone 3; drone 6 alone hands (2, 7) over.
const links = new Float32Array([3, 1, 0, 0, 4, 1, 0, 1, 6, 2, 7, 1]);

describe('the drone the panel queries', () => {
  test('is the selected drone, or the custodian of the selected track', () => {
    expect(queriedDrone(null, links)).toBeNull();
    expect(queriedDrone({ kind: 'drone', id: 12 }, links)).toBe(12);
    // The custodian, not the drone handing over, even when the handover is listed first.
    expect(queriedDrone({ kind: 'track', origin: 1, seq: 0 }, new Float32Array([4, 1, 0, 1, 3, 1, 0, 0]))).toBe(3);
    expect(queriedDrone({ kind: 'track', origin: 1, seq: 0 }, links)).toBe(3);
    // A track only a handing-over drone still links to: that drone is all there is to ask.
    expect(queriedDrone({ kind: 'track', origin: 2, seq: 7 }, links)).toBe(6);
    expect(queriedDrone({ kind: 'track', origin: 9, seq: 9 }, links)).toBeNull();
    expect(queriedDrone({ kind: 'track', origin: 1, seq: 0 }, undefined)).toBeNull();
  });
});

/** A transport whose queries resolve when the test says, recording each one. */
function fakeTransport() {
  const asked: { kind: QueryKind; id: number; resolve: (v: unknown) => void }[] = [];
  return {
    asked,
    query(kind: QueryKind, id: number): Promise<never> {
      return new Promise((resolve) => asked.push({ kind, id, resolve: resolve as (v: unknown) => void }));
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('QueryPoller', () => {
  test('asks about the drone named, one query at a time, and delivers what comes back', async () => {
    const transport = fakeTransport();
    const got: unknown[] = [];
    let subject: number | null = 5;
    const poller = new QueryPoller('drone', { subject: () => subject, deliver: (r) => got.push(r) }, () => transport);
    poller.poll();
    poller.poll();
    expect(transport.asked.map((a) => [a.kind, a.id])).toEqual([['drone', 5]]);
    transport.asked[0].resolve({ id: 5 });
    await settle();
    expect(got).toEqual([{ id: 5 }]);
    // The subject changes while a query is out: its answer is for a drone no longer asked about.
    poller.poll();
    subject = 6;
    transport.asked[1].resolve({ id: 5 });
    await settle();
    expect(got).toEqual([{ id: 5 }]);
    poller.poll();
    expect(transport.asked[2].id).toBe(6);
  });

  test('clears once when no drone is named, and asks nothing', async () => {
    const transport = fakeTransport();
    const got: unknown[] = [];
    let subject: number | null = 5;
    const poller = new QueryPoller('view', { subject: () => subject, deliver: (r) => got.push(r) }, () => transport);
    poller.poll();
    transport.asked[0].resolve({ view: 5 });
    await settle();
    subject = null;
    poller.poll();
    poller.poll();
    expect(got).toEqual([{ view: 5 }, null]);
    expect(transport.asked).toHaveLength(1);
  });

  test('once stopped, delivers nothing, not even an answer on its way', async () => {
    const transport = fakeTransport();
    const got: unknown[] = [];
    const poller = new QueryPoller('drone', { subject: () => 5, deliver: (r) => got.push(r) }, () => transport);
    poller.poll();
    poller.stop();
    transport.asked[0].resolve({ id: 5 });
    await settle();
    poller.poll();
    expect(got).toEqual([]);
    expect(transport.asked).toHaveLength(1);
  });

  test('reads its subject and deliver afresh on every poll: a caller can hand it new ones (M6)', async () => {
    const transport = fakeTransport();
    const first: unknown[] = [];
    const second: unknown[] = [];
    const sources = { subject: (): number | null => 5, deliver: (r: unknown) => void first.push(r) };
    const poller = new QueryPoller('drone', sources, () => transport);
    poller.poll();
    transport.asked[0].resolve({ id: 5 });
    await settle();
    // A re-render hands over new closures (as an inline one from a component would be).
    sources.subject = () => 7;
    sources.deliver = (r) => void second.push(r);
    poller.poll();
    transport.asked[1].resolve({ id: 7 });
    await settle();
    expect(transport.asked.map((a) => a.id)).toEqual([5, 7]);
    expect([first, second]).toEqual([[{ id: 5 }], [{ id: 7 }]]);
  });

  test('asks again at once when the drone named or a watched value changes, not otherwise (M7)', async () => {
    const transport = fakeTransport();
    let subject = 5;
    let selection: object = { kind: 'track' };
    let seeks = 0;
    const poller = new QueryPoller('drone', { subject: () => subject, deliver: () => {}, watch: () => [selection, seeks] }, () => transport);
    poller.onChange();
    transport.asked[0].resolve({ id: 5 });
    await settle();
    // Nothing changed: no query.
    poller.onChange();
    expect(transport.asked).toHaveLength(1);
    // The track's custodian, now selected itself: the same drone, but a new selection asks at once.
    selection = { kind: 'drone' };
    poller.onChange();
    expect(transport.asked).toHaveLength(2);
    transport.asked[1].resolve({ id: 5 });
    await settle();
    subject = 6;
    poller.onChange();
    expect(transport.asked.map((a) => a.id)).toEqual([5, 5, 6]);
    transport.asked[2].resolve({ id: 6 });
    await settle();
    // A seek: the same drone and selection, asked again at once for the tick it landed on.
    seeks++;
    poller.onChange();
    expect(transport.asked.map((a) => a.id)).toEqual([5, 5, 6, 6]);
  });

  test("the selection's query watches the selection and the seeks: a seek asks again at once (I1)", () => {
    const none = new Float32Array(0);
    const frame = (tick: number, ticksStepped: number): Frame => ({
      tick,
      drones: none,
      vehicles: none,
      fleet: none,
      tracks: none,
      links: none,
      events: [],
      stats: { stepMs: 0, ticksStepped, droneMessages: 0, preview: false, at: 0, horizon: tick },
    });
    useStore.setState({ curr: null, prev: null, selection: { kind: 'drone', id: 4 }, seeks: 0 });
    const s = useStore.getState();
    s.receiveFrame(frame(3100, 1), 0);
    const before = selectionWatch();
    s.receiveFrame(frame(3101, 1), 100);
    expect(selectionWatch()).toEqual(before);
    s.receiveFrame(frame(1000, 0), 200);
    expect(selectionWatch()).not.toEqual(before);
  });

  test('a failed query is dropped and the next poll asks again', async () => {
    let fail = true;
    const asked: number[] = [];
    const transport = {
      query: (_kind: QueryKind, id: number) => {
        asked.push(id);
        return fail ? Promise.reject(new Error('no simulation is loaded')) : Promise.resolve({ id });
      },
    };
    const got: unknown[] = [];
    const poller = new QueryPoller('drone', { subject: () => 5, deliver: (r) => got.push(r) }, () => transport as never);
    poller.poll();
    await settle();
    fail = false;
    poller.poll();
    await settle();
    expect(asked).toEqual([5, 5]);
    expect(got).toEqual([{ id: 5 }]);
  });
});
