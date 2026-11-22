import { flyTo } from '../scene/CameraRig';
import { lensContact } from '../scene/contact';
import { findFleet } from '../scene/frameCache';
import { cellCenter } from '../scene/searchGrid';
import { droneCell } from '../scene/symbolGeometry';
import { answersFor, answersKey, stationAnswersKey, usableInfo } from '../state/queryRule';
import { type SkeinState, useStore } from '../state/store';
import { ACTIVITY_CODE, FLEET, FLEET_STRIDE, type Frame, TRACK_STRIDE, droneState } from '../transport/frame';
import type { Activity, DroneInfo, RadioReport, SessionInfo, TerrainHeader } from '../transport/types';
import { CardActions, CardHead, CardSection, CardTable, type Fact, Facts } from './Card';
import { agoFact, altitudeFact, droneSummary, fromGsText, motionText, positionFact } from './cardText';
import { RELAY_WORD, ageClock } from './labels';
import { formatClock } from './format';
import { ChosenEarlierIcon, ChosenIcon, CenterOnIcon } from './icons';
import { appliedAreas, areaSources, stageAreas } from './intent';
import { NO_POSITION, heldName, taskText } from './lists';
import { utmFrameOf } from './mgrs';
import { NIS_95, nisBoundText, nisTitle } from './nis';
import { FIGURE_HZ } from './rates';
import { CLAIMED_CAPTION, type WhyRow, agoText, areaAt, choiceOf, claimedByText, reasonText, scoreOf, slotName, speedText, whyRows } from './reasonText';
import { Sparkline } from './Sparkline';
import { RELAY_REASON, RELAY_TASK, climbHead, climbReasons, climbSummary, ownClimb, radioCardData, radioFacts, rosterCard, stationCard, stationClimbLine } from './stationCard';
import { SymbolGlyph } from './SymbolGlyph';
import { droneCardNames, ownName } from './trackNames';
import { shallowEqual, useSampled } from './useSampled';

const CHIP: Record<Activity, string> = {
  Idle: 'IDLE',
  Patrol: 'PATROL',
  Search: 'SEARCH',
  Custody: 'CUSTODY',
  Handover: 'HANDOVER',
};

/** What the card's eyebrow says a drone is: one of the operator's own, in the air (its affiliation is known; a vehicle's is not). */
const EYEBROW = 'Drone · friendly air';

/** Why View as leaves out the report's age: the ground station's fleet picture holds it, not the drone (M16). */
const STATION_ONLY = 'The ground station’s fleet picture holds it, not the drone: View as shows the drone’s own record alone';

/** The widest score bar, px: the best option's. */
const BAR_PX = 120;

/** What the drone card reads from the store, besides its drone's query: these alone, so the lens decides what reaches it. */
export type DroneCardStore = Pick<SkeinState, 'lens' | 'viewDrone' | 'viewResult' | 'curr' | 'events' | 'pending' | 'coordFormat'>;
/** What it reads from the session. */
export type DroneCardSession = Pick<SessionInfo, 'tickHz' | 'forecast_s' | 'search'> & {
  scenario: Pick<SessionInfo['scenario'], 'areas' | 'ground_station'>;
  terrain: { header: TerrainHeader };
};

/** The drone card's words and facts (design §4.7, F20, F21), as `droneCard` reads them. */
export interface DroneCard {
  /** Its activity, from its own decision record: the glyph and the chip. */
  activity: Activity;
  /** How fresh the figures are, under the eyebrow. */
  fresh: string;
  summary: string;
  facts: Fact[];
  /** WHY: the reason for its last change, and how long ago. The relay's: that it holds its place, and since its climb. */
  reason: string;
  since: string;
  /** WHY's sentences for a climbed drone, from its own state (`climbReasons`): why it climbed, and for the relay why it holds. */
  why: string[];
  /** It is its team's relay by its own rule: it weighs no option, so the card shows none. */
  relay: boolean;
  /** WHY's options (`whyRows`): its choice first, then the rest best first; those another drone claims, as it knows, apart. */
  options: WhyRow[];
  held: WhyRow[];
  /** Whether the chosen row is the round's that chose what the drone does now (`choiceOf`). */
  current: boolean;
  note: string | null;
  /** The best score, the full bar. */
  best: number;
  /** KNOWS: the claims it knows of. */
  claims: string[];
}

/** The age of drone `id`'s latest report in the station's fleet picture, s, or null when the frame has none. */
function reportAge(curr: Frame | null, id: number): number | null {
  if (!curr) return null;
  const at = findFleet(curr.fleet, curr.fleet.length / FLEET_STRIDE, id);
  return at < 0 ? null : curr.fleet[at * FLEET_STRIDE + FLEET.age];
}

/**
 * The drone card of `info`'s drone (design §4.7, F20), from its query and the store as the lens allows; the one path
 * `DronePanel` reads, so `viewLens.test.ts` poisons the rest through it. Pure.
 * - Its tracks are named by the station number each links to in Picture and Truth, and under View as by the drone's own
 *   identities alone: `DroneInfo.numbers` is the station's knowledge (M16).
 * - WHY names a search cell by the mission areas the drone could have weighed. In Picture and Truth, the scenario's and those
 *   the ground station applied by the tick shown (never one still pending). Under View as, the drone's own copy of the
 *   intent, as the stage and the Areas list draw it (`stageAreas`): the scenario's and the operator's areas it has heard of,
 *   never the station's log (Task 5 review carry); for a drone the lens does not show, the scenario's alone.
 * - The Task fact reads the one holder rule (`holders.ts`) over the station's links in Picture and Truth, in the Drones list's
 *   words; under View as, the drone's own record names it.
 * - The report's age is the station's fleet picture's: shown in Picture and Truth, never under View as.
 * - A climbed drone's own account leads (heal console design; D12: the card of a heard drone is its own record): the relay's
 *   summary, Task and WHY say that it is the relay and why, with no option it will not take; a climbed drone that is not the
 *   relay leads its summary with the climb. The station's reading of the climb is not read here (`stationClimbLine`).
 */
export function droneCard(info: DroneInfo, s: DroneCardStore, session: DroneCardSession): DroneCard {
  const r = info.record;
  const hz = session.tickHz;
  const tick = s.curr?.tick ?? 0;
  const viewing = s.lens === 'view';
  const name = droneCardNames(viewing, info);
  const scenario = session.scenario.areas ?? [];
  const areas = !viewing ? [...scenario, ...appliedAreas(s.events, tick)] : s.viewDrone === info.id ? stageAreas(scenario, areaSources(s)).map((a) => a.area) : scenario;
  const center = (cell: number) => cellCenter(cell, session.search);
  const place = { where: (cell: number) => areaAt(areas, center(cell)) ?? `cell ${cell}`, center, from: { e: info.pos.e, n: info.pos.n } };
  const choice = choiceOf(r, name);
  const { options, held } = whyRows(r, info.id, choice, place, name);
  const age = viewing ? null : reportAge(s.curr, info.id);
  const holds = viewing ? (r.slot ? ownName(r.slot.track) : 'its track') : s.curr ? heldName(s.curr.links, s.curr.tracks, s.curr.tracks.length / TRACK_STRIDE, info.id) : 'its track';
  // M1d's speed (its hovering note and tooltip where it applies), with its grid heading once fast enough to have one.
  const speed = speedText(info);
  const ground = Math.hypot(info.vel.e, info.vel.n);
  const heading = (Math.atan2(info.vel.e, info.vel.n) * 180) / Math.PI;
  const frame = utmFrameOf(session.terrain.header);
  const own = ownClimb(info);
  const summary = droneSummary(r, hz, session.forecast_s, name);
  const facts: Fact[] = [
    positionFact(info.pos.e, info.pos.n, frame, s.coordFormat),
    { label: 'Altitude', value: altitudeFact(info.agl, info.pos.u) },
    { label: 'Speed', value: speed.title === null ? motionText(ground, heading) : speed.text, title: speed.title ?? undefined, testId: 'speed' },
    { label: 'Task', value: own?.relay ? RELAY_TASK : taskText(droneState(ACTIVITY_CODE[r.activity]), holds) },
    { label: 'From GS', value: fromGsText(session.scenario.ground_station, info.pos) },
    viewing ? { label: 'Last report', value: '—', title: STATION_ONLY } : { label: 'Last report', value: age === null ? '—' : agoFact(age) },
  ];
  return {
    activity: r.activity,
    fresh: viewing ? 'its own record, at the time shown' : age === null ? 'no report yet' : `report ${agoFact(age)}`,
    summary: own === null ? summary : own.relay ? climbSummary(own, hz) : `${climbSummary(own, hz)} ${summary}`,
    facts,
    reason: own?.relay ? RELAY_REASON : reasonText(r.reason, r.activity, name),
    since: own?.relay ? `climbed ${agoText((tick - own.climb.tick) / hz)} (${formatClock(own.climb.tick, hz)})` : `${agoText((tick - r.last_change_tick) / hz)} (${formatClock(r.last_change_tick, hz)})`,
    why: own === null ? [] : climbReasons(own),
    relay: own?.relay ?? false,
    // The relay bids for nothing: its record's options are ones it will not take, and no round chose one.
    options: own?.relay ? [] : options,
    held: own?.relay ? [] : held,
    current: choice.current,
    note: own?.relay ? null : choice.note,
    best: Math.max(1e-9, ...r.alternatives.map(scoreOf)),
    claims: r.claims.map((c) => `${c.slot ? slotName(c.slot, name) : 'no slot'} → D${c.holder} · bid ${c.bid.toFixed(2)}`),
  };
}

/** One option of the WHY list: what it is, its score and bar, the chosen one marked; its factors only while shown (F21). */
function OptionRow({ row, current, best, factors }: { row: WhyRow; current: boolean; best: number; factors: boolean }) {
  const cls = row.chosen ? (current ? 'chosen' : 'chosen stale') : '';
  return (
    <li className={cls}>
      <span className="what">
        <span className="mark" aria-hidden="true">
          {row.chosen ? current ? <ChosenIcon /> : <ChosenEarlierIcon /> : null}
        </span>
        {/* The mark in words, for assistive technology: the icon is hidden from it. */}
        {row.chosen && <span className="visually-hidden">{current ? 'Chosen: ' : 'Chosen that round: '}</span>}
        {row.what}
        {row.heldBy !== null && <span className="muted"> · {claimedByText(row.heldBy, row.heldBid)}</span>}
      </span>
      <span className="score">{row.score.toFixed(2)}</span>
      <span className="bar" style={{ width: `${Math.max(2, Math.round((BAR_PX * row.score) / best))}px` }} />
      {factors && <span className="factors">{row.factors}</span>}
    </li>
  );
}

/**
 * A drone's card (design §4.7, F20; M2 §9, D12, OD28), chosen by the landed engine frame's contact for the drone as the lens
 * shows it (`lensContact`): a heard drone's live card (`HeardCard`; under View as always, the viewed drone's own record), a
 * silent drone's station card, frozen at its last heartbeat (`SilentCard`), or a never-heard drone's roster card
 * (`RosterCard`). The contact is read as a string, so a frame re-renders the panel only when it changes. Each card is a
 * component of its own, so no hook is called conditionally; a frame that turns the drone silent (or heard) swaps one for the
 * other, and a focused action that goes with it hands the focus to the card's heading (`rescuesFocus`, S2). The panel's
 * caption, the slot and the back control are `Panel`'s, unchanged.
 */
export function DronePanel({ id }: { id: number }) {
  const contact = useStore((s) => (s.curr ? lensContact(s.lens, s.curr.contact, id) : 'heard'));
  if (contact === 'silent') return <SilentCard id={id} />;
  if (contact === 'never') return <RosterCard id={id} />;
  return <HeardCard id={id} />;
}

/**
 * A heard drone's card (design §4.7, F20; spec §6.7, §7.4): its header (the map's symbol, `D12`, its activity, how fresh its
 * report is), a summary that says plainly what it does and why, six facts, then WHY (F21): the reason for its last change,
 * and the options it weighed at its latest allocation round, its choice first and marked, the rest best first, those another
 * drone claims, as it knows, apart (`whyRows`, cold visitor #3); each option's math under Show factors, which stays open for
 * the next drone (R14). Then the claims it knows, its filter's NIS since the selection, in Picture and Truth its Radio
 * section once the station answers for it (when it last heard the station, M2a), and its actions: View as, Center on,
 * Footprint.
 * Its words and facts come from `droneCard`, as the lens allows; its figures change once a second (`FIGURE_HZ`, D4), those
 * its drone's query answers (position, altitude, speed, From GS, the options, the NIS figure) among them, though the query
 * lands twice a second: the footprint and the NIS trace, graphics, follow every answer, while words wait for their tick.
 * The station's answer comes through the same sample, never a live selector. Under the radio its WHY can name cells by
 * areas the drone has not received yet; the note that would say so is carried to M2c (U8).
 */
function HeardCard({ id }: { id: number }) {
  // Which answers the card shows (`answersKey`): a change reads its figures again at once, so "asking…" ends as the first
  // answer lands, paused too, and a landed seek shows at once; a later answer about the same drone waits for the next read.
  const answers = useStore((s) => answersKey(s, id));
  // The NIS trace, a graphic, takes every answer (D4: geometry at the queries' rate; the figure beside it once a second).
  const nis = useStore((s) => s.nisSamples);
  const session = useStore((s) => s.session)!;
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const coordFormat = useStore((s) => s.coordFormat);
  const showFootprint = useStore((s) => s.showFootprint);
  const toggleFootprint = useStore((s) => s.toggleFootprint);
  const setLens = useStore((s) => s.setLens);
  const open = useStore((s) => s.factorsOpen.drone);
  const toggleFactors = useStore((s) => s.toggleFactors);
  // The frame, the log, the View-as query and the drone's own query once a second: a frame carrying events, or an answer
  // about the same drone, does not re-render the card. The drone's answer only at the tick it answers for (`usableInfo`);
  // after a seek, "asking…" until it lands. The lens and the drone it shows are read live and sampled anew at a switch, so
  // no word of the lens before outlives it. The station's answer about it (its Radio section) by the same rule
  // (`answersFor`): a text figure, shown by the first read after it lands.
  const sampled = useSampled(
    () => {
      const s = useStore.getState();
      return {
        curr: s.curr,
        events: s.events,
        pending: s.pending,
        viewResult: s.viewResult,
        info: s.droneInfo?.id === id ? usableInfo(s.droneInfo, s.curr) : null,
        station: s.stationInfo?.id === id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null,
      };
    },
    FIGURE_HZ,
    shallowEqual,
    answers,
  );
  const info = sampled.info;
  if (!info) return <CardHead glyph={null} name={`D${id}`} eyebrow={EYEBROW} fresh="asking…" />;
  const card = droneCard(info, { ...sampled, lens, viewDrone, coordFormat }, session);
  // The View-as stage draws the drone query alone: no footprint there to show.
  const viewing = lens === 'view';
  const viewingThis = viewing && viewDrone === id;
  const radio = radioCardData(lens, id, sampled.curr?.tick ?? 0, sampled.station, sampled.viewResult?.view);
  // Its climb as the map shows it in this lens (heal console design, items 2 and 3): the chip and the glyph's chevron are
  // the station's reading in Picture and Truth (its last heartbeat's flag and the station's own radio), the drone's own
  // under View as. The station's reading in words stands under the drone's own account, by name.
  const shownAt = sampled.curr?.tick ?? 0;
  const head = climbHead(lens, id, shownAt, sampled.station, ownClimb(info));
  const atStation = stationClimbLine(lens, id, shownAt, sampled.station, info.climb != null);
  const rows = (list: WhyRow[]) => list.map((row) => <OptionRow key={row.index} row={row} current={card.current} best={card.best} factors={open} />);
  return (
    <>
      <CardHead
        glyph={<SymbolGlyph cell={droneCell(droneState(ACTIVITY_CODE[card.activity]), false, false, head.climbed)} ink="friendly" size={28} />}
        name={`D${id}`}
        eyebrow={EYEBROW}
        chips={
          // The relay's chip stands where another drone's reads CUSTODY or SEARCH.
          <span className={`chip ${head.relay ? 'relay' : card.activity.toLowerCase()}`} data-testid="activity">
            {head.relay ? RELAY_WORD : CHIP[card.activity]}
          </span>
        }
        fresh={card.fresh}
      />
      <p className="card-summary" data-testid="summary">
        {card.summary}
      </p>
      {atStation && (
        <p className="card-note muted" data-testid="station-climb">
          {atStation}
        </p>
      )}
      <Facts facts={card.facts} />
      <CardSection
        title="Why"
        action={
          // The relay weighs no option: nothing to show factors for.
          card.relay ? undefined : (
            <button type="button" className="btn quiet" aria-expanded={open} aria-controls="why-options" data-testid="show-factors" onClick={() => toggleFactors('drone')}>
              {open ? 'Hide factors' : 'Show factors'}
            </button>
          )
        }
      >
        <p data-testid="reason">
          {card.reason} <span className="muted">· {card.since}</span>
        </p>
        {card.why.map((sentence) => (
          <p key={sentence} data-testid="climb-why">
            {sentence}
          </p>
        ))}
        {!card.relay && (
          <>
            <p className="muted small">Options weighed at its latest allocation round (once a second): its choice, then the rest best first</p>
            <div id="why-options" data-testid="alternatives">
              <ol className="alternatives">{rows(card.options)}</ol>
              {card.held.length > 0 && (
                <>
                  <p className="muted small held-caption" data-testid="held-options">
                    {CLAIMED_CAPTION}
                  </p>
                  <ol className="alternatives held">{rows(card.held)}</ol>
                </>
              )}
            </div>
          </>
        )}
        {card.note && (
          <p className="note" data-testid="choice-note">
            {card.note}
          </p>
        )}
      </CardSection>
      <CardSection title="Knows">
        <details>
          <summary>
            {card.claims.length} {card.claims.length === 1 ? 'claim' : 'claims'}
          </summary>
          <ul className="claims">
            {card.claims.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </details>
      </CardSection>
      <CardSection title="Filter">
        <p className="nis" data-testid="nis" title={nisTitle(info.record.nis)}>
          NIS {info.record.nis === null ? '—' : info.record.nis.toFixed(1)} <Sparkline values={nis} label="NIS since selected" band={NIS_95} />{' '}
          <span className="muted small">since selected</span>
        </p>
        <p className="muted small" data-testid="nis-bound">
          {nisBoundText()}
        </p>
      </CardSection>
      {/* When it last heard the station, as its last heartbeat reported (M2a): the station's knowledge, Picture and Truth only. */}
      {radio && (
        <CardSection title="Radio">
          <Facts facts={radioFacts(radio, session.tickHz)} testId="radio-facts" />
          <RadioNeighbors report={radio.radio} tick={sampled.curr?.tick ?? 0} hz={session.tickHz} own={viewing} />
        </CardSection>
      )}
      {/* Sensing and supervision only: see as the drone sees, bring it into view, show what its sensor covers. None sends an input. */}
      <CardActions>
        <button type="button" className="btn quiet" aria-pressed={viewingThis} data-testid="view-as" title="Its own knowledge on the stage (3)" onClick={() => setLens(viewingThis ? 'picture' : 'view')}>
          View as D{id}
        </button>
        {/* "Center on", the C2 word for moving the view (Task 6 review m-6): on a drone's card "Fly to" could read as an order. */}
        <button type="button" className="btn quiet" data-testid="center-on" aria-label={`Center on D${id}`} title={`Center the view on D${id} (F)`} onClick={() => flyTo({ kind: 'selection' })}>
          <CenterOnIcon /> Center on
        </button>
        {/*
         * Under View as `aria-disabled`, not disabled, as the timeline's Prev and Next are: `3` pressed with the focus here
         * keeps it here, never dropping it to the page (the final review's I-1). Pressed so, it does nothing.
         */}
        <button
          type="button"
          className="btn quiet"
          aria-pressed={showFootprint}
          aria-disabled={viewing}
          title={viewing ? 'Not drawn under View as: the stage shows the drone’s own coverage' : 'What its sensor could observe now'}
          data-testid="show-footprint"
          onClick={() => !viewing && toggleFootprint()}
        >
          Footprint
        </button>
      </CardActions>
    </>
  );
}

/**
 * A silent drone's card (M2 §9, D12, U8), Picture and Truth: the station's record, frozen at its last heartbeat (`stationCard`),
 * under the banner `Out of contact · last 0:42 — as last heard at the station`. Its words and facts read once a second as the
 * drone card's do (D4), the station's answer reaching it through that sample alone, never a live selector; until the first
 * answer, `asking the station…`. Its head: the map's silent glyph (the friendly hue at its silent tone), the `OUT OF
 * CONTACT` chip and what it was doing, both in the text ink, so the only blue on the head is the glyph's (OD22). No WHY,
 * KNOWS or FILTER: the live record is View as's alone (`factorsOpen` untouched). Its actions are M1.5b's three: View as,
 * Center on (to the symbol where the station holds it), Footprint (the station's cells, `footprintAnswer`).
 */
function SilentCard({ id }: { id: number }) {
  // Which station answer the card shows (`stationAnswersKey`): its first, a landed seek and a lens switch read it at once.
  const answers = useStore((s) => stationAnswersKey(s, id));
  const session = useStore((s) => s.session)!;
  const coordFormat = useStore((s) => s.coordFormat);
  const showFootprint = useStore((s) => s.showFootprint);
  const toggleFootprint = useStore((s) => s.toggleFootprint);
  const setLens = useStore((s) => s.setLens);
  const sampled = useSampled(
    () => {
      const s = useStore.getState();
      return { info: s.stationInfo?.id === id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null };
    },
    FIGURE_HZ,
    shallowEqual,
    answers,
  );
  const info = sampled.info;
  if (!info) return <CardHead glyph={null} name={`D${id}`} eyebrow={EYEBROW} fresh="asking the station…" />;
  const card = stationCard(info, { coordFormat }, session);
  return (
    <>
      <CardHead
        glyph={<SymbolGlyph cell={droneCell(droneState(ACTIVITY_CODE[card.activity]), true, false, card.climbed)} ink="friendly-silent" size={28} />}
        name={`D${id}`}
        eyebrow={EYEBROW}
        chips={
          <>
            <span className="chip neutral" data-testid="contact-chip">
              OUT OF CONTACT
            </span>
            <span className="chip neutral" data-testid="activity">
              {CHIP[card.activity]}
            </span>
          </>
        }
        fresh={`last report ${formatClock(info.reported_tick, session.tickHz)}`}
      />
      <p className="card-banner" data-testid="contact-banner">
        {card.banner}
      </p>
      <p className="card-summary" data-testid="summary">
        {card.summary}
      </p>
      <Facts facts={card.facts} />
      <CardSection title="Radio">
        <Facts facts={radioFacts(info, session.tickHz)} testId="radio-facts" />
        <RadioNeighbors report={info.radio} tick={info.tick} hz={session.tickHz} own={false} />
      </CardSection>
      {/* Sensing and supervision only, as the heard drone's card: none sends an input. */}
      <CardActions>
        <button type="button" className="btn quiet" aria-pressed={false} data-testid="view-as" title="Its own knowledge on the stage (3)" onClick={() => setLens('view')}>
          View as D{id}
        </button>
        <button type="button" className="btn quiet" data-testid="center-on" aria-label={`Center on D${id}`} title={`Center the view on D${id} (F)`} onClick={() => flyTo({ kind: 'selection' })}>
          <CenterOnIcon /> Center on
        </button>
        <button type="button" className="btn quiet" aria-pressed={showFootprint} title="What its sensor could observe from where the station holds it" data-testid="show-footprint" onClick={() => toggleFootprint()}>
          Footprint
        </button>
      </CardActions>
    </>
  );
}

/**
 * A never-heard drone's card (OD28), Picture and Truth: roster facts alone (`rosterCard`), no record to date, so no `fresh`
 * line. Center on and Footprint cannot act, with no position reported: M1.5b's pattern for a control that cannot act
 * (`aria-disabled`, never `disabled`, which would drop the focus to the page and show no tooltip in most browsers; the final
 * review's I-1), so pressed, each does nothing and keeps the focus. View as is M1.5b's: the drone's own record has a place.
 */
function RosterCard({ id }: { id: number }) {
  const session = useStore((s) => s.session)!;
  const setLens = useStore((s) => s.setLens);
  const card = rosterCard(id, session);
  return (
    <>
      <CardHead
        glyph={<SymbolGlyph cell={droneCell('search', true)} ink="friendly-silent" size={28} />}
        name={`D${id}`}
        eyebrow={EYEBROW}
        chips={
          <span className="chip neutral" data-testid="contact-chip">
            NO REPORT
          </span>
        }
      />
      <p className="card-summary" data-testid="summary">
        {card.summary}
      </p>
      <Facts facts={card.facts} />
      <CardActions>
        <button type="button" className="btn quiet" aria-pressed={false} data-testid="view-as" title="Its own knowledge on the stage (3)" onClick={() => setLens('view')}>
          View as D{id}
        </button>
        <button type="button" className="btn quiet" data-testid="center-on" aria-disabled={true} aria-label={`Center on D${id}: no position reported`} title={NO_POSITION} onClick={() => {}}>
          <CenterOnIcon /> Center on
        </button>
        <button type="button" className="btn quiet" data-testid="show-footprint" aria-disabled={true} aria-pressed={false} title={NO_POSITION} onClick={() => {}}>
          Footprint
        </button>
      </CardActions>
    </>
  );
}

/** Neighbors come from the exact knowledge selected by the surrounding Radio section. */
function RadioNeighbors({ report, tick, hz, own }: { report: RadioReport | null; tick: number; hz: number; own: boolean }) {
  if (!report?.neighbors.length) return null;
  const caption = own ? 'Own neighbors' : 'Reported neighbors';
  return <details className="radio-neighbors"><summary>{caption}</summary><CardTable caption={caption} columns={['Node', 'Received', 'Last heard']} rows={report.neighbors.map((n) => ({ key: n.node, cells: [n.node === 0 ? 'Station' : `D${n.node}`, `${n.received_dbm.toFixed(1)} dBm`, `${ageClock((tick - n.heard_tick) / hz)} ago`] }))} /></details>;
}
