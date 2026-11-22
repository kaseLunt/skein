import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { useGuide } from '../guide/state';
import { flight } from '../scene/CameraRig';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { Frame } from '../transport/frame';
import { trackPriorityInput } from '../transport/inputs';
import type { OperatorInput, SessionInfo, SimEvent, SimTransport } from '../transport/types';
import { KEY_PLAN, type Modality, focusMoved, keyWent, keyupPrevented, pointerWent, pressesSpace, routeKey, shortcutFor, shortcuts, typing } from './keys';
import { openPanel, togglePanel } from './ToolRail';

const press = (key: string) => shortcuts().find((k) => k.key === key)!.run();

/** A frame at `tick` whose operator picture holds track (4, 7), HIGH or not. */
function frameWith(tick: number, high: boolean): Frame {
  const tracks = new Float32Array(TRACK_STRIDE);
  tracks[TRACK.origin] = 4;
  tracks[TRACK.seq] = 7;
  tracks[TRACK.high] = high ? 1 : 0;
  tracks[TRACK.slots] = high ? 2 : 1;
  const none = new Float32Array(0);
  return { tick, drones: none, vehicles: none, fleet: none, tracks, links: none, contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: tick } };
}

describe('the operator input keys (spec §7.5)', () => {
  beforeEach(() => {
    useStore.setState({ curr: null, prev: null, events: [], selection: null, pending: [], drawing: false, tool: 'select', viewMode: 'map', keysOpen: false, toast: null });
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
    // A track the picture no longer holds at this tick: nothing sent, and the notice names it, by its own identity while
    // the log has numbered it nothing.
    useStore.setState({ selection: { kind: 'track', origin: 9, seq: 9 }, toast: null });
    press('h');
    expect(send).toHaveBeenCalledTimes(2);
    // In the operator's words: the time shown, not a tick (#10).
    expect(useStore.getState().toast).toBe('High priority refused: D9·#9 is not in the operator picture at the time shown');
    // Once the log has given it a station number, by that number (F38).
    const confirmed: SimEvent = { tick: 3000, kind: { TrackConfirmed: { track: { origin: 9, seq: 9 }, number: 9 } } };
    useStore.setState({ events: [confirmed], toast: null });
    press('h');
    expect(send).toHaveBeenCalledTimes(2);
    expect(useStore.getState().toast).toBe('High priority refused: T009 is not in the operator picture at the time shown');
  });

  test("H sends for the track holding the selected track's station number at the tick shown, under the identity it holds then; where the picture holds none, it refuses and names that number, sending nothing for the track that shares the identity (F38; Cut Off seed 1's T014)", async () => {
    /** A frame at `tick` whose operator picture holds these tracks, each (origin, seq, station number), none HIGH. */
    const numbered = (tick: number, rows: [number, number, number][]): Frame => {
      const f = frameWith(tick, false);
      const tracks = new Float32Array(rows.length * TRACK_STRIDE);
      rows.forEach(([origin, seq, number], i) => {
        tracks[i * TRACK_STRIDE + TRACK.origin] = origin;
        tracks[i * TRACK_STRIDE + TRACK.seq] = seq;
        tracks[i * TRACK_STRIDE + TRACK.number] = number;
        tracks[i * TRACK_STRIDE + TRACK.slots] = 1;
      });
      return { ...f, tracks };
    };
    const send = vi.fn<(input: OperatorInput) => Promise<number>>(() => Promise.resolve(4101));
    // T014 selected at the head as D1·#13; at T+06:50 it is D25·#5.
    useStore.setState({ transport: { send } as unknown as SimTransport, curr: numbered(4100, [[5, 2, 3], [25, 5, 14]]), selection: { kind: 'track', origin: 1, seq: 13, number: 14 } });
    press('h');
    await Promise.resolve();
    expect(send.mock.calls).toEqual([[trackPriorityInput({ origin: 25, seq: 5 }, true)]]);
    // At T+03:20 D1·#13 is T006, and T014 is in no picture.
    useStore.setState({ pending: [], curr: numbered(2000, [[1, 13, 6], [5, 2, 3]]), toast: null });
    press('h');
    expect(send).toHaveBeenCalledTimes(1);
    expect(useStore.getState().toast).toBe('High priority refused: T014 is not in the operator picture at the time shown');
  });

  test('/ opens the Tracks list for its search; Esc clears the search before the selection (design §5)', () => {
    useStore.setState({ listPanel: null, listQuery: '', selection: null });
    press('/');
    expect(useStore.getState().listPanel).toBe('tracks');
    useStore.setState({ listQuery: 'T03', selection: { kind: 'drone', id: 3 } });
    press('escape');
    expect([useStore.getState().listQuery, useStore.getState().selection]).toEqual(['', { kind: 'drone', id: 3 }]);
    press('escape');
    expect(useStore.getState().selection).toBeNull();
    // The Alerts panel has no search: `/` opens Tracks for its own (M1.5c Task 7).
    useStore.setState({ listPanel: 'alerts', listQuery: '' });
    press('/');
    expect(useStore.getState().listPanel).toBe('tracks');
  });

  test("at the laptop's size a card in the list slot hides the list: Esc closes the card first, and the search waits for the list (design §3.2, §5)", () => {
    vi.stubGlobal('window', { innerWidth: 1366 });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    useStore.setState({ listPanel: 'tracks', listQuery: 'T03', selection: { kind: 'drone', id: 3 } });
    press('escape');
    expect([useStore.getState().listQuery, useStore.getState().selection]).toEqual(['T03', null]);
    // Esc closed the card: the focus goes back to its row (F3, R10).
    expect(useStore.getState().returnTo).toBe('drone:3');
    useStore.setState({ returnTo: null });
    // The list is back in the slot, its search with it: now Esc clears the search.
    press('escape');
    expect(useStore.getState().listQuery).toBe('');
    // `/` gives the slot back to the list for its search: a plain deselect, which hands no focus back (M11).
    useStore.setState({ selection: { kind: 'track', origin: 4, seq: 7 } });
    press('/');
    expect([useStore.getState().selection, useStore.getState().returnTo]).toEqual([null, null]);
  });

  test("H under View as says why it sends nothing: an operator input goes from the operator picture, not from a drone's own record (design §5)", () => {
    const send = vi.fn<(input: OperatorInput) => Promise<number>>(() => Promise.resolve(3101));
    useStore.setState({ transport: { send } as unknown as SimTransport, curr: frameWith(3100, false), selection: { kind: 'track', origin: 4, seq: 7 }, lens: 'view', viewDrone: 3 });
    press('h');
    expect(send).not.toHaveBeenCalled();
    expect([useStore.getState().toast, useStore.getState().lens]).toEqual(['High priority is set from the operator picture: press 1 to return to it', 'view']);
  });

  test('the rail and N toggle a panel; the bell, an entry and the jumps open it and never collapse it (P38)', () => {
    useStore.setState({ listPanel: 'tracks', listQuery: '', selection: null });
    onTestFinished(() => useStore.setState({ listPanel: 'tracks', listQuery: '' }));
    openPanel('alerts');
    openPanel('alerts');
    expect(useStore.getState().listPanel).toBe('alerts');
    press('n');
    expect(useStore.getState().listPanel).toBeNull();
    press('n');
    togglePanel('tracks');
    expect(useStore.getState().listPanel).toBe('tracks');
    // Opening the panel that is open keeps its search: `setListPanel` would clear it.
    useStore.setState({ listQuery: 'T03' });
    openPanel('tracks');
    expect(useStore.getState().listQuery).toBe('T03');
  });

  test('3 with no drone selected says why rather than doing nothing (M11)', () => {
    press('3');
    expect([useStore.getState().lens, useStore.getState().toast]).toEqual(['picture', 'View as needs a selected drone: select one first']);
  });
});

describe('the event keys say where they land, in the timeline, not over the stage (C6)', () => {
  const events: SimEvent[] = [{ tick: 400, kind: { Custody: { drone: 12, track: { origin: 3, seq: 0 }, from: 3, number: 3 } } }];
  beforeEach(() => {
    const session = { tickHz: 10, durationTicks: 12_000 } as unknown as SessionInfo;
    useStore.setState({ session, transport: null, curr: frameWith(100, false), seekTo: null, seekSince: null, events, horizon: 1000, toast: null, jumpNote: null });
  });
  afterEach(() => useStore.setState({ session: null, seekTo: null, seekSince: null }));

  test('] jumps to the next event and says what it landed on in the jump line; the stage notice stays clear', () => {
    press(']');
    expect(useStore.getState().seekTo).toBe(400);
    expect(useStore.getState().jumpNote).toBe('Jumped to T+00:40 · D3 → D12 · T003');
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

describe('every key means one thing (design §5, F36)', () => {
  test('each key is bound once, and none is one a later slice or milestone has claimed', () => {
    const keys = shortcuts().map((s) => s.key);
    expect(keys.length).toBe(new Set(keys).size);
    expect(keys.filter((k) => k in KEY_PLAN)).toEqual([]);
    for (const k of ['a', 'd']) expect(KEY_PLAN[k], k).toMatch(/^M[23]: /);
  });

  test('B is bound once, to Relief or Imagery, which it switches through the store; the plan no longer reserves it (design §4.4 F14, §5; M1.5d Task 3)', () => {
    expect(shortcuts().filter((k) => k.key === 'b').map((k) => k.label)).toEqual(['Relief or Imagery']);
    expect('b' in KEY_PLAN).toBe(false);
    const setBasemap = vi.fn();
    const real = useStore.getState().setBasemap;
    useStore.setState({ setBasemap, basemap: 'relief' });
    onTestFinished(() => useStore.setState({ setBasemap: real, basemap: 'relief' }));
    shortcutFor('B', false)!.run();
    useStore.setState({ basemap: 'imagery' });
    shortcutFor('b', false)!.run();
    expect(setBasemap.mock.calls).toEqual([['imagery'], ['relief']]);
    // With the keys list open it does nothing: a modal dialog.
    expect(shortcutFor('b', true)).toBeUndefined();
  });

  test('C is bound once, to the Comms layer, which it toggles through the store; the plan no longer reserves it (M2 §9; M2a Task 11)', () => {
    expect(shortcuts().filter((k) => k.key === 'c').map((k) => k.label)).toEqual(['The Comms layer: links known in this lens']);
    expect('c' in KEY_PLAN).toBe(false);
    const toggleLayer = vi.fn();
    const real = useStore.getState().toggleLayer;
    useStore.setState({ toggleLayer });
    onTestFinished(() => useStore.setState({ toggleLayer: real }));
    shortcutFor('C', false)!.run();
    shortcutFor('c', false)!.run();
    expect(toggleLayer.mock.calls).toEqual([['comms'], ['comms']]);
    // With the keys list open it does nothing: a modal dialog.
    expect(shortcutFor('c', true)).toBeUndefined();
  });

  test('N is bound once, to the Alerts panel, and the plan no longer reserves it (design §5; M1.5c Task 7)', () => {
    expect(shortcuts().filter((k) => k.key === 'n').map((k) => k.label)).toEqual(['The Alerts panel']);
    expect('n' in KEY_PLAN).toBe(false);
    useStore.setState({ listPanel: 'tracks', listQuery: '', selection: null });
    onTestFinished(() => useStore.setState({ listPanel: 'tracks' }));
    shortcutFor('N', false)!.run();
    expect(useStore.getState().listPanel).toBe('alerts');
  });

  test('O is bound once, to the Orders panel, which it toggles as its rail button does; the plan no longer reserves it, and the keys list holds it back (design §5; M1.5c Task 9)', () => {
    expect(shortcuts().filter((k) => k.key === 'o').map((k) => k.label)).toEqual(['The Orders panel']);
    expect('o' in KEY_PLAN).toBe(false);
    useStore.setState({ listPanel: 'tracks', listQuery: 'T03', selection: null });
    onTestFinished(() => useStore.setState({ listPanel: 'tracks', listQuery: '' }));
    shortcutFor('O', false)!.run();
    // A new panel starts with no search (`setListPanel`).
    expect([useStore.getState().listPanel, useStore.getState().listQuery]).toEqual(['orders', '']);
    shortcutFor('o', false)!.run();
    expect(useStore.getState().listPanel).toBeNull();
    // With the keys list open it does nothing: a modal dialog.
    expect(shortcutFor('o', true)).toBeUndefined();
  });

  test('L is bound once, to the Layers panel, which it toggles as its rail button does; the plan keeps only the keys still to come: x, a and d (design §4.11, §5; M1.5c Task 13)', () => {
    expect(shortcuts().filter((k) => k.key === 'l').map((k) => k.label)).toEqual(['The Layers panel: the legend']);
    expect(Object.keys(KEY_PLAN).sort()).toEqual(['a', 'd']);
    useStore.setState({ listPanel: 'tracks', listQuery: 'T03', selection: null });
    onTestFinished(() => useStore.setState({ listPanel: 'tracks', listQuery: '' }));
    shortcutFor('L', false)!.run();
    expect([useStore.getState().listPanel, useStore.getState().listQuery]).toEqual(['layers', '']);
    shortcutFor('l', false)!.run();
    expect(useStore.getState().listPanel).toBeNull();
    // With the keys list open it does nothing: a modal dialog.
    expect(shortcutFor('l', true)).toBeUndefined();
  });

  test('F centers on the selection, or fits the exercise area with nothing selected (F35)', () => {
    onTestFinished(() => {
      flight.asked = null;
    });
    // The station hears D3 (its CONTACT row): a drone with a position to center on.
    useStore.setState({ selection: null, lens: 'picture', curr: { ...frameWith(100, false), contact: new Float32Array([3, 0, 2, -1, -1, 0, 0, 0]) } });
    press('f');
    expect(flight.asked).toEqual({ kind: 'fit' });
    useStore.setState({ selection: { kind: 'drone', id: 3 } });
    press('f');
    expect(flight.asked).toEqual({ kind: 'selection' });
  });

  test('F on a drone the station never heard says it has no position and flies nowhere; under View as it centers (OD28)', () => {
    onTestFinished(() => {
      flight.asked = null;
      useStore.setState({ lens: 'picture', viewDrone: null, toast: null });
    });
    flight.asked = null;
    // CONTACT holds D3 alone: D4 has no row, so the station never heard it.
    useStore.setState({ selection: { kind: 'drone', id: 4 }, lens: 'picture', toast: null, curr: { ...frameWith(100, false), contact: new Float32Array([3, 0, 2, -1, -1, 0, 0, 0]) } });
    press('f');
    expect([useStore.getState().toast, flight.asked]).toEqual(['D4: no position reported', null]);
    // Under View as the viewed drone knows itself: its own record has a position.
    useStore.setState({ lens: 'view', viewDrone: 4, toast: null });
    press('f');
    expect([useStore.getState().toast, flight.asked]).toEqual([null, { kind: 'selection' }]);
  });

  test("every key a control's title names is bound", () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const named = new Set<string>();
    for (const dir of ['ui', 'scene']) {
      for (const file of readdirSync(join(src, dir)).filter((f) => f.endsWith('.tsx'))) {
        // A key named at the end of a title, `(W)'`, or before its next part, `(,) · …`: never a call's `(e) =>`.
        for (const [, k] of readFileSync(join(src, dir, file), 'utf8').matchAll(/\((Space|Esc|[^\s()])\)(?=['"]| · )/g)) named.add(k === 'Space' ? ' ' : k === 'Esc' ? 'escape' : k.toLowerCase());
      }
    }
    expect(named.size).toBeGreaterThan(8);
    const bound = new Set(shortcuts().map((s) => s.key));
    expect([...named].filter((k) => !bound.has(k))).toEqual([]);
  });

  test('with the keys list open only ? and Esc act: it is a modal dialog', () => {
    expect([shortcutFor('m', true), shortcutFor(' ', true)]).toEqual([undefined, undefined]);
    expect([shortcutFor('?', true)?.key, shortcutFor('Escape', true)?.key, shortcutFor('M', false)?.key]).toEqual(['?', 'escape', 'm']);
  });

  test('G is bound once, to the guide, whose card it shows and collapses as the rail’s Guide button does; no plan reserves it, and the keys list holds it back (docs/specs/2026-11-20-guide-and-tour.md)', () => {
    useGuide.setState({ step: null, open: false, closing: false, about: false });
    onTestFinished(() => useGuide.setState({ step: null, open: false, closing: false, about: false }));
    expect(shortcuts().filter((k) => k.key === 'g').map((k) => k.label)).toEqual(['The guide: the welcome or the tour']);
    expect('g' in KEY_PLAN).toBe(false);
    shortcutFor('G', false)!.run();
    expect(useGuide.getState().open).toBe(true);
    shortcutFor('g', false)!.run();
    expect(useGuide.getState().open).toBe(false);
    // With the keys list open it does nothing: a modal dialog.
    expect(shortcutFor('g', true)).toBeUndefined();
  });

  test('with About open only Esc acts, and closes it: a modal dialog, as the keys list is', () => {
    useGuide.setState({ step: null, open: true, closing: false, about: true });
    onTestFinished(() => useGuide.setState({ step: null, open: false, closing: false, about: false }));
    expect([shortcutFor('m', false, true), shortcutFor(' ', false, true), shortcutFor('g', false, true), shortcutFor('?', false, true)]).toEqual([undefined, undefined, undefined, undefined]);
    expect(shortcutFor('Escape', false, true)?.key).toBe('escape');
    // No DOM here: a key on the page itself, which is no text field (`typing`).
    vi.stubGlobal('HTMLElement', class {});
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const key = (k: string) => ({ key: k, target: null, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, repeat: false });
    expect([routeKey(key('2'), false, false, true), routeKey(key('?'), false, false, true)]).toEqual([null, null]);
    // Esc closes About alone: the guide's card under it stays.
    (routeKey(key('Escape'), false, false, true) as { run(): void }).run();
    expect(useGuide.getState()).toMatchObject({ about: false, open: true });
  });

  test('Esc backs out through the guide in order: About, the keys list, a drawing, the guide’s card, then the search and the card', () => {
    useStore.setState({ keysOpen: true, tool: 'draw', drawing: true, listQuery: 'T0', selection: { kind: 'drone', id: 3 }, listPanel: 'tracks' });
    useGuide.setState({ step: 2, open: true, closing: false, about: true });
    onTestFinished(() => {
      useGuide.setState({ step: null, open: false, closing: false, about: false });
      useStore.setState({ keysOpen: false, tool: 'select', drawing: false, listQuery: '', selection: null });
    });
    const state = () => {
      const [s, g] = [useStore.getState(), useGuide.getState()];
      return [g.about, s.keysOpen, s.drawing, g.open, s.listQuery, s.selection !== null];
    };
    const steps: unknown[][] = [];
    for (let i = 0; i < 6; i++) {
      press('escape');
      steps.push(state());
    }
    expect(steps).toEqual([
      [false, true, true, true, 'T0', true],
      [false, false, true, true, 'T0', true],
      [false, false, false, true, 'T0', true],
      [false, false, false, false, 'T0', true],
      [false, false, false, false, '', true],
      [false, false, false, false, '', false],
    ]);
    // Collapsed by Esc, the card is still the tour's: G shows the step again.
    expect(useGuide.getState().step).toBe(2);
  });

  test('with the list closed every M1 key still acts, whatever its case (design §5: every M1 key keeps its action)', () => {
    const m1 = ['m', 'p', 'escape', '1', '2', '3', ' ', '[', ']', ',', '.', 'w', 'h', '?'];
    expect(m1.map((k) => shortcutFor(k === 'escape' ? 'Escape' : k.toUpperCase(), false)?.key)).toEqual(m1);
  });

  test("a select marked data-operator-keys leaves the operator keys acting: the laptop's rates menu has no type-ahead (F36)", () => {
    // No DOM here: the element classes `typing` tells apart, stood in for, on Node's own `EventTarget`.
    class El extends EventTarget {
      isContentEditable = false;
      dataset: Record<string, string> = {};
    }
    class Select extends El {}
    class Input extends El {
      type = 'text';
    }
    vi.stubGlobal('HTMLElement', El);
    vi.stubGlobal('HTMLSelectElement', Select);
    vi.stubGlobal('HTMLInputElement', Input);
    vi.stubGlobal('HTMLTextAreaElement', class extends El {});
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const menu = new Select();
    menu.dataset.operatorKeys = 'true';
    const range = Object.assign(new Input(), { type: 'range' });
    expect([typing(menu), typing(new Select()), typing(new Input()), typing(range), typing(null)]).toEqual([false, true, true, false, false]);
  });

  /** No DOM here: an element stood in for, which matches a selector list by any of its own selectors. */
  class El extends EventTarget {
    readonly selves: string[];
    constructor(...selves: string[]) {
      super();
      this.selves = selves;
    }
    matches(selector: string): boolean {
      return selector.split(/,\s*/).some((s) => this.selves.includes(s));
    }
  }

  test('Space presses a button, a summary or a checkbox the keyboard brought the focus to, and plays nothing; elsewhere it plays and pauses (Task 6 review m-2)', () => {
    vi.stubGlobal('HTMLElement', El);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const controls = ['button', '[role="button"]', 'summary', 'a[href]', 'input[type="checkbox"]'];
    expect(controls.map((k) => pressesSpace(new El(k), true))).toEqual([true, true, true, true, true]);
    // A button the mouse clicked, the slider, the page: Space plays and pauses.
    expect([pressesSpace(new El('button'), false), pressesSpace(new El('input[type="range"]'), true), pressesSpace(new El('body'), true), pressesSpace(null, true)]).toEqual([false, false, false, false]);
    expect(shortcutFor(' ', false)?.label).toBe('Play or pause');
  });

  test("Space's modality is the latest input's: a pointer press on the control that holds the focus gives Space back to play and pause, though no focus moved; a press elsewhere (the map) leaves a keyboard's focus its own Space; a key that moves the focus gives it Space again", () => {
    vi.stubGlobal('Node', El);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const button = new El('button');
    const icon = new El('svg');
    const map = new El('canvas');
    const active = { contains: (n: Node | null) => n === (button as unknown as Node) || n === (icon as unknown as Node) };
    // Tab to the Layers button: the keyboard's, so Space presses it.
    const m: Modality = { key: false, byKey: false };
    keyWent(m);
    focusMoved(m);
    expect(m).toEqual({ key: true, byKey: true });
    // A press on the map, which takes no focus: the button keeps its own Space.
    pointerWent(m, active, map);
    expect(m).toEqual({ key: false, byKey: true });
    // Clicked, on its icon, while it holds the focus: no focus moves, and Space plays and pauses there.
    keyWent(m);
    pointerWent(m, active, icon);
    expect(m).toEqual({ key: false, byKey: false });
    // A click on another control moves the focus there, the pointer's; a key that moves it on gives Space to the control.
    focusMoved(m);
    expect(m.byKey).toBe(false);
    keyWent(m);
    focusMoved(m);
    expect(m.byKey).toBe(true);
    pointerWent(m, null, button);
    expect(m.byKey).toBe(true);
  });

  // Two of three cold visitors pressed Space with a list row focused, and the row took it (it selected itself) while the run
  // played on. The owner's ruling (2026-10-09): outside text fields Space plays and pauses everywhere, list rows included.
  test("Space plays and pauses on a roving control, however the focus came there: a list's row (an option of its listbox) and a mark of the event strip (a toolbar's button), each still pressed by Enter or a click (the owner's ruling, 2026-10-09)", () => {
    vi.stubGlobal('HTMLElement', El);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    // A row is a button with the option role; a strip mark, a button in the Events toolbar. Reached by the arrows or a click.
    const row = new El('button', '[role="option"]');
    const mark = new El('button', '[role="toolbar"] button');
    expect([pressesSpace(row, true), pressesSpace(row, false), pressesSpace(mark, true), pressesSpace(mark, false)]).toEqual([false, false, false, false]);
    // A button of its own, the keyboard's: Space still presses it (kept as before the ruling).
    expect(pressesSpace(new El('button'), true)).toBe(true);
  });

  /** No DOM here: `El` stands in for every element, and none is a text field (`typing`). */
  const stubElements = () => {
    vi.stubGlobal('HTMLElement', El);
    for (const name of ['HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement']) vi.stubGlobal(name, class {});
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
  };
  /** A keydown as `routeKey` reads it: Space unless `key`, on `target`, with the modifiers and repeat given. */
  const down = (target: EventTarget | null, mods: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'repeat'>> = {}, key = ' ') => ({
    key,
    target,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    ...mods,
  });
  const routed = (r: ReturnType<typeof routeKey>) => (r === null || r === 'swallow' ? r : r.label);

  // The review of Tasks 12e and 12f (m2): the modifier check returned before the play key's `preventDefault`, so Ctrl+Space on a
  // focused row pressed it, and it selected itself (measured in Chromium), against "nothing selected by Space".
  test('Ctrl, Alt or Meta with Space on a roving control presses nothing and plays nothing; Shift+Space plays there as Space does; elsewhere a modified key is left alone (the owner\'s ruling, 2026-10-09; Task 12e+12f review m2)', () => {
    stubElements();
    const row = new El('button', '[role="option"]');
    const mark = new El('button', '[role="toolbar"] button');
    for (const target of [row, mark]) {
      expect([routed(routeKey(down(target, { ctrlKey: true }), true, false)), routed(routeKey(down(target, { altKey: true }), false, false)), routed(routeKey(down(target, { metaKey: true }), true, false))]).toEqual(['swallow', 'swallow', 'swallow']);
      expect(routed(routeKey(down(target, { shiftKey: true }), true, false))).toBe('Play or pause');
      expect(routed(routeKey(down(target), false, false))).toBe('Play or pause');
    }
    // A plain button the keyboard reached keeps its own Ctrl+Space; the page leaves a modified key alone, Space or not.
    expect([routed(routeKey(down(new El('button'), { ctrlKey: true }), true, false)), routed(routeKey(down(new El('body'), { ctrlKey: true }), true, false)), routed(routeKey(down(row, { ctrlKey: true }, 'm'), true, false))]).toEqual([null, null, null]);
    // Unmodified, the shortcuts route as before: a key, a control's own Space, nothing while the keys list is open.
    expect([routed(routeKey(down(new El('body'), {}, 'm'), false, false)), routed(routeKey(down(new El('button')), true, false)), routed(routeKey(down(new El('body')), false, true))]).toEqual(['Tactical map', null, null]);
  });

  // m3: ten keydowns of one held Space toggled play ten times on a focused row (and on the page and the map before it).
  test("a held Space toggles once: its auto-repeat is swallowed wherever the play key acts, the page, a row and a mark; a control's own Space and a text field's are left alone (Task 12e+12f review m3)", () => {
    stubElements();
    const row = new El('button', '[role="option"]');
    const mark = new El('button', '[role="toolbar"] button');
    const page = new El('body');
    for (const target of [row, mark, page]) {
      expect(routed(routeKey(down(target), true, false))).toBe('Play or pause');
      expect(routed(routeKey(down(target, { repeat: true }), true, false))).toBe('swallow');
    }
    expect([routed(routeKey(down(new El('button'), { repeat: true }), true, false)), routed(routeKey(down(page, { repeat: true }), true, true))]).toEqual([null, null]);
    // Another key's repeat steps on as before (`]` held steps through the events).
    expect(routed(routeKey(down(page, { repeat: true }, ']'), true, false))).toBe('Next event');
  });

  // m1: a row and a strip mark have no Space of their own; the play key's prevented keydown keeps Chromium from pressing them,
  // but an engine that presses a button on keyup regardless (Gecko may) would still select the row.
  test("Space's keyup has its default prevented on a roving control, and wherever its keydown went to the play key, so no engine presses the control on keyup; a control's own Space keeps its keyup (Task 12e+12f review m1)", () => {
    stubElements();
    const up = (target: EventTarget | null, key = ' ') => ({ key, target });
    const row = new El('button', '[role="option"]');
    const mark = new El('button', '[role="toolbar"] button');
    const button = new El('button');
    expect([keyupPrevented(up(row), false), keyupPrevented(up(mark), false), keyupPrevented(up(row), true)]).toEqual([true, true, true]);
    // A clicked button whose Space went to the play key; a button the keyboard reached, whose own press it is.
    expect([keyupPrevented(up(button), true), keyupPrevented(up(button), false), keyupPrevented(up(new El('body')), false)]).toEqual([true, false, false]);
    // Another key's keyup is never touched.
    expect([keyupPrevented(up(row, 'Enter'), true), keyupPrevented(up(row, 'Enter'), false)]).toEqual([false, false]);
  });
});
