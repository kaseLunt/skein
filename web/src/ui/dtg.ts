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

/**
 * The DTG's tooltip: the playhead's full form first (the compact strip shows `301405Z` alone), what it is, and when the
 * session began; when the URL's `?epoch=` was refused (`ignored`), it says so, so a mistyped link never fails silently.
 */
export function dtgTitle(epochMs: number, tick: number, hz: number, ignored = false): string {
  const title = `${dtg(epochMs, tick, hz)}: the Zulu date-time group of the playhead. The session began ${dtg(epochMs, 0, 1)} (UTC); T+ counts from it.`;
  return ignored ? `${title} The URL's ?epoch= is not an ISO 8601 time with Z or an offset: epoch ignored; session start used.` : title;
}

/** The ISO 8601 date and time with `Z` or a `±hh:mm` offset, whole: its calendar fields, seconds and fractions optional. */
const ISO_INSTANT = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;

/**
 * The epoch a URL fixes, `?epoch=2026-09-30T13:59:50Z` (the whole ISO 8601 form, with `Z` or an offset), in ms; null for
 * none or one refused: without a zone (`Date.parse` would read it as local time), in another form (`Date.parse` takes
 * `1Z` as 2001), or naming no moment (30 February, which `Date.parse` rolls over to 2 March; hour 25). An offset's `+`
 * written unencoded reaches the page as a space (`URLSearchParams` reads `+` so), and is read back as `+`.
 */
export function epochParam(search: string): number | null {
  const raw = new URLSearchParams(search).get('epoch');
  if (raw === null) return null;
  const v = raw.replace(/ (\d\d:\d\d)$/, '+$1');
  const m = ISO_INSTANT.exec(v);
  if (!m) return null;
  // Its calendar fields name a moment: built in UTC, they come back unchanged (30 February would come back 2 March).
  const asked = m.slice(1, 7).map((f) => Number(f ?? 0));
  const [y, mo, d, h, mi, s] = asked;
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  const back = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()];
  if (back.some((field, i) => field !== asked[i])) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The session's epoch (C11): the URL's `?epoch=` when it names one, else `now`, the moment the session starts; `ignored`
 * when the URL gave one that was refused, which the DTG's tooltip then says (`dtgTitle`).
 */
export function sessionEpoch(search: string, now: number): { epochMs: number; ignored: boolean } {
  const ms = epochParam(search);
  return { epochMs: ms ?? now, ignored: ms === null && new URLSearchParams(search).has('epoch') };
}
