/*
 * The welcome's dismissal (docs/specs/2026-11-20-guide-and-tour.md): remembered in `localStorage`, read and written inside
 * try/catch, so the app works where storage is refused. Free of the app's modules, so `playwright.config.ts` reads the key
 * from here: the browser tests start with the welcome answered.
 */

/** The `localStorage` key that remembers the welcome was answered; the browser tests start with it set (`playwright.config.ts`). */
export const DISMISSED_KEY = 'skein.guide.dismissed';

/** As much of `Storage` as the guide uses. */
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The browser's storage, or null where there is none or it is refused (a private window, a blocked origin). */
function storage(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Whether the welcome was answered before, as `store` remembers it; false when it cannot say. */
export function wasDismissed(store: Store | null = storage()): boolean {
  try {
    return store?.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remember that the welcome was answered; nothing where storage is refused. */
export function rememberDismissed(store: Store | null = storage()): void {
  try {
    store?.setItem(DISMISSED_KEY, '1');
  } catch {
    // Not remembered: the welcome shows again on the next bare visit.
  }
}
