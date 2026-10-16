import { useEffect, useRef } from 'react';
import { insetRect } from '../scene/flight';
import { focus } from '../scene/focus';
import { MARK, type Marks, marks } from '../scene/marks';
import { sameHover } from '../state/selection';
import { type Hover, type Selection, useStore } from '../state/store';
import { CHEVRON_PX, chevronAt, hoverOutOfSight, sightPoint } from './furniture';
import { ChevronRightIcon } from './icons';
import { type StageRect, stageBounds } from './layout';
import { piecesBeside } from './OffscreenChevron';
import { QUERY_MS } from './rates';

/**
 * The mark the hover chevron points from (E9; Task 9 review m-3): the one in `m` drawing what hover `h` rings, a drone's, a
 * track's or a ghost's (a vehicle not in the picture, in Truth); −1 for no hover, an area (no symbol: its outline brightens
 * instead), the selection (the off-screen chevron already points at it), or an entity `m` holds no mark for (a ghost
 * outside Truth). Pure; allocates nothing.
 */
export function hoverMark(h: Hover | null, selection: Selection | null, m: Pick<Marks, 'count' | 'kind' | 'a' | 'b'>): number {
  if (h === null || h.kind === 'area' || (selection !== null && sameHover(h, selection))) return -1;
  for (let i = 0; i < m.count; i++) {
    const k = m.kind[i];
    const hit =
      h.kind === 'drone' ? k === MARK.drone && m.a[i] === h.id
      : h.kind === 'track' ? k === MARK.track && m.a[i] === h.origin && m.b[i] === h.seq
      : k === MARK.ghost && m.a[i] === h.v;
    if (hit) return i;
  }
  return -1;
}

/**
 * The hover chevron's step (`HoverChevron`), registered while it is mounted: run by the stage chrome's step after each frame
 * the canvas draws (`StageChrome`'s `chromeFrame`; a hover is drawn, so it draws a frame), never by a loop of its own.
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
      // The selection as the frame drawn shows it (`Focus.shown`): the hover of its row is the off-screen chevron's.
      const m = hoverMark(s.hover, s.selection && focus.shown, marks);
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
