import { useEffect, useRef } from 'react';
import { flight, flyTo, flying } from '../scene/CameraRig';
import { requestFrame } from '../scene/demand';
import { insetRect } from '../scene/flight';
import { focus } from '../scene/focus';
import { MARK, marks } from '../scene/marks';
import { type Selection, useStore } from '../state/store';
import { CHEVRON_PX, chevronAt, chevronDriver, sightPoint } from './furniture';
import { ChevronRightIcon } from './icons';
import { type StageRect, stageBounds } from './layout';
import { QUERY_MS } from './rates';

/** The mark drawing `s` this frame, or −1. */
function markOf(s: Selection): number {
  for (let i = 0; i < marks.count; i++) {
    const hit = s.kind === 'drone' ? marks.kind[i] === MARK.drone && marks.a[i] === s.id : marks.kind[i] === MARK.track && marks.a[i] === s.origin && marks.b[i] === s.seq;
    if (hit) return i;
  }
  return -1;
}

/** The other furniture in the visible stage, px in the canvas: what a chevron (this one, or the hover chevron) steps past. */
export function piecesBeside(self: HTMLElement): StageRect[] {
  const stage = self.closest('.stage')!.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>('.visible-stage [data-chrome]')]
    .filter((e) => e !== self)
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left - stage.left, top: r.top - stage.top, right: r.right - stage.left, bottom: r.bottom - stage.top }));
}

/**
 * Restart a running fly to the selection when the operator selects anew (review m-2), within `select` itself, before any
 * frame: the frame after it then flies from where the camera stands, never toward the new goal from the old start. A
 * rename, which moves the selection without `select`, restarts nothing (M10). Returns what stops it.
 */
export function followSelections(): () => void {
  return useStore.subscribe((s, prev) => {
    if (s.selectSeq !== prev.selectSeq && s.selection && flight.goal?.kind === 'selection') flyTo({ kind: 'selection' });
  });
}

/**
 * The off-screen chevron (design §4.4 F16): furniture pointing at a selection out of sight, which a click flies to (F35).
 * It steps on the canvas's frames (`chevronDriver`, L10). A new selection out of sight is flown to once, two frames on,
 * when its card's bounds have landed (R10), unless a fly runs (M10); one made while a fly to the selection runs restarts
 * that fly from where the camera stands (`followSelections`), so the camera never jumps toward the new goal (review m-2). A selection behind
 * the 3D camera points the way it lies and is never in sight (`sightPoint`, review I-3). Each move asks a frame
 * (`requestFrame`), as the notice and the draw popover do: `watchChrome` sees it show or hide, not a transform, and the
 * labels read the furniture again at their next furniture read (`readsFurniture`, every `QUERY_MS`), which a paused
 * canvas's owed frame brings. It reads the other furniture at that rate too. Hidden while it has the keyboard's focus, it
 * hands the focus to the heading of the selection's card, which names it (review m-1).
 */
export function OffscreenChevron() {
  const el = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let [seq, due, readAt, shown] = [useStore.getState().selectSeq, 0, -Infinity, ''];
    let pieces: StageRect[] = [];
    chevronDriver.update = () => {
      const b = el.current;
      const s = useStore.getState();
      if (!b) return;
      if (s.selectSeq !== seq) [seq, due] = [s.selectSeq, s.selection ? 2 : 0];
      // What shows the selection in the frame drawn (`Focus.shown`, the one rule's): none for a track it holds no track for.
      const m = s.selection && focus.shown ? markOf(focus.shown) : -1;
      const inside = insetRect(stageBounds);
      const q = m < 0 ? null : sightPoint(inside, marks.x[m], marks.y[m], marks.behind[m] === 1);
      const out = q !== null && (q.x < inside.left || q.x > inside.right || q.y < inside.top || q.y > inside.bottom);
      if (due > 0) {
        due--;
        // Two frames on, its card's bounds have landed: a selection out of sight then is flown to, once (R10; M10).
        if (due > 0) requestFrame();
        else if (out && !flying()) flyTo({ kind: 'selection' });
      }
      const now = performance.now();
      if (now - readAt >= QUERY_MS) [pieces, readAt] = [piecesBeside(b), now];
      const at = q === null || flying() ? null : chevronAt(inside, q.x, q.y, pieces, CHEVRON_PX);
      const move = at === null ? '' : `translate(${Math.round(at.x - stageBounds.left - CHEVRON_PX / 2)}px, ${Math.round(at.y - stageBounds.top - CHEVRON_PX / 2)}px)`;
      const turn = at === null ? '' : `rotate(${at.angle.toFixed(3)}rad)`;
      if (move + turn === shown) return;
      shown = move + turn;
      // Hidden with the keyboard's focus (a press, Enter or Space, starts a fly): the focus goes to the card's heading.
      if (at === null && document.activeElement === b) document.querySelector<HTMLElement>('[data-testid="panel"]:not([hidden]) h2')?.focus({ preventScroll: true });
      b.hidden = at === null;
      // The icon turns, never the button: turned, its box would grow up to √2 and reach past the gap it keeps.
      if (at !== null) {
        b.style.transform = move;
        (b.firstElementChild as SVGElement | null)?.style.setProperty('transform', turn);
      }
      requestFrame();
    };
    const unfollow = followSelections();
    return () => {
      unfollow();
      chevronDriver.update = null;
    };
  }, []);
  return (
    <button
      ref={el}
      type="button"
      className="offscreen-chevron"
      data-testid="offscreen-chevron"
      data-chrome
      hidden
      aria-label="Center on the selection (F)"
      title="Center on the selection (F)"
      onClick={() => flyTo({ kind: 'selection' })}
    >
      <ChevronRightIcon />
    </button>
  );
}
