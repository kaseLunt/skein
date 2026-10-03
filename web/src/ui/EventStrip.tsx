import { type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LINE_PX } from '../scene/lineWidths';
import { COLORS } from '../scene/palette';
import { timelineTick, useStore } from '../state/store';
import type { SimEvent } from '../transport/types';
import { formatClock } from './format';
import { jumpTo } from './jump';
import { FIGURE_HZ } from './rates';
import { type Mark, type StripDrawn, THUMB_PX, describe, eventsToDraw, markName, markOf, markedTicks, stripX, tipLeft } from './timelineMath';
import { numberIndex } from './trackNames';
import { useSampled } from './useSampled';

/** The strip's height and each mark's, CSS px. */
const HEIGHT_PX = 12;
const MARK_H_PX = 8;
/** A hover names the nearest mark within this many px. */
const HOVER_PX = 4;

/** Each mark's colour: its meaning in the palette (the keys list's legend shows them too). */
export const MARK_INK: Readonly<Record<Mark, string>> = {
  detection: COLORS.trackFresh,
  handoff: COLORS.friendly,
  drop: COLORS.alert,
  input: COLORS.selection,
  exercise: COLORS.truth,
};

/**
 * One mark per marked event, on a canvas drawn only when the event list changes: a frame without
 * new events keeps the store's list itself, so this re-renders only when an event arrives, and then
 * draws only the events appended (everything after a resize or a branch). Each tick stands where the
 * slider's thumb stands for it (`stripX`). `data-renders` counts the renders and `data-draws` the
 * drawing passes, for the smoke test.
 */
const Marks = memo(function Marks({ duration }: { duration: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const events = useStore((s) => s.events);
  const [width, setWidth] = useState(0);
  const drawn = useRef<StripDrawn | null>(null);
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
    // Device pixels throughout, marks on whole pixels: each draws its full colour.
    const dpr = window.devicePixelRatio || 1;
    const exercise=events.some((e)=>'ExerciseInput' in e.kind);
    const height = Math.round(HEIGHT_PX * (exercise?2:1) * dpr);
    const plan = eventsToDraw(c.height===height?drawn.current:null, events, width);
    if (!plan) return;
    // Setting the size clears the canvas.
    if (plan.clear) {
      c.width = width;
      c.height = height;
    }
    const w = Math.max(1, Math.round(LINE_PX.eventMark * dpr));
    const h = Math.round(MARK_H_PX * dpr);
    const thumb = THUMB_PX * dpr;
    for (let i = plan.from; i < events.length; i++) {
      const mark = markOf(events[i]);
      if (!mark) continue;
      const top=Math.round(((HEIGHT_PX-MARK_H_PX)/2+(mark==='exercise'?HEIGHT_PX:0))*dpr);
      ctx.fillStyle = MARK_INK[mark];
      ctx.fillRect(Math.round(stripX(events[i].tick, duration, width, thumb) - w / 2), top, w, h);
    }
    drawn.current = { events, width };
    c.dataset.draws = String(++draws.current);
  }, [events, width, duration]);

  return <canvas ref={canvas} data-testid="event-strip" />;
});

/**
 * The simulated span, from the start to the horizon, mapped as the marks are (from half a thumb in):
 * beyond it nothing is known yet. Sampled at 2 Hz.
 */
function Simulated({ duration }: { duration: number }) {
  // The simulated band follows the horizon at the figures' rate (spec §9 rule 7).
  const horizon = useSampled(() => useStore.getState().horizon, FIGURE_HZ);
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
 * Home and End move along it; Enter or Space jumps there (`jumpTo`), and the focus stays on the mark pressed. Invisible but
 * for the focus ring, and transparent to the pointer, whose hover and click the strip handles. `onMark` hears which mark
 * has the focus (null when none), so the strip's tip names it for a sighted keyboard user, and that a jump was asked.
 */
const MarkButtons = memo(function MarkButtons({ duration, tickHz, staleAfterS, onMark }: { duration: number; tickHz: number; staleAfterS: number; onMark: (tick: number | null, text?: string) => void }) {
  const events = useStore((s) => s.events);
  const own = useStore((s) => s.lens === 'view');
  const [stop, setStop] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const ticks = useMemo(() => markedTicks(events), [events]);
  const names = useMemo(() => {
    const at = numberIndex(events).at;
    return ticks.map((m) => ({ name: markName(m.events, at, tickHz, staleAfterS, own), tip: `${formatClock(m.tick, tickHz)} · ${describe(m.events[0], at, staleAfterS, own)}` }));
  }, [events, ticks, tickHz, staleAfterS, own]);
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
          data-lane={m.events.every((e)=>'ExerciseInput' in e.kind)?'exercise':'mission'}
          style={{ '--at': Math.min(1, Math.max(0, m.tick / duration)).toFixed(4) } as CSSProperties}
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

/** The marked event nearest `x` px along a strip `width` px wide, within `HOVER_PX`, and where its mark is. */
function nearest(x: number, width: number, duration: number): { event: SimEvent; x: number } | null {
  let best: SimEvent | null = null;
  let bestD = HOVER_PX;
  for (const e of useStore.getState().events) {
    if (!markOf(e)) continue;
    const d = Math.abs(stripX(e.tick, duration, width, THUMB_PX) - x);
    if (d <= bestD) {
      best = e;
      bestD = d;
    }
  }
  return best ? { event: best, x: stripX(best.tick, duration, width, THUMB_PX) } : null;
}

/**
 * The timeline's event ticks (spec §7.5): one mark per detection (unknown yellow), handoff
 * (friendly blue), drop (the palette's red for a dropped track) and operator input (white), over
 * the scrubber, on a band that shows how far the timeline has been simulated. Hovering a mark names
 * its event; a click jumps to it (`jumpTo`, F34), as `[` and `]` do, and so does a mark's button from the keyboard
 * (`MarkButtons`), whose focus the tip names too. Names follow the lens (`own` under View as). No part of it subscribes to
 * the frames: the marks follow the event list, the band the horizon at 2 Hz, and a hover reads the list when the pointer
 * moves.
 */
export function EventStrip() {
  const exercise=useStore((s)=>s.events.some((e)=>'ExerciseInput' in e.kind));
  const duration = useStore((s) => s.session?.durationTicks ?? 1);
  const tickHz = useStore((s) => s.session?.tickHz ?? 10);
  // The session's age threshold, which an event's words may name; with no session there are no events to describe.
  const staleAfterS = useStore((s) => s.session?.stale_after_s ?? Number.NaN);
  const [tip, setTip] = useState<{ x: number; text: string; tick: number } | null>(null);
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

  const hit = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return nearest(e.clientX - r.left, r.width, duration);
  };

  return (
    <div
      className={`event-strip${exercise?' has-exercise':''}${tip ? ' over-mark' : ''}`}
      onMouseMove={(e) => {
        const h = hit(e);
        if (!h) setTip(null);
        else if (h.event.tick !== tip?.tick || h.x !== tip.x) {
          // Its track by station number, from the log the hover read (F38); under View as by its identity alone.
          const s = useStore.getState();
          const at = numberIndex(s.events).at;
          setTip({ x: h.x, tick: h.event.tick, text: `${formatClock(h.event.tick, tickHz)} · ${describe(h.event, at, staleAfterS, s.lens === 'view')}` });
        }
      }}
      onMouseLeave={() => setTip(null)}
      onClick={(e) => {
        const h = hit(e);
        if (h) void jumpTo(h.event.tick);
      }}
      ref={strip}
    >
      <Simulated duration={duration} />
      <Marks duration={duration} />
      <MarkButtons duration={duration} tickHz={tickHz} staleAfterS={staleAfterS} onMark={onMark} />
      {tip && (
        <span ref={tipEl} className="strip-tip" role="tooltip">
          {tip.text}
        </span>
      )}
    </div>
  );
}
