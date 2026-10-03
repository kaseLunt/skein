/*
 * The Zulu date-time group beside `T+` (standards ruling 5; 2525D field W's short form): the playhead's instant from the
 * session's real UTC start, so it is a fact rather than an invented date. It runs at the playback rate, which the rate chip
 * beside it declares. Pure; the strip draws it from the clock's own sample (`useClockTick`), never a second clock.
 */

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const two = (v: number) => String(v).padStart(2, '0');

/** `301405Z SEP 26` for the epoch `epochMs` (ms, UTC) plus `tick` at `hz`; `compact` gives `301405Z` (below 1500 px). No seconds: they are `T+`'s. */
export function dtg(epochMs: number, tick: number, hz: number, compact = false): string {
  const d = new Date(epochMs + Math.floor((tick * 1000) / hz));
  const day = `${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}Z`;
  return compact ? day : `${day} ${MONTHS[d.getUTCMonth()]} ${two(d.getUTCFullYear() % 100)}`;
}

/** The DTG's tooltip: the playhead's full form first (the compact strip shows `301405Z` alone), what it is, and when the session began. */
export function dtgTitle(epochMs: number, tick: number, hz: number): string {
  return `${dtg(epochMs, tick, hz)}: the Zulu date-time group of the playhead. The session began ${dtg(epochMs, 0, 1)} (UTC); T+ counts from it.`;
}

/**
 * The epoch a URL fixes, `?epoch=2026-09-30T13:59:50Z` (ISO 8601 with `Z` or an offset), in ms; null for none, one without
 * a zone (`Date.parse` would read it as local time) or one that does not parse.
 */
export function epochParam(search: string): number | null {
  const v = new URLSearchParams(search).get('epoch');
  if (v === null || !/(?:Z|[+-]\d\d:\d\d)$/.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}
