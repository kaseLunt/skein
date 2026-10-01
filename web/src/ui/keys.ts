import { useEffect } from 'react';
import { flyTo } from '../scene/CameraRig';
import { useStore } from '../state/store';
import { FRAME } from './layout';
import { stepEvent, stepRate } from './Timeline';
import { toggleHighPriority } from './TrackPanel';

/** One keyboard shortcut: the key (`KeyboardEvent.key`, lower case), what it does, and the action. */
export interface Shortcut {
  key: string;
  label: string;
  run(): void;
}

/** The operator view's keys; later features add theirs here, and the `?` overlay lists them all. */
export function shortcuts(): Shortcut[] {
  const s = useStore.getState();
  return [
    { key: 'm', label: 'Tactical map', run: () => s.setViewMode('map') },
    { key: 'p', label: '3D perspective', run: () => s.setViewMode('3d') },
    { key: 'f', label: 'Fly to the selection, or fit the exercise area', run: () => flyTo(s.selection ? { kind: 'selection' } : { kind: 'fit' }) },
    // Esc backs out in order (design §5): the keys list, a drawing, the open list's search, then the selection. A search
    // the card hides (in the list slot, below 1500 px) waits: Esc closes the card first, and the list comes back with it.
    {
      key: 'escape',
      label: 'Close the keys list, cancel a drawing, clear the search, or clear the selection',
      run: () => (s.keysOpen ? s.setKeysOpen(false) : s.drawing ? s.setDrawing(false) : s.listQuery && !cardInSlot() ? s.setListQuery('') : s.select(null)),
    },
    { key: '/', label: 'Search the open list', run: () => focusListSearch() },
    { key: '1', label: 'Operator picture', run: () => s.setLens('picture') },
    { key: '2', label: 'Truth', run: () => s.setLens('truth') },
    { key: '3', label: 'View as the selected drone', run: () => s.setLens('view') },
    { key: ' ', label: 'Play or pause', run: () => (s.playing ? s.pause() : s.play()) },
    { key: '[', label: 'Previous event', run: () => stepEvent(-1) },
    { key: ']', label: 'Next event', run: () => stepEvent(1) },
    { key: ',', label: 'Slower', run: () => stepRate(-1) },
    { key: '.', label: 'Faster', run: () => stepRate(1) },
    { key: 'w', label: 'Draw a priority watch area', run: () => s.setDrawing(true) },
    { key: 'h', label: 'Set or clear high priority on the selected track', run: () => toggleHighPriority() },
    { key: '?', label: 'This list of keys', run: () => s.setKeysOpen(!s.keysOpen) },
  ];
}

/** Keys a later slice or milestone has claimed (design §5, F36): none is bound before its time, so no key means two things. */
export const KEY_PLAN: Readonly<Record<string, string>> = {
  l: 'M1.5c: the Layers panel',
  n: 'M1.5c: the Alerts panel',
  o: 'M1.5c: the Orders panel',
  b: 'M1.5d: Relief or Imagery',
  c: 'M2: the Comms layer',
  x: 'M2: exercise control',
  a: 'M3: answer a decision',
  d: 'M3: answer a decision',
};

/** Whether a card stands in the list slot now, where the list would be (below 1500 px, F3): the list is hidden. */
function cardInSlot(): boolean {
  return useStore.getState().selection !== null && typeof window !== 'undefined' && window.innerWidth < FRAME.compactBelowPx;
}

/** How many animation frames `focusListSearch` waits for the search to mount (a panel just opened, a card just closed). */
const SEARCH_MOUNT_FRAMES = 10;

/**
 * `/` (design §5): the open list's search, Tracks when no list is open. At the laptop's size a card in the list slot gives
 * way to it, as its back control does. The search is focused at once when it stands open, so the keys typed next reach it
 * (review m-4), else once it has mounted, a frame or two after the panel opens.
 */
export function focusListSearch(): void {
  const s = useStore.getState();
  if (cardInSlot()) s.select(null);
  if (s.listPanel === null) s.setListPanel('tracks');
  if (typeof document === 'undefined') return;
  let frames = 0;
  const focus = () => {
    const input = document.querySelector<HTMLInputElement>('[data-testid="list-search"]');
    if (input) input.focus();
    else if (++frames < SEARCH_MOUNT_FRAMES) requestAnimationFrame(focus);
  };
  focus();
}

/** While the keys list is open only these act: it is a modal dialog (design §5; M1's carried item). */
const WHILE_KEYS_OPEN = new Set(['?', 'escape']);

/** The shortcut `key` (`KeyboardEvent.key`) runs now, if any. */
export function shortcutFor(key: string, keysOpen: boolean): Shortcut | undefined {
  const k = key.toLowerCase();
  return keysOpen && !WHILE_KEYS_OPEN.has(k) ? undefined : shortcuts().find((s) => s.key === k);
}

/** Inputs that take no letters: with one focused (the timeline slider after a drag), the shortcuts still work. */
const NO_TEXT = /^(range|checkbox|radio|button|submit|reset|color|file|image)$/;

/**
 * Whether the keystroke belongs to a field that takes letters (text, or a select's type-ahead) rather than the operator
 * view. A select marked `data-operator-keys` takes none: the laptop's rates menu (`Timeline`) keeps the focus after a
 * pick, and its type-ahead would give 1 and 2 a second meaning and swallow every other key (F36). Its arrows still move
 * through it, and `,` and `.` step it as they step the rate.
 */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLSelectElement) return !('operatorKeys' in target.dataset);
  return target instanceof HTMLInputElement && !NO_TEXT.test(target.type);
}

/** Route key presses on the page to the operator view's shortcuts. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const hit = shortcutFor(e.key, useStore.getState().keysOpen);
      if (!hit) return;
      e.preventDefault();
      hit.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
