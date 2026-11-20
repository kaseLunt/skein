import { type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LINE_PX } from '../scene/lineWidths';
import { COLORS } from '../scene/palette';
import { timelineTick, useStore } from '../state/store';
import type { SimEvent } from '../transport/types';
import { formatClock } from './format';
import { jumpTo } from './jump';
import { FRAME, useViewport } from './layout';
import { QUERY_HZ } from './rates';
import {
  LANES,
  LANE_NAMES,
  LANE_OF,
  type Mark,
  type StripDrawn,
  THUMB_PX,
  describe,
  eventsToDraw,
  laneAt,
  laneBox,
  markName,
  markOf,
  markedTicks,
  marksInAppended,
  stripHeightPx,
  stripX,
  tipLeft,
} from './timelineMath';
import { numberIndex } from './trackNames';
import { useSampled } from './useSampled';

/** A hover names the nearest mark within this many px. */
const HOVER_PX = 4;

/**
 * Each mark's color: its meaning in the palette (the keys list's legend shows them too). A likely duplicate's drop is a
 * tick in the muted ink, not the red: no track was lost. Orders in the operator's intent (design §4.3).
 */
export const MARK_INK: Readonly<Record<Mark, string>> = {
  detection: COLORS.trackFresh,
  handoff: COLORS.friendly,
  drop: COLORS.alert,
  duplicate: COLORS.boundary,
  input: COLORS.intent,
  // The session's own inputs, drawn as the operator's inputs are (M2 spec §8): Truth's ink is the evaluator's, not theirs.
  exercise: COLORS.intent,
};

/**
 * The strip's lanes at the window's height now (F32, C10): Tracks, Custody and Orders, folded to one below 720 px tall,
 * where the timeline is 56 px and three 8 px lanes do not fit. The strip and the timeline's `--lanes-h` both read it.
 */
export function useLanes(): number {
  return useViewport().height < FRAME.shortBelowPx ? 1 : LANES.length;
}

/**
 * One mark per marked event, each in its lane (`laneBox`: a lost track's drop a red square, the rest lines), on a canvas
 * drawn only when the event list changes: a frame without new events keeps the store's list itself, so this re-renders
 * only when an event arrives, and then draws only the marks appended (everything after a resize, a fold or a branch). The
 * transition events (custody, age) arrive far more often than marks: a run of them alone is taken as drawn without a
 * pass. Each tick stands where the slider's thumb stands for it (`stripX`). `data-renders` counts the renders,
 * `data-draws` the drawing passes and `data-lanes` the lanes shown, for the smoke test.
 */
const Marks = memo(function Marks({ duration, lanes }: { duration: number; lanes: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const events = useStore((s) => s.events);
  const [width, setWidth] = useState(0);
  const drawn = useRef<StripDrawn | null>(null);
  // The lanes the drawn marks stand in: a fold (a resize across 720 px tall, the width unchanged) redraws them all.
  const drawnLanes = useRef(0);
  const draws = useRef(0);
  const renders = useRef(0);

  // After every render: counted outside the render itself.
  useEffect(() => {
    if (canvas.current) canvas.current.dataset.renders = String(++renders.current);
  });

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const measure = () => setWidth(Math.round(c.clientWidth * (window.devicePixelRatio || 1)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(c);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || width === 0) return;
    const plan = eventsToDraw(drawnLanes.current === lanes ? drawn.current : null, events, width);
    if (!plan) return;
    if (!plan.clear && !marksInAppended(events, plan.from)) {
      // Transition events alone: nothing to draw, and the list as it stands is the one drawn.
      drawn.current = { events, width };
      return;
    }
    // Device pixels throughout, marks on whole pixels: each draws its full color.
    const dpr = window.devicePixelRatio || 1;
    const heightPx = stripHeightPx(lanes);
    // Setting the size clears the canvas.
    if (plan.clear) {
      c.width = width;
      c.height = Math.round(heightPx * dpr);
    }
    const line = Math.max(1, Math.round(LINE_PX.eventMark * dpr));
    const thumb = THUMB_PX * dpr;
    for (let i = plan.from; i < events.length; i++) {
      const mark = markOf(events[i]);
      if (!mark) continue;
      const box = laneBox(mark, lanes, heightPx);
      const w = box.width === null ? line : Math.round(box.width * dpr);
      ctx.fillStyle = MARK_INK[mark];
      ctx.fillRect(Math.round(stripX(events[i].tick, duration, width, thumb) - w / 2), Math.round(box.top * dpr), w, Math.round(box.height * dpr));
    }
    drawn.current = { events, width };
    drawnLanes.current = lanes;
    c.dataset.draws = String(++draws.current);
  }, [events, width, duration, lanes]);

  return <canvas ref={canvas} data-testid="event-strip" data-lanes={lanes} />;
});

/**
 * The simulated span, from the start to the horizon, mapped as the marks are (from half a thumb in):
 * beyond it nothing is known yet. Sampled at 2 Hz.
 */
function Simulated({ duration }: { duration: number }) {
  // The simulated band follows the horizon at the queries' rate, `QUERY_HZ` (D4): geometry, not words (spec §9 rule 7).
  const horizon = useSampled(() => useStore.getState().horizon, QUERY_HZ);
  const f = Math.min(1, horizon / duration);
  const style = { '--simulated': f.toFixed(4) } as CSSProperties;
  return <div className="simulated" data-testid="simulated" data-horizon={horizon} style={style} />;
}

/** The keys that move along the strip's marks (WAI-ARIA APG toolbar): the next, the previous, the first and the last. */
const STEP: Readonly<Record<string, (i: number, n: number) => number>> = {
  ArrowRight: (i, n) => Math.min(n - 1, i + 1),
  ArrowDown: (i, n) => Math.min(n - 1, i + 1),
  ArrowLeft: (i) => Math.max(0, i - 1),
  ArrowUp: (i) => Math.max(0, i - 1),
  Home: () => 0,
  End: (_, n) => n - 1,
};

/**
 * The marks for the keyboard and the screen reader (F34; WCAG 2.1.1, 4.1.2): a toolbar, `Events`, of one button per marked
 * tick, each named for its event (`markName`, `Handover T039, D12 to D40, T+04:12`) in the lens's names, placed over its
 * mark. One tab stop (a roving tab index): the strip is entered on the mark at or before the time shown, and the arrows,
 * Home and End move along it; Enter jumps there (`jumpTo`), and Space plays and pauses, as everywhere outside a text field
 * (`pressesSpace`; the owner's ruling, 2026-10-09). The focus stays on the mark pressed: what the jump
 * lands on, a loss's entry or an area's order card included, is shown and marked, never focused, so the arrows go on along
 * the strip (the controller's ruling on Task 10 review I-2). Invisible but
 * for the focus ring, which rings the tick's first mark in its lane (`laneBox`), and transparent to the pointer, whose
 * hover and click the strip handles. `onMark` hears which mark has the focus (null when none), so the strip's tip names it
 * for a sighted keyboard user, and that a jump was asked.
 */
const MarkButtons = memo(function MarkButtons({
  duration,
  lanes,
  tickHz,
  staleAfterS,
  onMark,
}: {
  duration: number;
  lanes: number;
  tickHz: number;
  staleAfterS: number;
  onMark: (tick: number | null, text?: string) => void;
}) {
  const events = useStore((s) => s.events);
  const own = useStore((s) => s.lens === 'view');
  const [stop, setStop] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const ticks = useMemo(() => markedTicks(events), [events]);
  const names = useMemo(() => {
    const at = numberIndex(events).at;
    return ticks.map((m) => ({ name: markName(m.events, at, tickHz, staleAfterS, own), tip: `${formatClock(m.tick, tickHz)} · ${describe(m.events[0], at, staleAfterS, own)}` }));
  }, [events, ticks, tickHz, staleAfterS, own]);
  // Each button over its tick's first mark, in that mark's lane.
  const boxes = useMemo(() => ticks.map((m) => laneBox(markOf(m.events[0])!, lanes, stripHeightPx(lanes))), [ticks, lanes]);
  // The tab stop: the mark last focused, while it stands; else the first.
  const stopAt = Math.max(0, ticks.findIndex((m) => m.tick === stop));
  const focusAt = (i: number) => bar.current?.querySelectorAll<HTMLButtonElement>('button')[i]?.focus();
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[e.key];
    const i = ticks.findIndex((m) => String(m.tick) === (e.target as HTMLElement).dataset.tick);
    if (!step || i < 0) return;
    e.preventDefault();
    e.stopPropagation();
    focusAt(step(i, ticks.length));
  };
  // Entered from outside (Tab, Shift+Tab): on the mark at or before the time shown, so the arrows start from now.
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (bar.current?.contains(e.relatedTarget as Node | null)) return;
    const now = timelineTick(useStore.getState());
    let i = 0;
    while (i + 1 < ticks.length && ticks[i + 1].tick <= now) i++;
    if (ticks[i] && String(ticks[i].tick) !== (e.target as HTMLElement).dataset.tick) focusAt(i);
  };
  if (ticks.length === 0) return null;
  return (
    <div ref={bar} className="strip-marks" role="toolbar" aria-label="Events" onKeyDown={onKeyDown} onFocus={onFocus}>
      {ticks.map((m, i) => (
        <button
          key={m.tick}
          type="button"
          tabIndex={i === stopAt ? 0 : -1}
          aria-label={names[i].name}
          data-tick={m.tick}
          style={{ '--at': Math.min(1, Math.max(0, m.tick / duration)).toFixed(4), top: `${boxes[i].top}px`, height: `${boxes[i].height}px` } as CSSProperties}
          onFocus={() => {
            setStop(m.tick);
            onMark(m.tick, names[i].tip);
          }}
          onBlur={() => onMark(null)}
          onClick={() => {
            // The notice says where the jump landed: the tip gives way to it, so it shows and is read (rule 4, D1).
            onMark(null);
            void jumpTo(m.tick);
          }}
        />
      ))}
    </div>
  );
});

/**
 * The marked event nearest `x` px along a strip `width` px wide, within `HOVER_PX`, and where its mark is: with three lanes,
 * only a mark in the lane at `y` px down the strip (`laneAt`; none in a gap), and with one, any.
 */
function nearest(x: number, y: number, width: number, duration: number, lanes: number): { event: SimEvent; x: number } | null {
  const lane = laneAt(y, lanes, stripHeightPx(lanes));
  if (lanes > 1 && lane === null) return null;
  let best: SimEvent | null = null;
  let bestD = HOVER_PX;
  for (const e of useStore.getState().events) {
    const mark = markOf(e);
    if (!mark || (lane !== null && LANE_OF[mark] !== lane)) continue;
    const d = Math.abs(stripX(e.tick, duration, width, THUMB_PX) - x);
    if (d <= bestD) {
      best = e;
      bestD = d;
    }
  }
  return best ? { event: best, x: stripX(best.tick, duration, width, THUMB_PX) } : null;
}

/**
 * The timeline's event ticks (spec §7.5) in three lanes over the scrubber (design §4.3, F32), top to bottom: Tracks
 * (confirmations in the unknown yellow, a lost track as a small red square, a likely duplicate's drop as a muted tick),
 * Custody (handoffs in friendly blue) and Orders (inputs the station applied, in the operator's intent), folded into one
 * below 720 px tall (C10), on a band that shows how far the timeline has been simulated. Hovering a mark names its event,
 * and hovering a lane where it holds no mark names the lane, in the notice line; a click jumps to the mark (`jumpTo`,
 * F34), as `[` and `]` do, and so does a mark's button from the keyboard (`MarkButtons`), whose focus the tip names too.
 * Names follow the lens (`own` under View as). No part of it subscribes to the frames: the marks follow the event list,
 * the band the horizon at 2 Hz, and a hover reads the list when the pointer moves.
 */
export function EventStrip() {
  const duration = useStore((s) => s.session?.durationTicks ?? 1);
  const tickHz = useStore((s) => s.session?.tickHz ?? 10);
  // The session's age threshold, which an event's words may name; with no session there are no events to describe.
  const staleAfterS = useStore((s) => s.session?.stale_after_s ?? Number.NaN);
  const lanes = useLanes();
  // A mark's tip (its tick), or a lane's name (no tick).
  const [tip, setTip] = useState<{ x: number; text: string; tick: number | null } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  // A mark's button took the focus (its tip), or left it, or asked a jump (none: the notice takes the line).
  const onMark = useCallback(
    (tick: number | null, text?: string) => {
      const w = strip.current?.clientWidth ?? 0;
      setTip(tick === null || text === undefined || w === 0 ? null : { x: stripX(tick, duration, w, THUMB_PX), tick, text });
    },
    [duration],
  );
  const tipEl = useRef<HTMLSpanElement>(null);
  // The tip gives way to a new notice (D1: one text at a time, the latest; review I-2), as `[` or `]` pressed on a focused
  // mark brings, so the notice shows and its live region speaks it; and to a switch of lens or of the drone viewed, whose
  // names it was made in (review I-1). It comes back as the pointer moves or the focus moves to a mark.
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if ((s.jumpSeq !== p.jumpSeq && s.jumpNote !== null) || s.lens !== p.lens || s.viewDrone !== p.viewDrone) setTip(null);
      }),
    [],
  );
  // Centred on its mark and held inside the strip: never under the event buttons.
  useLayoutEffect(() => {
    const el = tipEl.current;
    if (el && tip && el.parentElement) el.style.left = `${tipLeft(tip.x, el.offsetWidth, el.parentElement.clientWidth)}px`;
  }, [tip]);

  /** Where the pointer stands on the strip, px from its top left, and its width. */
  const pointer = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, width: r.width };
  };
  const hit = (e: MouseEvent<HTMLDivElement>) => {
    const p = pointer(e);
    return nearest(p.x, p.y, p.width, duration, lanes);
  };

  return (
    <div
      className={`event-strip${tip ? ' tipped' : ''}${tip !== null && tip.tick !== null ? ' over-mark' : ''}`}
      onMouseMove={(e) => {
        const p = pointer(e);
        const h = nearest(p.x, p.y, p.width, duration, lanes);
        if (h) {
          if (h.event.tick !== tip?.tick || h.x !== tip.x) {
            // Its track by station number, from the log the hover read (F38); under View as by its identity alone.
            const s = useStore.getState();
            const at = numberIndex(s.events).at;
            setTip({ x: h.x, tick: h.event.tick, text: `${formatClock(h.event.tick, tickHz)} · ${describe(h.event, at, staleAfterS, s.lens === 'view')}` });
          }
          return;
        }
        // No mark there: over a lane, the lane's name at the pointer (design §4.3); in a gap, or folded, nothing.
        const lane = laneAt(p.y, lanes, stripHeightPx(lanes));
        if (lane === null) setTip(null);
        else if (tip?.tick !== null || tip.text !== LANE_NAMES[lane] || tip.x !== p.x) setTip({ x: p.x, tick: null, text: LANE_NAMES[lane] });
      }}
      onMouseLeave={() => setTip(null)}
      onClick={(e) => {
        // To the mark the hover named: its lane's first mark at its tick, not the tick's first in any lane (review m-3).
        const h = hit(e);
        if (h) void jumpTo(h.event.tick, LANE_OF[markOf(h.event)!]);
      }}
      ref={strip}
    >
      <Simulated duration={duration} />
      <Marks duration={duration} lanes={lanes} />
      <MarkButtons duration={duration} lanes={lanes} tickHz={tickHz} staleAfterS={staleAfterS} onMark={onMark} />
      {tip && (
        <span ref={tipEl} className="strip-tip" role="tooltip">
          {tip.text}
        </span>
      )}
    </div>
  );
}
