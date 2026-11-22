import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test } from 'vitest';
import { useStore } from '../state/store';
import { ACTIVITY_CODE, DRONE, DRONE_STRIDE, type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { type HudFigures, type MeshForm, MeshContent, readFigures, selectNextUnheld } from './Hud';
import { AttentionIcon, MeshIcon } from './icons';
import { newMessageHistory } from './hudMath';

/** A frame at 3,100 whose operator picture holds tracks (2, 1) and (4, 0), neither held. */
function unheldFrame(): Frame {
  const tracks = new Float32Array(2 * TRACK_STRIDE);
  [
    [2, 1],
    [4, 0],
  ].forEach(([origin, seq], i) => {
    tracks[i * TRACK_STRIDE + TRACK.origin] = origin;
    tracks[i * TRACK_STRIDE + TRACK.seq] = seq;
    tracks[i * TRACK_STRIDE + TRACK.slots] = 1;
  });
  const none = new Float32Array(0);
  return { tick: 3100, drones: none, vehicles: none, fleet: none, tracks, links: none, contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: 3100 } };
}

describe('a click on the short custody figure', () => {
  beforeEach(() => {
    useStore.setState({ curr: unheldFrame(), prev: null, selection: null, lens: 'picture', viewDrone: null, viewResult: null, drawing: false });
  });

  test('selects the next unheld track, cycling', () => {
    selectNextUnheld();
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 2, seq: 1 });
    selectNextUnheld();
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 4, seq: 0 });
  });

  test("steps on from the track holding the selected track's station number at the tick shown, not from the identity it was selected under (F38)", () => {
    // Three unheld tracks: T003 (2, 1), T014 as D25·#5 and T020 (30, 1). T014 was selected as D1·#13, in no picture here.
    const f = unheldFrame();
    const tracks = new Float32Array(3 * TRACK_STRIDE);
    [
      [2, 1, 3],
      [25, 5, 14],
      [30, 1, 20],
    ].forEach(([origin, seq, number], i) => {
      tracks[i * TRACK_STRIDE + TRACK.origin] = origin;
      tracks[i * TRACK_STRIDE + TRACK.seq] = seq;
      tracks[i * TRACK_STRIDE + TRACK.number] = number;
      tracks[i * TRACK_STRIDE + TRACK.slots] = 1;
    });
    useStore.setState({ curr: { ...f, tracks }, selection: { kind: 'track', origin: 1, seq: 13, number: 14 } });
    selectNextUnheld();
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 30, seq: 1, number: 20 });
  });

  test('under View as, shows the operator picture, where the track it selects is drawn (M5)', () => {
    useStore.setState({ selection: { kind: 'drone', id: 3 }, lens: 'view', viewDrone: 3 });
    selectNextUnheld();
    const s = useStore.getState();
    expect([s.lens, s.viewDrone, s.selection]).toEqual(['picture', null, { kind: 'track', origin: 2, seq: 1 }]);
  });

  test('in Truth, where the figure counts vehicles, selects nothing', () => {
    useStore.setState({ lens: 'truth' });
    selectNextUnheld();
    expect([useStore.getState().lens, useStore.getState().selection]).toEqual(['truth', null]);
  });
});

test("the fleet bar's counts are the station's: each heard drone's last-heard activity, never the drone layer's truth (U11; M2a Task 5)", () => {
  // Three drones, every one in custody by the drone layer (truth); the station has heard D1 searching and D2 handing over,
  // and never D3, which is in no segment.
  const { Custody, Handover, Search } = ACTIVITY_CODE;
  const drones = new Float32Array(3 * DRONE_STRIDE).map((_, i) => (i % DRONE_STRIDE === DRONE.activity ? Custody : 0));
  const contact = new Float32Array([1, 0, Search, -1, -1, 0, 0, 0, 2, 0, Handover, -1, -1, 2, 0, 0]);
  useStore.setState({ curr: { ...unheldFrame(), drones, contact }, session: { drones: 3, tickHz: 10 } as SessionInfo });
  const f = readFigures(newMessageHistory(), 0);
  expect([f.custody, f.handover, f.search, f.idle]).toEqual([0, 1, 1, 0]);
});

// Task 5 review m-2: one clock, checked without timing. The strip's `T+`, its DTG and the DTG's tooltip take the one
// identifier `useClockTick()` returns, in the same render: a DTG fed by the store's frame tick, its own sampler or any
// other time source names another identifier here and fails, whatever the frames' pace.
test('one clock: the tick useClockTick returns is the one T+, the DTG and its tooltip read (ruling 5; M1.5a C1)', () => {
  const source = readFileSync(new URL('./Hud.tsx', import.meta.url), 'utf8');
  const hud = source.slice(source.indexOf('export function Hud()'));
  const clocks = [...hud.matchAll(/const (\w+) = useClockTick\(\);/g)].map((m) => m[1]);
  expect(clocks).toHaveLength(1);
  const reads = (call: RegExp) => [...hud.matchAll(call)].map((m) => m[1]);
  expect({
    clock: reads(/\bformatClock\((\w+), /g),
    dtg: reads(/\bdtg\(epochMs, (\w+), /g),
    title: reads(/\bdtgTitle\(epochMs, (\w+), /g),
  }).toEqual({ clock: clocks, dtg: clocks, title: clocks });
});

test("the Mesh readout is the operator's in every lens: the engine frame's MESH row and CONTACT, never the display frame's, whose MESH row is zeros under View as (Lenses; M2a Task 8)", () => {
  // 46 of 50 heard, one group out, the longest silent 42 s, so amber; a CONTACT row for every drone but the last four.
  const contact = new Float32Array(Array.from({ length: 46 }, (_, i) => [i + 1, 0, 2, -1, -1, 0, 0, 0]).flat());
  const mesh = new Float32Array([46, 50, 1, 42, 90]);
  const want = {
    meshText: 'Mesh 46/50 · 1 group out',
    meshCompact: 'Mesh 46/50',
    meshTitle: '46 of 50 drones heard · 1 group out of contact · longest silent 0:42 · never heard: D47, D48, D49, D50',
    meshAttention: true,
    meshGroups: 1,
  };
  for (const lens of ['picture', 'truth', 'view'] as const) {
    useStore.setState({ curr: { ...unheldFrame(), contact, mesh }, session: { drones: 50, tickHz: 10 } as SessionInfo, lens, viewDrone: lens === 'view' ? 3 : null });
    expect(readFigures(newMessageHistory(), 0), lens).toMatchObject(want);
  }
  // Before a frame carries a MESH row, nothing: the strip leaves the readout out.
  useStore.setState({ curr: unheldFrame(), lens: 'picture', viewDrone: null });
  expect(readFigures(newMessageHistory(), 0)).toMatchObject({ meshText: '', meshCompact: '', meshTitle: '', meshAttention: false, meshGroups: 0 });
});

// Read in the source, as the clock's one identifier is: the strip renders in no test of its own here.
test('the Mesh readout is a button that opens the Drones list and keeps it open, as the bell opens Alerts; in the form R2 gives it, no fixed part; its tooltip the readout\'s title; its icon form named by its words (M2a Task 8)', () => {
  const source = readFileSync(new URL('./Hud.tsx', import.meta.url), 'utf8');
  const at = source.indexOf('data-testid="mesh"');
  const button = source.slice(source.lastIndexOf('<button', at), source.indexOf('<MeshContent', at));
  expect(button).toMatch(/onClick=\{\(\) => openPanel\('drones'\)\}/);
  expect(button).toMatch(/data-form=\{mesh\}/);
  // The tooltip is the title's fuller words (heard over N, the groups out, the longest silent, the never heard), not the
  // readout's own text (Task 8 review m-1).
  expect(button).toMatch(/title=\{f\.meshTitle\}/);
  expect(button).toMatch(/aria-label=\{mesh === 'icon' \? f\.meshText : undefined\}/);
  expect(button).not.toMatch(/data-strip=/);
  expect(source).toMatch(/const mesh = crowding\?\.mesh \?\? 'full';/);
  // The button and its measuring twins draw one markup, `MeshContent`, each in its form.
  expect(source).toMatch(/<MeshContent form=\{mesh\} f=\{f\} \/>/);
  expect(source).toMatch(/<MeshContent form=\{form\} f=\{f\} \/>/);
});

// Rendered, as `icons.test.ts` renders the icons: each form's markup from the figures (Task 8 review m-1).
test('the Mesh readout in each form: the icon form the mesh glyph and the groups out, none at 0; the words with the attention triangle before them while amber, and without it otherwise (R2; U9)', () => {
  const figures = (groups: number, attention: boolean): HudFigures => ({
    ...readFigures(newMessageHistory(), 0),
    meshText: groups === 1 ? 'Mesh 46/50 · 1 group out' : `Mesh 46/50 · ${groups} groups out`,
    meshCompact: 'Mesh 46/50',
    meshTitle: 'the tooltip',
    meshAttention: attention,
    meshGroups: groups,
  });
  const draw = (form: MeshForm, f: HudFigures) => renderToStaticMarkup(createElement(MeshContent, { form, f }));
  const [glyph, triangle] = [renderToStaticMarkup(createElement(MeshIcon)), renderToStaticMarkup(createElement(AttentionIcon))];
  expect(draw('icon', figures(1, true))).toBe(`${glyph}<span>1</span>`);
  expect(draw('icon', figures(12, false))).toBe(`${glyph}<span>12</span>`);
  expect(draw('icon', figures(0, true))).toBe(glyph);
  expect(draw('full', figures(1, true))).toBe(`${triangle}<span>Mesh 46/50 · 1 group out</span>`);
  expect(draw('compact', figures(1, true))).toBe(`${triangle}<span>Mesh 46/50</span>`);
  expect(draw('full', figures(2, false))).toBe('<span>Mesh 46/50 · 2 groups out</span>');
  expect(draw('compact', figures(2, false))).toBe('<span>Mesh 46/50</span>');
  // The tooltip's words are the button's, never drawn in any form.
  for (const form of ['full', 'compact', 'icon'] as const) expect(draw(form, figures(1, true))).not.toContain('the tooltip');
});
