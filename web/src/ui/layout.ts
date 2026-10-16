import { useSyncExternalStore } from 'react';
import { requestFrame } from '../scene/demand';
// A type alone, so no import at run time: the store imports this file (`focusAlert`), never the reverse.
import type { Selection } from '../state/store';
import { LANES, stripHeightPx } from './timelineMath';

/**
 * The frame's fixed sizes, px (design §3.1, §3.2): the one place they are written. `.app` takes them as custom properties
 * (`frameVars`), so the stylesheet and the code that fits the camera and places labels agree.
 * Timeline chrome needs 44 px beyond the lanes (slider, notice, gaps and padding); adding a lane grows its band too.
 */
export const FRAME = { bannerPx: 20, stripPx: 44, railPx: 48, listPx: 272, cardPx: 320, timelinePx: stripHeightPx(LANES.length) + 44, timelineShortPx: 56, compactBelowPx: 1500, shortBelowPx: 720 } as const;

/** A rectangle in the canvas, px from its top left. */
export interface StageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FrameLayout {
  /** Below 1500 px wide: the card takes the list slot (F3). */
  compact: boolean;
  /** Below 720 px tall: the timeline at 56 px. */
  short: boolean;
  timelinePx: number;
  /** The canvas, px: under the list slot and the inspector, so opening either never resizes it (F2). */
  canvasW: number;
  canvasH: number;
  /** Where the card stands: the inspector at the right, the list slot below 1500 px, or nowhere. */
  card: 'right' | 'slot' | null;
  /** The list slot's width while it shows something, px: the list's, or the card's when it takes the slot. */
  slotPx: number;
  /** The visible stage: the canvas less the panels over it. */
  visible: StageRect;
}

/** The frame at a `width × height` window with the list and the card open or not (design §3). */
export function frameLayout(width: number, height: number, open: { list: boolean; card: boolean }): FrameLayout {
  const compact = width < FRAME.compactBelowPx;
  const short = height < FRAME.shortBelowPx;
  const timelinePx = short ? FRAME.timelineShortPx : FRAME.timelinePx;
  const canvasW = Math.max(0, width - FRAME.railPx);
  const canvasH = Math.max(0, height - 2 * FRAME.bannerPx - FRAME.stripPx - timelinePx);
  const card: FrameLayout['card'] = !open.card ? null : compact ? 'slot' : 'right';
  const slotPx = card === 'slot' ? FRAME.cardPx : FRAME.listPx;
  const right = canvasW - (card === 'right' ? FRAME.cardPx : 0);
  const left = open.list || card === 'slot' ? slotPx : 0;
  return { compact, short, timelinePx, canvasW, canvasH, card, slotPx, visible: { left: Math.min(left, right), top: 0, right, bottom: canvasH } };
}

/**
 * The layout as `.app`'s custom properties (app.css): the sizes are written here, never twice. The visible stage goes
 * the same way, so a card or a resize moves the furniture without rendering the scene (`Scene` takes no layout).
 */
export function frameVars(l: FrameLayout): Record<string, string> {
  return {
    '--banner-h': `${FRAME.bannerPx}px`,
    '--strip-h': `${FRAME.stripPx}px`,
    '--rail-w': `${FRAME.railPx}px`,
    '--slot-w': `${l.slotPx}px`,
    '--card-w': `${FRAME.cardPx}px`,
    '--timeline-h': `${l.timelinePx}px`,
    // The canvas the docked panels cover at each side: the visible stage's furniture stands between them.
    '--vs-left': `${l.visible.left}px`,
    '--vs-right': `${l.canvasW - l.visible.right}px`,
  };
}

/**
 * The visible stage now, px in the canvas, for code outside React: the camera's fit, the label solver, the draw popover.
 * `epoch` counts changes, so the label layer reads the moved furniture at once. Never React state.
 */
export const stageBounds = { left: 0, top: 0, right: 0, bottom: 0, epoch: 0 };

/** Publish a new visible stage; the canvas, which renders on demand, draws a frame for it (its labels move into it). */
export function publishStage(v: StageRect): void {
  if (v.left === stageBounds.left && v.top === stageBounds.top && v.right === stageBounds.right && v.bottom === stageBounds.bottom) return;
  Object.assign(stageBounds, { left: v.left, top: v.top, right: v.right, bottom: v.bottom, epoch: stageBounds.epoch + 1 });
  requestFrame();
}

/**
 * Watch the stage furniture, every `[data-chrome]` element in `stage` but `except`, and the elements in `also`, for a
 * piece that comes, goes or changes size, and call `changed`. The label layer keeps clear of the furniture (and asks the
 * canvas, which renders on demand, for a frame), and a notice steps below it (`keepClear`). Only element changes are
 * looked at, so the labels' own words cost a glance each. Returns what stops watching.
 */
export function watchChrome(stage: HTMLElement, changed: () => void, { except, also = [] }: { except?: Element; also?: Element[] } = {}): () => void {
  const sizes = new ResizeObserver(() => changed());
  const observe = () => {
    sizes.disconnect();
    for (const el of also) sizes.observe(el);
    for (const el of stage.querySelectorAll('[data-chrome]')) if (el !== except) sizes.observe(el);
  };
  const chrome = (nodes: NodeList) => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n instanceof HTMLElement && (n.hasAttribute('data-chrome') || n.querySelector('[data-chrome]') !== null)) return true;
    }
    return false;
  };
  const pieces = new MutationObserver((records) => {
    if (!records.some((r) => chrome(r.addedNodes) || chrome(r.removedNodes))) return;
    observe();
    changed();
  });
  observe();
  pieces.observe(stage, { childList: true, subtree: true });
  return () => {
    sizes.disconnect();
    pieces.disconnect();
  };
}

/**
 * Where a notice standing at `notice` must stand to meet none of the stage furniture (`pieces`, in the same frame): its
 * top, stepped down below each piece it meets, `stepPx` clear, until it meets none; its own top when it meets none. It
 * keeps its width, so a notice centred at the top that would reach the lens bar stands below it, and below View as's
 * legend in turn (design §3.1: no two pieces over each other). Touching is clear. Each piece moves it at most once.
 */
export function clearOfFurniture(notice: StageRect, pieces: readonly StageRect[], stepPx: number): number {
  const height = notice.bottom - notice.top;
  let top = notice.top;
  for (let moved = true; moved; ) {
    moved = false;
    for (const p of pieces) {
      if (notice.left < p.right && notice.right > p.left && top < p.bottom && top + height > p.top) {
        top = p.bottom + stepPx;
        moved = true;
      }
    }
  }
  return top;
}

const hasWindow = typeof window !== 'undefined';
let size = { width: hasWindow ? window.innerWidth : 0, height: hasWindow ? window.innerHeight : 0 };
const listeners = new Set<() => void>();

function onResize(): void {
  size = { width: window.innerWidth, height: window.innerHeight };
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('resize', onResize);
    onResize();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('resize', onResize);
  };
}

/** The window's size, followed through every resize (the frame's layout follows it). */
export function useViewport(): { width: number; height: number } {
  return useSyncExternalStore(subscribe, () => size);
}

/** Below 1500 px wide: the compact layout (design §3.2). */
export function useCompact(): boolean {
  return useViewport().width < FRAME.compactBelowPx;
}

/** The laptop's layout now, for code outside React (F3): false where no window is, as in the unit tests. */
export function compactNow(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < FRAME.compactBelowPx;
}

/**
 * Whether a card stands in the list slot now, where the list would be (below 1500 px, F3): the list is hidden. The one
 * rule: `keys.ts` (Esc and `/`), `openPanel` and `togglePanel` (`ToolRail.tsx`) and the store's `focusAlert` read it; the
 * rail's `aria-pressed` reads its hook form (`useCompact() && selected`).
 */
export function cardInSlot(selection: Selection | null): boolean {
  return selection !== null && compactNow();
}
