import { beforeEach, describe, expect, test } from 'vitest';
import { DISMISSED_KEY, rememberDismissed, wasDismissed } from './dismissal';
import { opening, useGuide } from './state';

/** A storage of one map, as much of `localStorage` as the guide uses. */
function memory(): { getItem(k: string): string | null; setItem(k: string, v: string): void; held: Map<string, string> } {
  const held = new Map<string, string>();
  return { held, getItem: (k) => held.get(k) ?? null, setItem: (k, v) => void held.set(k, v) };
}

/** A storage that refuses every read and write, as a blocked origin's does. */
const refused = {
  getItem(): string | null {
    throw new DOMException('refused', 'SecurityError');
  },
  setItem(): void {
    throw new DOMException('full', 'QuotaExceededError');
  },
};

describe('the welcome and its dismissal (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  test('the page opens with the welcome on a bare first visit, with a step’s card on a tour URL, and with no card on a scene’s URL or once the welcome was answered', () => {
    expect(opening('', false)).toEqual({ step: null, open: true });
    expect(opening('?lookahead=0', false)).toEqual({ step: null, open: true });
    expect(opening('', true)).toEqual({ step: null, open: false });
    for (const scene of ['?scenario=/cut-off.json', '?seed=2', '?at=360', '?lens=truth', '?comms=1', '?inputs=[]', '?probe=1', '?tour=9']) expect(opening(scene, false), scene).toEqual({ step: null, open: false });
    // A tour step shows its card whatever was dismissed: the visitor asked for it.
    expect([opening('?tour=2', false), opening('?scenario=/far-valleys.json&seed=1&at=470&tour=5', true)]).toEqual([{ step: 2, open: true }, { step: 5, open: true }]);
  });

  test('a dismissal is remembered in storage and read back; storage that refuses, or none, leaves the app working and the welcome showing', () => {
    const store = memory();
    expect(wasDismissed(store)).toBe(false);
    rememberDismissed(store);
    expect([store.held.get(DISMISSED_KEY), wasDismissed(store)]).toEqual(['1', true]);
    // Another value is no dismissal.
    store.held.set(DISMISSED_KEY, 'no');
    expect(wasDismissed(store)).toBe(false);
    expect(() => rememberDismissed(refused)).not.toThrow();
    expect(wasDismissed(refused)).toBe(false);
    expect(() => rememberDismissed(null)).not.toThrow();
    expect(wasDismissed(null)).toBe(false);
    // Here, under Node, there is no window: the defaults find no storage and say so without throwing.
    expect(() => rememberDismissed()).not.toThrow();
    expect(wasDismissed()).toBe(false);
  });
});

describe('the guide’s card state', () => {
  beforeEach(() => useGuide.setState({ step: null, open: false, closing: false, about: false }));

  test('without a window the guide starts closed, off the tour', () => {
    expect(useGuide.getInitialState()).toMatchObject({ step: null, open: false, closing: false, about: false });
  });

  test('G and the rail’s button show the card and collapse it; Esc and the card’s own close collapse it', () => {
    const g = () => useGuide.getState();
    g().toggle();
    expect(g().open).toBe(true);
    g().toggle();
    expect(g().open).toBe(false);
    g().toggle();
    g().close();
    expect(g().open).toBe(false);
  });

  test('Exit leaves the tour: no step, no closing card, the card collapsed; the card shown again is the welcome', () => {
    useGuide.setState({ step: 5, open: true, closing: true });
    useGuide.getState().exit();
    expect(useGuide.getState()).toMatchObject({ step: null, open: false, closing: false });
    useGuide.getState().toggle();
    expect(useGuide.getState()).toMatchObject({ step: null, open: true });
  });

  test('the last step’s Finish shows the closing card and its Back the step again; About opens over either', () => {
    useGuide.setState({ step: 5, open: true });
    useGuide.getState().setClosing(true);
    expect(useGuide.getState()).toMatchObject({ step: 5, open: true, closing: true });
    useGuide.getState().setAbout(true);
    expect(useGuide.getState()).toMatchObject({ open: true, closing: true, about: true });
    useGuide.getState().setAbout(false);
    useGuide.getState().setClosing(false);
    expect(useGuide.getState()).toMatchObject({ step: 5, open: true, closing: false, about: false });
  });
});
