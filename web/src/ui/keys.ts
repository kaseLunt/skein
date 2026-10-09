import { useEffect } from 'react';
import { flyTo } from '../scene/CameraRig';
import { useStore } from '../state/store';
import { cardInSlot } from './layout';
import { isListPanel } from './lists';
import { stepEvent, stepRate, togglePlay } from './Timeline';
import { togglePanel } from './ToolRail';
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
    { key: 'f', label: 'Center on the selection, or fit the exercise area', run: () => flyTo(s.selection ? { kind: 'selection' } : { kind: 'fit' }) },
    // Esc backs out in order (design §5): the keys list, a drawing, the open list's search, then the card. A search the card
    // hides (in the list slot, below 1500 px) waits: Esc closes the card first, and the list comes back with it. Closing the
    // card hands the focus back to where it came from, its list row at the laptop (`closeCard`; F3, R10).
    {
      key: 'escape',
      label: 'Close the keys list, cancel a drawing, clear the search, or close the card',
      run: () => (s.keysOpen ? s.setKeysOpen(false) : s.drawing ? s.setDrawing(false) : s.listQuery && !cardInSlot(s.selection) ? s.setListQuery('') : s.closeCard()),
    },
    { key: '/', label: 'Search the open list', run: () => focusListSearch() },
    // A panel key toggles its panel, as its rail button does (P38); the bell and an entry's focus request open it.
    { key: 'n', label: 'The Alerts panel', run: () => togglePanel('alerts') },
    { key: 'o', label: 'The Orders panel', run: () => togglePanel('orders') },
    { key: 'l', label: 'The Layers panel: the legend', run: () => togglePanel('layers') },
    { key: 'b', label: 'Relief or Imagery', run: () => s.setBasemap(s.basemap === 'relief' ? 'imagery' : 'relief') },
    { key: '1', label: 'Operator picture', run: () => s.setLens('picture') },
    { key: '2', label: 'Truth', run: () => s.setLens('truth') },
    { key: '3', label: 'View as the selected drone', run: () => s.setLens('view') },
    { key: ' ', label: 'Play or pause', run: () => togglePlay() },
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
  c: 'M2: the Comms layer',
  x: 'M2: exercise control',
  a: 'M3: answer a decision',
  d: 'M3: answer a decision',
};

/** How many animation frames `focusListSearch` waits for the search to mount (a panel just opened, a card just closed). */
const SEARCH_MOUNT_FRAMES = 10;

/**
 * `/` (design §5): the open list's search, Tracks when no list is open or the open panel is no list (Alerts). At the
 * laptop's size a card in the list slot gives way to it, as its back control does. The search is focused at once when it
 * stands open, so the keys typed next reach it (review m-4), else once it has mounted, a frame or two after the panel opens.
 */
export function focusListSearch(): void {
  const s = useStore.getState();
  if (cardInSlot(s.selection)) s.select(null);
  if (s.listPanel === null || !isListPanel(s.listPanel)) s.setListPanel('tracks');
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

/** The controls Space presses or toggles (WAI-ARIA APG): buttons, a disclosure's summary, links, checkboxes and their kin. */
const PRESSED_BY_SPACE =
  'button, [role="button"], summary, a[href], input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"], input[type="reset"], input[type="file"], input[type="color"], input[type="image"]';

/**
 * The roving controls, one tab stop each whose arrows move along them: a list's rows (the options of its listbox) and the
 * event strip's marks (the buttons of its toolbar). Space is never theirs (the owner's ruling, 2026-10-09).
 */
const ROVING = '[role="option"], [role="toolbar"] button';

/**
 * Whether Space belongs to the focused control rather than to play and pause (Task 6 review m-2): a button, a summary, a
 * link or a checkbox the keyboard brought the focus to (`byKey`), as the card's Show factors, its actions, the rail's
 * buttons and the Layers panel's checkboxes, whose one key it is. A control the mouse clicked keeps the focus, and there
 * Space still plays and pauses, as on the map and the page. (Chromium's `:focus-visible` cannot tell the two apart here: a
 * key pressed on a clicked button makes it match.) Outside text fields Space plays and pauses everywhere else, the roving
 * controls included however the focus came there (`ROVING`; the owner's ruling, 2026-10-09: two of three cold visitors
 * pressed it with a row focused, and the row took it): a row selects, and a mark jumps, by Enter or a click. The timeline's
 * slider and the laptop's rates menu have no Space of their own: there it plays and pauses too (F36).
 */
export function pressesSpace(target: EventTarget | null, byKey: boolean): boolean {
  return byKey && target instanceof HTMLElement && target.matches(PRESSED_BY_SPACE) && !target.matches(ROVING);
}

/** How the focus came to where it is: whether a key was the latest input when it moved (Tab, a list's arrows, a script after a key). */
const focusFrom = { key: false, byKey: false };

/** Route key presses on the page to the operator view's shortcuts. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (e.key === ' ' && pressesSpace(e.target, focusFrom.byKey)) return;
      const hit = shortcutFor(e.key, useStore.getState().keysOpen);
      if (!hit) return;
      e.preventDefault();
      hit.run();
    };
    // Captured before any element's own handler (a list's arrows stop theirs), so every key and press is seen.
    const keyed = () => (focusFrom.key = true);
    const pointed = () => (focusFrom.key = false);
    const focused = () => (focusFrom.byKey = focusFrom.key);
    window.addEventListener('keydown', keyed, true);
    window.addEventListener('pointerdown', pointed, true);
    window.addEventListener('focusin', focused, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', keyed, true);
      window.removeEventListener('pointerdown', pointed, true);
      window.removeEventListener('focusin', focused, true);
    };
  }, []);
}
