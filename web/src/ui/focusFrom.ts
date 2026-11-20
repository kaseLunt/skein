import type { Modality } from './keys';

/** How the focus came to where it is on this page (`Modality`): the one record the shortcuts read (`useShortcuts`). */
export const focusFrom: Modality = { key: false, byKey: false };

/**
 * Give `el` the focus as the page does on its own, never as the keyboard does: the guide's card taking the focus when it
 * shows, the rail's Guide button taking it as the card collapses, a dialog handing it back. A key often came just before
 * (`G`, Esc), and a focus moved after a key counts as the keyboard's, so Space would press that control instead of playing
 * and pausing (`pressesSpace`). Moved this way, the focus is the page's own: Space plays and pauses, and Enter still
 * presses the control. The scroll is left where it is.
 */
export function focusQuietly(el: HTMLElement | null | undefined): void {
  if (!el) return;
  focusFrom.key = false;
  el.focus({ preventScroll: true });
}
