import { type CSSProperties, type MouseEvent, memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LINE_PX } from '../scene/lineWidths';
import { COLORS } from '../scene/palette';
import { useStore } from '../state/store';
import type { SimEvent } from '../transport/types';
import { formatClock } from './format';
import { FIGURE_HZ } from './rates';
import { type Mark, type StripDrawn, THUMB_PX, describe, eventsToDraw, markOf, stripX, tipLeft } from './timelineMath';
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
    const plan = eventsToDraw(drawn.current, events, width);
    if (!plan) return;
    // Device pixels throughout, marks on whole pixels: each draws its full colour.
    const dpr = window.devicePixelRatio || 1;
    const height = Math.round(HEIGHT_PX * dpr);
    // Setting the size clears the canvas.
    if (plan.clear) {
      c.width = width;
      c.height = height;
    }
    const w = Math.max(1, Math.round(LINE_PX.eventMark * dpr));
    const h = Math.round(MARK_H_PX * dpr);
    const top = Math.round((height - h) / 2);
    const thumb = THUMB_PX * dpr;
    for (let i = plan.from; i < events.length; i++) {
      const mark = markOf(events[i]);
      if (!mark) continue;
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
 * its event; a click seeks to it. No part of it subscribes to the frames: the marks follow the event
 * list, the band the horizon at 2 Hz, and a hover reads the list when the pointer moves.
 */
export function EventStrip() {
  const duration = useStore((s) => s.session?.durationTicks ?? 1);
  const tickHz = useStore((s) => s.session?.tickHz ?? 10);
  const [tip, setTip] = useState<{ x: number; text: string; tick: number } | null>(null);
  const tipEl = useRef<HTMLSpanElement>(null);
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
      className={`event-strip${tip ? ' over-mark' : ''}`}
      onMouseMove={(e) => {
        const h = hit(e);
        if (!h) setTip(null);
        else if (h.event.tick !== tip?.tick || h.x !== tip.x) {
          // Its track by station number, from the log the hover read (F38).
          const at = numberIndex(useStore.getState().events).at;
          setTip({ x: h.x, tick: h.event.tick, text: `${formatClock(h.event.tick, tickHz)} · ${describe(h.event, at)}` });
        }
      }}
      onMouseLeave={() => setTip(null)}
      onClick={(e) => {
        const h = hit(e);
        if (h) void useStore.getState().seek(h.event.tick);
      }}
    >
      <Simulated duration={duration} />
      <Marks duration={duration} />
      {tip && (
        <span ref={tipEl} className="strip-tip" role="tooltip">
          {tip.text}
        </span>
      )}
    </div>
  );
}
