import { useEffect, useRef } from 'react';
import { flyTo, flying } from '../scene/CameraRig';
import { requestFrame } from '../scene/demand';
import { insetRect } from '../scene/flight';
import { MARK, marks } from '../scene/marks';
import { type Selection, useStore } from '../state/store';
import { CHEVRON_PX, chevronAt, chevronDriver } from './furniture';
import { ChevronRightIcon } from './icons';
import { type StageRect, stageBounds } from './layout';
import { FIGURE_MS } from './rates';

/** The mark drawing `s` this frame, or −1. */
function markOf(s: Selection): number {
  for (let i = 0; i < marks.count; i++) {
    const hit = s.kind === 'drone' ? marks.kind[i] === MARK.drone && marks.a[i] === s.id : marks.kind[i] === MARK.track && marks.a[i] === s.origin && marks.b[i] === s.seq;
    if (hit) return i;
  }
  return -1;
}

/** The other furniture in the visible stage, px in the canvas. */
function piecesBeside(self: HTMLElement): StageRect[] {
  const stage = self.closest('.stage')!.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>('.visible-stage [data-chrome]')]
    .filter((e) => e !== self)
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left - stage.left, top: r.top - stage.top, right: r.right - stage.left, bottom: r.bottom - stage.top }));
}

/**
 * The off-screen chevron (design §4.4 F16): furniture pointing at a selection out of sight, which a click flies to (F35).
 * It steps on the canvas's frames (`chevronDriver`, L10). A new selection out of sight is flown to once, two frames on,
 * when its card's bounds have landed (R10), unless a fly runs (M10). Each move asks a frame (`requestFrame`), as the
 * notice and the draw popover do: `watchChrome` sees it show or hide, not a transform, and the labels read the furniture
 * again at their next figures refresh (`readsFurniture`), which a paused canvas's owed frame brings.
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
      const m = s.selection ? markOf(s.selection) : -1;
      const inside = insetRect(stageBounds);
      const [x, y] = m < 0 ? [NaN, NaN] : [marks.x[m], marks.y[m]];
      const out = m >= 0 && (x < inside.left || x > inside.right || y < inside.top || y > inside.bottom);
      if (due > 0) {
        due--;
        // Two frames on, its card's bounds have landed: a selection out of sight then is flown to, once (R10; M10).
        if (due > 0) requestFrame();
        else if (out && !flying()) flyTo({ kind: 'selection' });
      }
      const now = performance.now();
      if (now - readAt >= FIGURE_MS) [pieces, readAt] = [piecesBeside(b), now];
      const at = m < 0 || flying() ? null : chevronAt(inside, x, y, pieces, CHEVRON_PX);
      const move = at === null ? '' : `translate(${Math.round(at.x - stageBounds.left - CHEVRON_PX / 2)}px, ${Math.round(at.y - stageBounds.top - CHEVRON_PX / 2)}px)`;
      const turn = at === null ? '' : `rotate(${at.angle.toFixed(3)}rad)`;
      if (move + turn === shown) return;
      shown = move + turn;
      b.hidden = at === null;
      // The icon turns, never the button: turned, its box would grow up to √2 and reach past the gap it keeps.
      if (at !== null) {
        b.style.transform = move;
        (b.firstElementChild as SVGElement | null)?.style.setProperty('transform', turn);
      }
      requestFrame();
    };
    return () => {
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
      aria-label="Fly to the selection (F)"
      title="Fly to the selection (F)"
      onClick={() => flyTo({ kind: 'selection' })}
    >
      <ChevronRightIcon />
    </button>
  );
}
