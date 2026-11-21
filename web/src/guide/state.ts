import { create } from 'zustand';
import { focusQuietly } from '../ui/focusFrom';
import { rememberDismissed, wasDismissed } from './dismissal';
import { STEPS } from './steps';
import { bareVisit, tourStep, withoutTour } from './url';

/*
 * The guide's own state, apart from the simulation's store: chrome alone reads it, never the canvas. The welcome card
 * shows on a bare first visit; once the visitor answers it (the tour, exploring, or closing it), that is remembered
 * (`dismissal.ts`).
 */

/** How the page opens: on a tour step with its card, with the welcome on a bare first visit, or with no card. */
export function opening(search: string, dismissed: boolean): { step: number | null; open: boolean } {
  const step = tourStep(search);
  return { step, open: step !== null || (bareVisit(search) && !dismissed) };
}

export interface GuideState {
  /** The tour step the page is on, 1 to the last (`?tour=<n>`); null outside the tour, where the card is the welcome. */
  step: number | null;
  /** Whether the card shows; collapsed, the rail's Guide button and `G` bring it back. */
  open: boolean;
  /** The closing card, after the last step's Finish. */
  closing: boolean;
  /** The About dialog, a modal over the page. */
  about: boolean;
  /** `G` and the rail's Guide button: show the card, or collapse it. */
  toggle(): void;
  /** Collapse the card: its close control, Esc, and Explore on my own. The welcome is answered by it. */
  close(): void;
  /** Leave the tour where it stands: the scene stays, the card goes, and the URL drops `tour`. */
  exit(): void;
  /** The last step's Finish shows the closing card (true), and its Back the step again (false). */
  setClosing(closing: boolean): void;
  /** Open or close About. */
  setAbout(about: boolean): void;
}

const start = typeof window === 'undefined' ? { step: null, open: false } : opening(window.location.search, wasDismissed());

/**
 * A focus inside the card goes to the rail's Guide button as the card leaves, never to the page: the button that brings
 * the card back. Before the card unmounts, while it still holds the focus. Moved quietly (`focusQuietly`): Esc, then
 * Space, pauses the run, and does not press the button and bring the card back.
 */
function handFocusToRail(): void {
  if (typeof document === 'undefined' || !document.activeElement?.closest('[data-guide-card]')) return;
  focusQuietly(document.querySelector<HTMLElement>('.tool-rail [data-guide]'));
}

export const useGuide = create<GuideState>()((set, get) => ({
  ...start,
  closing: false,
  about: false,
  toggle: () => (get().open ? get().close() : set({ open: true })),
  close: () => {
    rememberDismissed();
    handFocusToRail();
    set({ open: false });
  },
  exit: () => {
    rememberDismissed();
    handFocusToRail();
    set({ step: null, open: false, closing: false });
    if (typeof window !== 'undefined') window.history.replaceState(window.history.state, '', `${withoutTour(window.location)}${window.location.hash}`);
  },
  setClosing: (closing) => set({ closing }),
  setAbout: (about) => set({ about }),
}));

/** Whether step `n` is the tour's last. */
export const lastStep = (n: number): boolean => n === STEPS.length;
