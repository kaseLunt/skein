import { useEffect } from 'react';
import { useGuide } from '../guide/state';
import { flyTo } from '../scene/CameraRig';
import { type SkeinState, useStore } from '../state/store';
import { cardInSlot } from './layout';
import { isListPanel, noPosition } from './lists';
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
  const guide = useGuide.getState();
  return [
    { key: 'm', label: 'Tactical map', run: () => s.setViewMode('map') },
    { key: 'p', label: '3D perspective', run: () => s.setViewMode('3d') },
    { key: 'f', label: 'Center on the selection, or fit the exercise area', run: () => centerOn(s) },
    // Esc backs out in order (design §5): About or the keys list, a drawing, the guide's card, the open list's search, then
    // the card. A search the card hides (in the list slot, below 1500 px) waits: Esc closes the card first, and the list comes
    // back with it. Closing the card hands the focus back to where it came from, its list row at the laptop (`closeCard`; F3,
    // R10).
    {
      key: 'escape',
      label: 'Close About or the keys list, cancel a drawing, collapse the guide, clear the search, or close the card',
      run: () =>
        guide.about ? guide.setAbout(false) : s.keysOpen ? s.setKeysOpen(false) : s.tool !== 'select' ? s.setTool('select') : guide.open ? guide.close() : s.listQuery && !cardInSlot(s.selection) ? s.setListQuery('') : s.closeCard(),
    },
    { key: '/', label: 'Search the open list', run: () => focusListSearch() },
    // A panel key toggles its panel, as its rail button does (P38); the bell and an entry's focus request open it.
    { key: 'n', label: 'The Alerts panel', run: () => togglePanel('alerts') },
    { key: 'o', label: 'The Orders panel', run: () => togglePanel('orders') },
    { key: 'l', label: 'The Layers panel: the legend', run: () => togglePanel('layers') },
    { key: 'b', label: 'Relief or Imagery', run: () => s.setBasemap(s.basemap === 'relief' ? 'imagery' : 'relief') },
    { key: 'c', label: 'The Comms layer: links known in this lens', run: () => s.toggleLayer('comms') },
    { key: '1', label: 'Operator picture', run: () => s.setLens('picture') },
    { key: '2', label: 'Truth', run: () => s.setLens('truth') },
    { key: '3', label: 'View as the selected drone', run: () => s.setLens('view') },
    { key: ' ', label: 'Play or pause', run: () => togglePlay() },
    { key: '[', label: 'Previous event', run: () => stepEvent(-1) },
    { key: ']', label: 'Next event', run: () => stepEvent(1) },
    { key: ',', label: 'Slower', run: () => stepRate(-1) },
    { key: '.', label: 'Faster', run: () => stepRate(1) },
    { key: 'x', label: 'Exercise control (white cell)', run: () => togglePanel('exercise') },
    { key: 'w', label: 'Draw a priority watch area', run: () => s.setDrawing(true) },
    { key: 'h', label: 'Set or clear high priority on the selected track', run: () => toggleHighPriority() },
    // The guide's card, shown or collapsed, as its rail button does (docs/specs/2026-11-20-guide-and-tour.md).
    { key: 'g', label: 'The guide: the welcome or the tour', run: () => guide.toggle() },
    { key: '?', label: 'This list of keys', run: () => s.setKeysOpen(!s.keysOpen) },
  ];
}

const EMPTY = new Float32Array(0);

/**
 * `F` (F35): center on the selection, or fit the exercise area with none. A drone the station never heard has no position
 * (OD28, `noPosition`, by the landed frame's CONTACT): the notice says so and nothing flies.
 */
function centerOn(s: SkeinState): void {
  if (s.selection?.kind === 'drone' && noPosition(s.selection, s.lens, s.curr?.contact ?? EMPTY)) {
    s.showToast(`D${s.selection.id}: no position reported`);
    return;
  }
  flyTo(s.selection ? { kind: 'selection' } : { kind: 'fit' });
}

/** Keys a later slice or milestone has claimed (design §5, F36): none is bound before its time, so no key means two things. */
export const KEY_PLAN: Readonly<Record<string, string>> = {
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
/** While About is open only Esc acts: a modal dialog too. */
const WHILE_ABOUT_OPEN = new Set(['escape']);

/** The shortcut `key` (`KeyboardEvent.key`) runs now, if any: under an open dialog, the keys list or About, only its own. */
export function shortcutFor(key: string, keysOpen: boolean, aboutOpen = false): Shortcut | undefined {
  const k = key.toLowerCase();
  if ((aboutOpen && !WHILE_ABOUT_OPEN.has(k)) || (keysOpen && !WHILE_KEYS_OPEN.has(k))) return undefined;
  return shortcuts().find((s) => s.key === k);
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
 * Space still plays and pauses, as on the map and the page, one the keyboard had reached before the click too (`pointerWent`).
 * (Chromium's `:focus-visible` cannot tell the two apart here: a
 * key pressed on a clicked button makes it match.) Outside text fields Space plays and pauses everywhere else, the roving
 * controls included however the focus came there (`ROVING`; the owner's ruling, 2026-10-09: two of three cold visitors
 * pressed it with a row focused, and the row took it): a row selects, and a mark jumps, by Enter or a click. The timeline's
 * slider and the laptop's rates menu have no Space of their own: there it plays and pauses too (F36).
 */
export function pressesSpace(target: EventTarget | null, byKey: boolean): boolean {
  return byKey && target instanceof HTMLElement && target.matches(PRESSED_BY_SPACE) && !roving(target);
}

/** Whether `target` is a roving control (`ROVING`): a list's row or a mark of the event strip. */
function roving(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches(ROVING);
}

/** A keydown as `routeKey` reads it. */
export type KeyPress = Pick<KeyboardEvent, 'key' | 'target' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'repeat'>;

/**
 * What the page does with keydown `e`, the focus brought by a key or not (`byKey`), the keys list or About open or not: the
 * shortcut to run, its default prevented; `'swallow'`, its default prevented and nothing run; or null, left to the focused element. A text
 * field keeps every key (`typing`); a control the keyboard reached keeps Space, its press (`pressesSpace`); Ctrl, Alt or Meta
 * leave a key to the browser. Space never presses a roving control (the owner's ruling, 2026-10-09: "nothing selected by
 * Space"), modified or not (Task 12e+12f review m2: Ctrl+Space selected a row), and a held Space toggles play once, its
 * auto-repeat swallowed wherever it plays (m3: each repeat toggled it). Shift+Space plays as Space does. Pure but for the store
 * the shortcuts read.
 */
export function routeKey(e: KeyPress, byKey: boolean, keysOpen: boolean, aboutOpen = false): Shortcut | 'swallow' | null {
  if (typing(e.target)) return null;
  const space = e.key === ' ';
  const modified = e.ctrlKey || e.metaKey || e.altKey;
  if (space && !modified && pressesSpace(e.target, byKey)) return null;
  const hit = modified ? undefined : shortcutFor(e.key, keysOpen, aboutOpen);
  if (hit && !(space && e.repeat)) return hit;
  return space && (hit !== undefined || roving(e.target)) ? 'swallow' : null;
}

/**
 * Whether keyup `e` has its default prevented: Space on a roving control, and Space whose keydown the page took (`taken`:
 * played, paused or swallowed). Chromium presses a button on neither a prevented keydown nor a prevented keyup; an engine that
 * presses it from the keyup whatever became of the keydown would still select a row or jump from a mark, but not from a
 * prevented keyup (Task 12e+12f review m1). Pure.
 */
export function keyupPrevented(e: Pick<KeyboardEvent, 'key' | 'target'>, taken: boolean): boolean {
  return e.key === ' ' && (taken || roving(e.target));
}

/**
 * How the focus came to where it is, as Space reads it (`pressesSpace`): `key`, whether a key was the latest input; `byKey`,
 * whether one was when the focus moved there (Tab, a list's arrows, a script after a key) and no pointer has pressed the
 * focused control since.
 */
export interface Modality {
  key: boolean;
  byKey: boolean;
}

/** A key went down: the latest input is a key's. */
export function keyWent(m: Modality): void {
  m.key = true;
}

/**
 * A pointer went down on `target`, `active` holding the focus: the latest input is the pointer's. A press on the focused
 * control itself (a rail button the keyboard reached, then clicked) moves no focus, so no `focusin` follows to say so: it is
 * said here, and Space plays and pauses there again, as on any control a click focused. A press elsewhere, on the map, which
 * takes no focus, leaves the focused control's own Space to the keyboard that gave it the focus.
 */
export function pointerWent(m: Modality, active: Pick<Element, 'contains'> | null, target: EventTarget | null): void {
  m.key = false;
  if (active !== null && target instanceof Node && active.contains(target)) m.byKey = false;
}

/** The focus moved: brought by a key or not, as the latest input was. */
export function focusMoved(m: Modality): void {
  m.byKey = m.key;
}

const focusFrom: Modality = { key: false, byKey: false };

/** Route key presses on the page to the operator view's shortcuts (`routeKey`), and guard Space's keyup (`keyupPrevented`). */
export function useShortcuts(): void {
  useEffect(() => {
    // Whether the page took the latest Space's keydown, so its keyup presses nothing either.
    let spaceTaken = false;
    const onKey = (e: KeyboardEvent) => {
      const route = routeKey(e, focusFrom.byKey, useStore.getState().keysOpen, useGuide.getState().about);
      if (e.key === ' ') spaceTaken = route !== null;
      if (route === null) return;
      e.preventDefault();
      if (route !== 'swallow') route.run();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (keyupPrevented(e, spaceTaken)) e.preventDefault();
      if (e.key === ' ') spaceTaken = false;
    };
    // Captured before any element's own handler (a list's arrows stop theirs), so every key and press is seen.
    const keyed = () => keyWent(focusFrom);
    const pointed = (e: PointerEvent) => pointerWent(focusFrom, document.activeElement, e.target);
    const focused = () => focusMoved(focusFrom);
    window.addEventListener('keydown', keyed, true);
    window.addEventListener('pointerdown', pointed, true);
    window.addEventListener('focusin', focused, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('keydown', keyed, true);
      window.removeEventListener('pointerdown', pointed, true);
      window.removeEventListener('focusin', focused, true);
    };
  }, []);
}
