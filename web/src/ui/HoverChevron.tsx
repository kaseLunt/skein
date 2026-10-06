import { useEffect, useRef } from 'react';
import { insetRect } from '../scene/flight';
import { MARK, marks } from '../scene/marks';
import { sameHover } from '../state/selection';
import { type Hover, useStore } from '../state/store';
import { CHEVRON_PX, chevronAt, hoverOutOfSight, sightPoint } from './furniture';
import { ChevronRightIcon } from './icons';
import { type StageRect, stageBounds } from './layout';
import { piecesBeside } from './OffscreenChevron';
import { QUERY_MS } from './rates';

/** The mark drawing what hover `h` rings this frame, or −1: a drone's, a track's or a ghost's; an area has none. */
function markOfHover(h: Hover): number {
  if (h.kind === 'area') return -1;
  for (let i = 0; i < marks.count; i++) {
    const k = marks.kind[i];
    const hit =
      h.kind === 'drone' ? k === MARK.drone && marks.a[i] === h.id
      : h.kind === 'track' ? k === MARK.track && marks.a[i] === h.origin && marks.b[i] === h.seq
      : k === MARK.ghost && marks.a[i] === h.v;
    if (hit) return i;
  }
  return -1;
}

/**
 * The hover chevron's step (`HoverChevron`), registered while it is mounted: run by the stage chrome's step (`StageChrome`;
 * M1.5d Task 10 moves that step onto the canvas's frames), never by a loop of its own.
 */
export const hoverChevron = { step: null as (() => void) | null };

/**
 * The hover chevron (E9): where a list row's hover rings an entity out of sight (under the list or a card, or off the
 * stage: `hoverOutOfSight`), a quiet chevron on the inset's edge toward it, the off-screen chevron's form (`chevronAt`,
 * stepped past the stage furniture as it is) in the control neutral, the hover ring's ink. It says where the ring is and
 * does nothing: hidden from assistive technology, never focusable, and the pointer passes through it. None for an area
 * (no symbol: its outline brightens instead), for an entity the frame holds not (a ghost outside Truth), or for the
 * selection, which the off-screen chevron already points at. Hidden as soon as the hover ends. It reads the other furniture
 * at the furniture reads' rate (`QUERY_MS`) while it shows, and is no furniture itself: the labels never move for it.
 */
export function HoverChevron() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let [shown, readAt] = ['', -Infinity];
    let pieces: StageRect[] = [];
    hoverChevron.step = () => {
      const d = el.current;
      if (!d) return;
      const s = useStore.getState();
      const h = s.hover;
      const m = h === null || (s.selection !== null && sameHover(h, s.selection)) ? -1 : markOfHover(h);
      const inside = insetRect(stageBounds);
      const q = m < 0 ? null : sightPoint(inside, marks.x[m], marks.y[m], marks.behind[m] === 1);
      let at: ReturnType<typeof chevronAt> = null;
      if (q !== null && hoverOutOfSight(q.x, q.y, inside)) {
        const now = performance.now();
        if (now - readAt >= QUERY_MS) [pieces, readAt] = [piecesBeside(d), now];
        at = chevronAt(inside, q.x, q.y, pieces, CHEVRON_PX);
      }
      const move = at === null ? '' : `translate(${Math.round(at.x - stageBounds.left - CHEVRON_PX / 2)}px, ${Math.round(at.y - stageBounds.top - CHEVRON_PX / 2)}px)`;
      const turn = at === null ? '' : `rotate(${at.angle.toFixed(3)}rad)`;
      if (move + turn === shown) return;
      shown = move + turn;
      d.hidden = at === null;
      // The icon turns, never the box, as the off-screen chevron's does.
      if (at !== null) {
        d.style.transform = move;
        (d.firstElementChild as SVGElement | null)?.style.setProperty('transform', turn);
      }
    };
    return () => {
      hoverChevron.step = null;
    };
  }, []);
  return (
    <div ref={el} className="hover-chevron" data-testid="hover-chevron" aria-hidden="true" hidden>
      <ChevronRightIcon />
    </div>
  );
}
