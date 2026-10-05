import { expect, onTestFinished, test } from 'vitest';
import { dtg, dtgTitle, epochParam, sessionEpoch } from './dtg';

const EPOCH = Date.UTC(2026, 8, 30, 13, 59, 50);

test('the Zulu date-time group of the playhead: DDHHMMZ MON YY from the session’s UTC start, no seconds (2525D field W; ruling 5)', () => {
  expect(dtg(EPOCH, 0, 10)).toBe('301359Z SEP 26');
  expect(dtg(EPOCH, 3100, 10)).toBe('301405Z SEP 26');
  expect(dtg(EPOCH, 3100, 10, true)).toBe('301405Z');
  // It runs at the playback rate, from a real start; months and years roll over in UTC.
  expect(dtg(Date.UTC(2026, 11, 31, 23, 59, 30), 300, 10)).toBe('010000Z JAN 27');
  // The tooltip leads with the playhead's full form, which the compact strip (below 1500 px) shows only as `301405Z`.
  expect(dtgTitle(EPOCH, 3100, 10)).toBe('301405Z SEP 26: the Zulu date-time group of the playhead. The session began 301359Z SEP 26 (UTC); T+ counts from it.');
});

test('read in UTC whatever zone the machine keeps: a reading in local time would move the DTG with the machine (C11)', () => {
  const zone = process.env.TZ;
  onTestFinished(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  // The Chatham Islands keep +13:45 from late September: a local reading changes the day, the hour, the minute and the
  // month, so a machine (or a CI runner) at UTC cannot hide one.
  process.env.TZ = 'Pacific/Chatham';
  expect(new Date(EPOCH).getMonth(), 'the zone took').toBe(9);
  expect([dtg(EPOCH, 3100, 10), dtg(EPOCH, 3100, 10, true)]).toEqual(['301405Z SEP 26', '301405Z']);
  expect(dtgTitle(EPOCH, 0, 10)).toBe('301359Z SEP 26: the Zulu date-time group of the playhead. The session began 301359Z SEP 26 (UTC); T+ counts from it.');
});

test('a URL may fix the epoch (tests, captures, M3’s share links) in UTC or with an offset; local time or anything else falls back (C11)', () => {
  expect(epochParam('?epoch=2026-09-30T13:59:50Z')).toBe(EPOCH);
  expect(epochParam('?epoch=2026-09-30T15:59:50%2B02:00')).toBe(EPOCH);
  // No zone: `Date.parse` would read it as the browser's local time, so the DTG would move with the machine.
  expect([epochParam(''), epochParam('?epoch=soon'), epochParam('?epoch=2026-09-30T13:59:50')]).toEqual([null, null, null]);
  // A zone on something that is no instant (hour 25, month 13) falls back too, rather than starting the clock at NaN.
  expect([epochParam('?epoch=2026-09-30T25:00:00Z'), epochParam('?epoch=2026-13-01T00:00:00Z')]).toEqual([null, null]);
});

test('an offset written unencoded is still read: its `+` reaches the page as a space; the minutes and fractions of the ISO form pass (Task 5 review m-1)', () => {
  expect(epochParam('?epoch=2026-09-30T15:59:50+02:00')).toBe(EPOCH);
  expect(epochParam('?epoch=2026-09-30T06:59:50-07:00')).toBe(EPOCH);
  expect(epochParam('?epoch=2026-09-30T13:59Z')).toBe(EPOCH - 50_000);
  expect(epochParam('?epoch=2026-09-30T13:59:50.250Z')).toBe(EPOCH + 250);
});

test('only the whole ISO form names an epoch: junk `Date.parse` would take (`1Z` as 2001, 30 February as 2 March, an expanded year ending in the plain form as year −2026 or 12026), a lowercase z, an offset without its colon and a spaced date are refused (Task 5 review m-1)', () => {
  const refused = ['1Z', '2026-02-30T00:00:00Z', '2026-09-31T12:00:00Z', '2026-09-30T13:59:50z', '2026-09-30T13:59:50+0200', '2026-09-30%2013:59:50Z', '2026-09-30T13:59:60Z', '-002026-09-30T13:59:50Z', '%2B012026-09-30T13:59:50Z'];
  expect(refused.map((v) => [v, epochParam(`?epoch=${v}`)])).toEqual(refused.map((v) => [v, null]));
});

test('a refused epoch is never silent: the session starts when it starts, and the tooltip says the URL’s epoch was ignored (Task 5 review m-1)', () => {
  expect(sessionEpoch('?seed=1', 5)).toEqual({ epochMs: 5, ignored: false });
  expect(sessionEpoch('?epoch=2026-09-30T13:59:50Z', 5)).toEqual({ epochMs: EPOCH, ignored: false });
  expect(sessionEpoch('?epoch=2026-09-30T15:59:50+02:00', 5)).toEqual({ epochMs: EPOCH, ignored: false });
  expect([sessionEpoch('?epoch=2026-09-30T13:59:50', 5), sessionEpoch('?epoch=1Z', 5), sessionEpoch('?epoch=', 5)]).toEqual(Array(3).fill({ epochMs: 5, ignored: true }));
  expect(dtgTitle(EPOCH, 3100, 10, true)).toBe(
    "301405Z SEP 26: the Zulu date-time group of the playhead. The session began 301359Z SEP 26 (UTC); T+ counts from it. The URL's ?epoch= is not an ISO 8601 time with Z or an offset: epoch ignored; session start used.",
  );
  expect(dtgTitle(EPOCH, 3100, 10, false)).toBe(dtgTitle(EPOCH, 3100, 10));
});
