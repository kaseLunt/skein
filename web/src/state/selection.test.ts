import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { focusAlpha, newFocus, trackRelated, updateFocus } from '../scene/focus';
import { newFrameCache } from '../scene/frameCache';
import { marks } from '../scene/marks';
import { DIM } from '../scene/palette';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from '../scene/Symbols';
import { cellOf } from '../scene/symbolGeometry';
import { SymbolWriter } from '../scene/symbolWriter';
import { type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SimEvent, TerrainHeader } from '../transport/types';
import { trackCard } from '../ui/trackCard';
import { followSelection } from './renames';
import { type TrackSelection, selectedTrackRow, shownSelection, showsTrack } from './selection';
import type { Lens } from './store';

/*
 * Cut Off seed 1's timeline, as `skein export-run` measures it: D1·#13 enters the operator picture as T006 at tick 760 and
 * is dropped at 3,299, its number retired; D25·#5 enters as T014 at 3,966, and at 4,204 T014 takes the lower reported
 * identity D1·#13, T006's, carrying number 14. Numbers are never reused; identities are. T003 (D5·#2) stands in every
 * frame, a track no selection here names.
 */
const id = (origin: number, seq: number) => ({ origin, seq });
const log: SimEvent[] = [
  { tick: 760, kind: { TrackConfirmed: { track: id(1, 13), number: 6 } } },
  { tick: 3299, kind: { TrackDropped: { track: id(1, 13), number: 6, last_measured: { e: 200, n: 0, tick: 2998 }, neighbor: null } } },
  { tick: 3966, kind: { TrackConfirmed: { track: id(25, 5), number: 14 } } },
  { tick: 4204, kind: { TrackRenamed: { old: id(25, 5), new: id(1, 13), number: 14, retired: null } } },
];

/** The operator picture at `tick`: each row's identity, station number and easting, in identity order, fresh and of one slot. */
function frameAt(tick: number, rows: [origin: number, seq: number, number: number, e: number][]): Frame {
  const tracks = new Float32Array(rows.length * TRACK_STRIDE);
  rows.forEach(([origin, seq, number, e], i) => {
    Object.assign(tracks, { [i * TRACK_STRIDE + TRACK.origin]: origin, [i * TRACK_STRIDE + TRACK.seq]: seq, [i * TRACK_STRIDE + TRACK.number]: number, [i * TRACK_STRIDE + TRACK.e]: e });
    tracks[i * TRACK_STRIDE + TRACK.age] = 1;
    tracks[i * TRACK_STRIDE + TRACK.slots] = 1;
    tracks[i * TRACK_STRIDE + TRACK.cee] = 16;
    tracks[i * TRACK_STRIDE + TRACK.cnn] = 9;
  });
  const none = new Float32Array(0);
  return { tick, drones: none, vehicles: none, fleet: none, tracks, links: none, contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: tick } };
}

// T+03:20, T+06:00 (OD26's scene), T+06:50 (inside [3966, 4204)) and T+09:15 (the head the steps start from).
const before = frameAt(2000, [[1, 13, 6, 200], [5, 2, 3, 100]]);
const cut = frameAt(3600, [[5, 2, 3, 100]]);
const between = frameAt(4100, [[5, 2, 3, 100], [25, 5, 14, 300]]);
const head = frameAt(5550, [[1, 13, 14, 400], [5, 2, 3, 100]]);

/** T014 as `select` pins it at the head (its identity D1·#13 there), and T006 as it pins it at T+03:20 (the same identity). */
const T014: TrackSelection = { kind: 'track', origin: 1, seq: 13, number: 14 };
const T006: TrackSelection = { kind: 'track', origin: 1, seq: 13, number: 6 };

const rows = (f: Frame) => f.tracks.length / TRACK_STRIDE;

describe('a track selection is the operator track it was made on, by its station number (F38; Cut Off seed 1)', () => {
  test('the one rule: T014 shows as nothing at T+06:00, as D25·#5 in [3966, 4204), as nothing before 3,299 though D1·#13 is T006 there, and as itself at the head', () => {
    expect([before, cut, between, head].map((f) => shownSelection(T014, f.tracks, false))).toEqual([null, null, { kind: 'track', origin: 25, seq: 5, number: 14 }, T014]);
    // At the head it is the selection itself: nothing is allocated where the identity is its own.
    expect(shownSelection(T014, head.tracks, false)).toBe(T014);
    expect([selectedTrackRow(T014, between.tracks, rows(between), false), selectedTrackRow(T014, before.tracks, rows(before), false)]).toEqual([1, -1]);
    // The identity alone never makes the match: D1·#13 holding number 6 is not T014, D25·#5 holding 14 is.
    expect([showsTrack(T014, 1, 13, 6, false), showsTrack(T014, 25, 5, 14, false)]).toEqual([false, true]);
    // T006 shows only while number 6 is in the picture: never as T014, which holds its identity at the head.
    expect([before, cut, between, head].map((f) => shownSelection(T006, f.tracks, false))).toEqual([T006, null, null, null]);
  });

  test("a numberless selection (a drone's own track) and every selection under View as go by the identity, as they always did", () => {
    const own: TrackSelection = { kind: 'track', origin: 1, seq: 13 };
    expect([before, cut, head].map((f) => shownSelection(own, f.tracks, false))).toEqual([own, own, own]);
    expect([selectedTrackRow(own, before.tracks, rows(before), false), selectedTrackRow(own, head.tracks, rows(head), false)]).toEqual([0, 0]);
    // Under View as the tracks are the drone's own, by its own identities: T014 there is D1·#13.
    expect([before, between, head].map((f) => shownSelection(T014, f.tracks, true))).toEqual([T014, T014, T014]);
    expect(selectedTrackRow(T014, before.tracks, rows(before), true)).toBe(0);
    // A drone is a drone.
    const drone = { kind: 'drone' as const, id: 36 };
    expect(shownSelection(drone, head.tracks, false)).toBe(drone);
  });

  test('the card names the number selected at every tick and never another track: T014 not in the picture at T+06:00 and before 3,299, T014 as D25·#5 in [3966, 4204), T014 at the head; T006 not in the picture at the head', () => {
    const terrain = { header: { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader };
    const session = { tickHz: 10, scenario: { ground_station: { e: 0, n: 0 } }, terrain };
    const card = (sel: TrackSelection, curr: Frame, lens: Lens = 'truth') => trackCard(sel, { lens, viewDrone: null, viewResult: null, curr, events: log.filter((e) => e.tick <= curr.tick), coordFormat: 'mgrs', info: null }, session);
    const origin = (c: ReturnType<typeof card>) => c.facts.find((f) => f.label === 'Origin')?.value ?? null;
    const gone = { found: false, name: 'T014', summary: 'Not in the operator picture at the time shown.' };
    for (const f of [cut, before]) expect(card(T014, f)).toMatchObject(gone);
    expect([card(T014, between).found, card(T014, between).name, origin(card(T014, between))]).toEqual([true, 'T014', 'origin D25 · #5']);
    expect([card(T014, head).found, card(T014, head).name, origin(card(T014, head))]).toEqual([true, 'T014', 'origin D1 · #13']);
    // In the Picture lens as in Truth: Truth adds the evaluator's fact, and follows no vehicle.
    expect(card(T014, cut, 'picture')).toMatchObject(gone);
    expect(card(T006, head)).toMatchObject({ found: false, name: 'T006', summary: 'Not in the operator picture at the time shown.' });
    expect([card(T006, before).found, card(T006, before).name]).toEqual([true, 'T006']);
  });

  test('the ring and the focus follow the same rule: T014 in [3966, 4204) is ringed where D25·#5 stands; before 3,299 nothing is ringed, and T006 dims with the rest', () => {
    const cam = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
    cam.position.set(0, 1000, 0);
    cam.up.set(0, 0, -1);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const draw = (frame: Frame) => {
      const c = newFrameCache();
      c.trackCount = rows(frame);
      c.tracks.set(frame.tracks);
      const f = newFocus();
      updateFocus(f, T014, c.links, c.tracks, c.trackCount, false);
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(cam, 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, f);
      const n = w.finish();
      const rings = Array.from({ length: n }, (_, i) => i).filter((i) => w.cell.getX(i) === cellOf('selection'));
      return { f, rings: rings.map((i) => w.anchor.getX(i)) };
    };
    const inside = draw(between);
    expect(inside.f.shown).toEqual({ kind: 'track', origin: 25, seq: 5, number: 14 });
    expect([trackRelated(inside.f, 25, 5), trackRelated(inside.f, 5, 2)]).toEqual([true, false]);
    expect(inside.rings).toEqual([300]);
    const earlier = draw(before);
    expect([earlier.f.shown, earlier.rings]).toEqual([null, []]);
    // Selected, so the rest dims, T006 (D1·#13) among it: the identity it shares with T014's head relates to nothing.
    expect([trackRelated(earlier.f, 1, 13), focusAlpha(earlier.f, trackRelated(earlier.f, 1, 13))]).toEqual([false, DIM]);
  });

  test('followed forward: T006 stays T006 over its drop and the rename that hands its identity to T014; T014 selected as D25·#5 follows its rename; a merge moves a retired number to the survivor; a numberless selection follows its identity', () => {
    expect(followSelection(log, T006, 2000, 7200)).toBe(T006);
    expect(followSelection(log, { kind: 'track', origin: 25, seq: 5, number: 14 }, 4100, 5550)).toEqual(T014);
    expect(followSelection(log, { kind: 'track', origin: 25, seq: 5 }, 4100, 5550)).toEqual({ kind: 'track', origin: 1, seq: 13 });
    // Never backward: nothing lies after 5,550 up to 4,100.
    const atHead = { kind: 'track' as const, origin: 1, seq: 13, number: 14 };
    expect(followSelection(log, atHead, 5550, 4100)).toBe(atHead);
    // T020 (D7·#1) merges into T012 (D3·#4), which keeps the smaller number and its identity; then the other way round,
    // D3·#4 giving way to D7·#1 under number 12.
    const merge = (old: [number, number], next: [number, number]): SimEvent[] => [{ tick: 500, kind: { TrackRenamed: { old: id(...old), new: id(...next), number: 12, retired: 20 } } }];
    const t012: TrackSelection = { kind: 'track', origin: 3, seq: 4, number: 12 };
    expect(followSelection(merge([7, 1], [3, 4]), { kind: 'track', origin: 7, seq: 1, number: 20 }, 400, 600)).toEqual(t012);
    expect(followSelection(merge([7, 1], [3, 4]), t012, 400, 600)).toBe(t012);
    expect(followSelection(merge([3, 4], [7, 1]), t012, 400, 600)).toEqual({ kind: 'track', origin: 7, seq: 1, number: 12 });
    expect(followSelection(merge([3, 4], [7, 1]), { kind: 'track', origin: 7, seq: 1, number: 20 }, 400, 600)).toEqual({ kind: 'track', origin: 7, seq: 1, number: 12 });
    // A merge followed forward is never undone: asked from after it back to before it, T012 stays T012.
    expect(followSelection(merge([7, 1], [3, 4]), t012, 600, 400)).toBe(t012);
  });
});
