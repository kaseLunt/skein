import { ellipseInto } from '../scene/ellipse';
import { trackCell } from '../scene/symbolGeometry';
import { custodiansPastSlots, custodyClass, isStale, needsMark } from '../scene/trackState';
import { usableView, viewAgeAt } from '../scene/viewLens';
import { selectedTrackRow } from '../state/selection';
import type { SkeinState } from '../state/store';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { DroneInfo, SessionInfo, TerrainHeader, TrackId, ViewTrack } from '../transport/types';
import { alertLog, custodyOpenAt } from './alerts';
import type { Fact } from './Card';
import { agoFact, fromGsText, heldSince, measuredText, motionText, positionFact, trackSummary, trackSummaryTitle } from './cardText';
import { type UtmFrame, utmFrameOf } from './mgrs';
import { NIS_95, nisTitle } from './nis';
import { type HistoryLine, identityHistory, trackHistory } from './trackHistory';
import { numberIndex, numberName, originText, ownName, trackName } from './trackNames';
import { custodyText, trackSnapshot, vehicleHeldBy } from './trackSnapshot';
import { queriedDrone } from './useSelectionQuery';

/*
 * The track card's words and facts (design §4.7, F20, F38), by lens (design §5): in Picture and Truth the ground station's
 * record of the track, by its station number; under View as the viewed drone's own record, by its own identity, and nothing
 * of the station's. Pure: `TrackPanel` reads this alone, so `viewLens.test.ts` poisons the rest through it.
 */

/** What the track card reads from the store: these alone, so the lens decides what reaches it. */
export type TrackCardStore = Pick<SkeinState, 'lens' | 'viewDrone' | 'viewResult' | 'curr' | 'events' | 'coordFormat'> & {
  /** The query of the drone the selection asks (`queriedDrone`: the track's custodian by the station's links), usable now. */
  info: DroneInfo | null;
};
/** What it reads from the session. */
export type TrackCardSession = Pick<SessionInfo, 'tickHz'> & { scenario: Pick<SessionInfo['scenario'], 'ground_station'>; terrain: { header: TerrainHeader } };

/** A chip in the card's header: `HIGH` in the neutral ink; a condition the operator should see in the attention ink. */
export interface TrackChip {
  text: string;
  tone: 'neutral' | 'attention';
}

export interface TrackCard {
  /** Whose record the card shows: the ground station's (Picture, Truth), or the viewed drone's own (View as). */
  source: 'station' | 'own';
  /** Whether that record holds the track at the time shown. When not, `summary` says so (or `fresh` that it asks), no more. */
  found: boolean;
  /** `T039` by the station's number, else its own identity (`D12·#3`); under View as always its own identity. */
  name: string;
  /** The map's symbol for it (its atlas cell), inked by its age in the map's two inks (`trackColorInto`). */
  glyph: { cell: number; age: number } | null;
  chips: TrackChip[];
  /** How fresh its figures are, under the eyebrow; null when there is no record to date. */
  fresh: string | null;
  summary: string | null;
  /** The summary's tooltip: what its time means and what restarts it, while it carries one (`trackSummaryTitle`); else null. */
  summaryTitle: string | null;
  facts: Fact[];
  /** The covariance the 2σ glyph draws, m², and its 1σ semi-axes, m. */
  covariance: { cee: number; cen: number; cnn: number; major: number; minor: number } | null;
  /** The station's log of it, newest first: custody takes and handoffs, and its merges. Null under View as: no drone keeps it. */
  history: HistoryLine[] | null;
  identity: HistoryLine[] | null;
  /** Its HIGH flag in the record shown; the station's slot line under the facts when HIGH. */
  high: boolean;
  highLine: string | null;
}

const NO_TRACKS = new Float32Array(0);

/** `2 slots`, `1 slot`. */
const slotsText = (n: number) => `${n} slot${n === 1 ? '' : 's'}`;
const named = (ids: number[]) => ids.map((d) => `D${d}`).join(', ');

/** The 2σ semi-axes of a position covariance, rounded to the meter: `24 × 9 m (2σ)`. */
function uncertainty(cee: number, cen: number, cnn: number): { text: string; major: number; minor: number } {
  const s = ellipseInto({ major: 0, minor: 0, angle: 0 }, cee, cen, cnn, 1);
  return { text: `${(2 * s.major).toFixed(0)} × ${(2 * s.minor).toFixed(0)} m (2σ)`, major: s.major, minor: s.minor };
}

/** A card with no record of the track to show: its name, and why there is nothing more. */
function absent(source: TrackCard['source'], name: string, fresh: string | null, summary: string | null): TrackCard {
  return { source, found: false, name, glyph: null, chips: [], fresh, summary, summaryTitle: null, facts: [], covariance: null, history: null, identity: null, high: false, highLine: null };
}

/** What the Custodians fact's value means, where a figure alone would not say. */
const CUSTODY_TITLE = 'Drones holding it in custody, against the slots the drones give it (two when high priority or in a priority-2 area)';
const HANDING_TITLE = 'No custodian yet: the drone handing it over watches until the next custodian reports (make-before-break)';
const OVERLAP_TITLE =
  "More drones hold it than it has slots: a handover under way, the new custodian holding before the old one lets go (make-before-break); drones that claimed it in the same round, until each hears the other; or drones each holding their own track of the vehicle, which the ground station's picture joins into one. The summary above names the drones.";

/**
 * Track selection `sel`'s card (design §4.7, F20) as the lens allows (design §5):
 * - **Picture and Truth:** the station's record of the track that shows the selection at the time shown, by the one rule
 *   every reader follows (`selectedTrackRow`, `showsTrack`): the track holding the station number it was selected under,
 *   under whatever identity it holds then, so the card and the map never name two tracks. Named by that number at every
 *   tick, so the card never changes identity: when no track holds it at the time shown, it says so for that number. A
 *   numberless selection goes by its identity, named by the number the log gave it by then. Who holds it by the one holder rule
 *   (`holders.ts`), so the card, the list, the map and the HUD agree, a track only a handover reaches reading held, handing
 *   over (Task 4 review n-2); its chips by the list rows' rules; eight facts, Truth adding the evaluator's vehicle; its custody
 *   history and its merges from the log; the fused identity only as the Origin fact (F38).
 * - **View as:** the viewed drone's own record of the track (`DroneView`): its own identity, estimate, age, the claims it knows
 *   and its copy of the intent's HIGH; no station number, link, slot count, custodian's filter, log or evaluator. A track it
 *   does not hold is not in its picture; before its query arrives (or with another drone's), the card asks.
 */
export function trackCard(sel: TrackId & { number?: number }, s: TrackCardStore, session: TrackCardSession): TrackCard {
  const tick = s.curr?.tick ?? 0;
  const frame = utmFrameOf(session.terrain.header);
  const gs = session.scenario.ground_station;
  if (s.lens === 'view') return ownCard(sel, s, session, frame);
  const tracks = s.curr?.tracks ?? NO_TRACKS;
  const row = selectedTrackRow(sel, tracks, Math.floor(tracks.length / TRACK_STRIDE), false);
  const id: TrackId = row < 0 ? sel : { origin: tracks[row * TRACK_STRIDE + TRACK.origin], seq: tracks[row * TRACK_STRIDE + TRACK.seq] };
  const t = row < 0 ? trackSnapshot(null, id.origin, id.seq) : trackSnapshot(s.curr, id.origin, id.seq);
  const name = sel.number ? numberName(sel.number) : trackName(sel, t.found ? t.number : numberIndex(s.events).at(sel, tick));
  if (!t.found) return absent('station', name, null, 'Not in the operator picture at the time shown.');
  const stale = isStale(t.age);
  const cls = custodyClass({ custody: t.holders, handover: t.handing }, t.slots);
  const held = cls !== 'unheld';
  // One condition chip, as the label and the row read it (ruling 3): unheld, else stale, else short of its slots.
  const condition = cls === 'unheld' ? 'UNHELD' : stale ? 'STALE' : cls === 'short' ? `SHORT ${t.holders.length} OF ${t.slots}` : null;
  const chips: TrackChip[] = [...(t.high ? [{ text: 'HIGH', tone: 'neutral' as const }] : []), ...(condition ? [{ text: condition, tone: 'attention' as const }] : [])];
  // The custodian's own filter: the drone the selection's poller asks, its answer once it is usable at the tick shown.
  const asked = s.curr ? queriedDrone({ kind: 'track', ...id }, s.curr.links) : null;
  const nis = asked === null ? 'no custodian to ask' : s.info?.id !== asked ? `asking D${asked}…` : `NIS ${s.info.record.nis === null ? '—' : s.info.record.nis.toFixed(1)} at D${asked} · 95 % bound ${NIS_95.toFixed(2)}`;
  const u = uncertainty(t.cee, t.cen, t.cnn);
  const handingOnly = t.holders.length === 0 && t.handing.length > 0;
  const facts: Fact[] = [
    positionFact(t.e, t.n, frame, s.coordFormat),
    { label: 'Speed', value: motionText(t.speed, t.heading) },
    // T4-HP: drones naming one vehicle differently can leave a high-priority track one custodian short; it shows. Warned
    // by the one custody rule: unheld or short, never a track only a handover reaches (`custodyClass`).
    { label: 'Custodians', value: custodyText(t), warn: cls !== 'met', title: handingOnly ? HANDING_TITLE : custodiansPastSlots(t.holding, t.slots) > 0 ? OVERLAP_TITLE : CUSTODY_TITLE, testId: 'custody-count' },
    { label: 'Uncertainty', value: u.text },
    { label: 'Last measured', value: agoFact(t.age) },
    { label: 'From GS', value: fromGsText(gs, t) },
    // D13: the custodian's current NIS, not a history: a per-track history would need state the ground station does not keep.
    // Across both columns, so the value and its 95 % bound (M1d, cold visitor #12) keep to one line (review m-3).
    { label: 'Filter', value: nis, title: s.info && s.info.id === asked ? nisTitle(s.info.record.nis) : undefined, testId: 'track-nis', wide: true },
    { label: 'Origin', value: originText(id) },
  ];
  if (s.lens === 'truth') facts.push({ label: 'Evaluator', value: (s.curr && vehicleHeldBy(s.curr.vehicles, id.origin, id.seq)) ?? 'no vehicle' });
  // Since when it has been held without a break, as of the tick shown, by the alarms' on-delay (Task 12d fix I2).
  const since = heldSince(s.events, t.number, tick, session.tickHz);
  return {
    source: 'station',
    found: true,
    name,
    // Its attention mark by the one rule (`needsMark`), its custody entry's included, read at the tick shown as the map's
    // symbol and the list row read it (F44; C5): the readers agree on the short triangle.
    glyph: { cell: trackCell({ held, high: t.high, mark: needsMark(held, stale, t.number > 0 && custodyOpenAt(alertLog(s.events, session.tickHz), t.number, tick)) }), age: t.age },
    chips,
    fresh: `measured ${agoFact(t.age)}`,
    summary: trackSummary({ ...t, handover: t.handing }, since, session.tickHz),
    summaryTitle: trackSummaryTitle(t.holders, since),
    facts,
    covariance: { cee: t.cee, cen: t.cen, cnn: t.cnn, major: u.major, minor: u.minor },
    history: trackHistory(s.events, t.number, 6, tick),
    identity: identityHistory(s.events, t.number, tick),
    high: t.high,
    highLine: t.high ? `HIGH PRIORITY · ${slotsText(t.slots)}` : null,
  };
}

/** The viewed drone's own record of track `id` (View as; design §5), from its query alone, predicted to the tick shown. */
function ownCard(id: TrackId, s: TrackCardStore, session: TrackCardSession, frame: UtmFrame | null): TrackCard {
  const name = ownName(id);
  const view = usableView(s.viewResult, s.curr)?.view;
  // Never another drone's record: the query must be the viewed drone's, and answer for the tick shown.
  if (!view || view.id !== s.viewDrone) return absent('own', name, 'asking…', null);
  const r: ViewTrack | undefined = view.tracks.find((t) => t.confirmed && t.id.origin === id.origin && t.id.seq === id.seq);
  if (!r) return absent('own', name, null, `Not in D${view.id}'s picture at the time shown.`);
  // As the View-as stage draws it (`advanceView`): moved on by its own velocity from the query's tick, never back, and aged
  // in whole ticks (`viewAgeAt`), so its glyph steps to stale on the tick the map's symbol does (Task 2 review m-5).
  const ticks = Math.max(0, (s.curr?.tick ?? view.tick) - view.tick);
  const ahead = ticks / session.tickHz;
  const [e, n, age] = [r.e + r.ve * ahead, r.n + r.vn * ahead, viewAgeAt(r.age_s, ticks, 1 / session.tickHz)];
  const speed = Math.hypot(r.ve, r.vn);
  const heading = ((Math.atan2(r.ve, r.vn) * 180) / Math.PI + 360) % 360;
  // The claims it knows on the track, by drone, in the order it holds them; HIGH as its own copy of the intent says.
  const claimed = [...new Set(view.claims.filter((c) => c.slot && c.slot.track.origin === id.origin && c.slot.track.seq === id.seq).map((c) => c.holder))];
  const high = view.intent.high.some((h) => h.origin === id.origin && h.seq === id.seq);
  const u = uncertainty(r.cee, r.cen, r.cnn);
  const motion = measuredText(age, speed, heading);
  return {
    source: 'own',
    found: true,
    name,
    // The drone's own record: no station entry, so no short mark.
    glyph: { cell: trackCell({ held: claimed.length > 0, high, mark: needsMark(claimed.length > 0, isStale(age), false) }), age },
    chips: high ? [{ text: 'HIGH', tone: 'neutral' }] : [],
    fresh: `measured ${agoFact(age)}`,
    summary: `In D${view.id}'s record, ${claimed.length > 0 ? `claimed by ${named(claimed).replace(/, (?=D\d+$)/, ' and ')}` : 'unclaimed'}. ${motion}`,
    summaryTitle: null,
    facts: [
      positionFact(e, n, frame, s.coordFormat),
      { label: 'Speed', value: motionText(speed, heading) },
      { label: 'Claimed by', value: claimed.length > 0 ? named(claimed) : 'none it knows of' },
      { label: 'Uncertainty', value: u.text },
      { label: 'Last measured', value: agoFact(age) },
      { label: 'From GS', value: fromGsText(session.scenario.ground_station, { e, n }) },
    ],
    covariance: { cee: r.cee, cen: r.cen, cnn: r.cnn, major: u.major, minor: u.minor },
    history: null,
    identity: null,
    high,
    highLine: null,
  };
}
