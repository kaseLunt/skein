import { heightAt } from '../scene/coords';
import { ACTIVITY_CODE, type DroneState, droneState } from '../transport/frame';
import type { Activity, Climb, DroneInfo, DroneView, FleetGroupFile, RadioReport, StationDroneInfo, TerrainHeader, Vec2 } from '../transport/types';
import type { Fact } from './Card';
import { altitudeFact, motionText, positionFact } from './cardText';
import { formatClock } from './format';
import { ageClock } from './labels';
import { type CoordFormat, utmFrameOf } from './mgrs';
import { lensName } from './trackNames';

/*
 * The station's cards (M2 §9, D12, OD28), Picture and Truth only: a silent drone's, frozen at its last heartbeat as the
 * station last heard it (`StationDroneInfo`, the `station` query), and a never-heard drone's, from the scenario's roster
 * alone. Under View as the card is the viewed drone's own record (`droneCard`). Pure, so each has its test and
 * `viewLens.test.ts` poisons the rest through them.
 */

export interface StationCard {
  activity: Activity;
  /** Its last heartbeat reported it climbed: the chevron on its glyph, and `CLIMBED_SILENT_NOTE` after its summary. */
  climbed: boolean;
  banner: string;
  summary: string;
  facts: Fact[];
}

export interface StationCardSession {
  tickHz: number;
  terrain: { header: TerrainHeader; heights: Uint16Array };
  scenario: { ground_station: Vec2 };
}

/** What a drone is, by its SIDC (2525D: friend, air, military vertical-takeoff UAV), in words: the roster's class. */
export const ROSTER_CLASS = 'Friend air · UAV, vertical takeoff';

const TASK: Readonly<Record<DroneState, string>> = { custody: 'holding a slot', handover: 'handing a slot over', search: 'searching', idle: 'idle' };
const ago = (info: StationDroneInfo, hz: number) => ageClock((info.tick - info.reported_tick) / hz);

/**
 * What its last heartbeat said it was doing: its slot, else its activity. The slot is named by M1.5c's one track namer
 * (`lensName`, S6) with no station number: a silent drone's slot is matched to no operator track (`held_track` is null),
 * so the namer gives its own identity, `D12·#3`. The card is Picture and Truth only.
 */
function taskOf(info: StationDroneInfo): string {
  if (info.held) return `${info.held.handover ? 'handing over' : 'holding'} ${lensName(false)(info.held.slot.track, null)}`;
  return TASK[droneState(ACTIVITY_CODE[info.activity])];
}

/** The banner over a silent drone's card (M2 §9, D12), in the past tense; sentence case, as cards are (C14). */
export function stationBanner(info: StationDroneInfo, hz: number): string {
  return `Out of contact · last ${ago(info, hz)} — as last heard at the station`;
}

/**
 * When it last heard the station, as its last heartbeat reported: a heard drone's RADIO section, whose last report is
 * already M1.5b's sixth fact (so not repeated), and a silent card's second-last fact.
 */
export function radioFacts(info: Pick<StationDroneInfo, 'heard_station' | 'radio' | 'deaf'>, hz: number): Fact[] {
  return [
    { label: 'Heard GS', value: info.heard_station === null ? 'never' : formatClock(info.heard_station, hz), title: 'When this drone last heard the ground station, as its last heartbeat reported' },
    { label: 'Noise + interference', value: info.radio?.noise_dbm == null ? 'Not measured' : `${info.radio.noise_dbm} dBm` },
    { label: 'Classification', value: info.radio?.jammed ? 'JAMMED' : info.deaf ? 'DEAF' : 'No degradation reported' },
    { label: 'Neighbors heard', value: String(info.radio?.neighbors.length ?? 0) },
  ];
}

/*
 * A drone's climb on its card (heal console design, items 2 and 3; M2 D12). Two accounts, never mixed:
 * - the drone's own (`OwnClimb`, from its own record's query, `DroneInfo`): a heard drone's card is its own record in every
 *   lens (D12), so its summary, its Task and WHY say its climb and its relay state by its own rule;
 * - the station's (`stationClimbLine`, the chip, the glyph: `StationDroneInfo`), Picture and Truth only: what its last
 *   heartbeat reported and whether the station's own radio hears it, the reading the map, its label and its row show.
 * Where the two differ (the ticks before the drone hears itself named; a climbed drone with no teammate in hearing), the
 * card shows each under its own name.
 */

/** The drone's own account: its climb, whether it is the relay by its own rule, and the teammates it hears. */
export interface OwnClimb {
  climb: Climb;
  relay: boolean;
  teammates: number;
}

/** A drone's own climb from its record's query; null while it is not climbed. */
export function ownClimb(info: Pick<DroneInfo, 'climb' | 'relay' | 'teammates'>): OwnClimb | null {
  return info.climb ? { climb: info.climb, relay: info.relay ?? false, teammates: info.teammates ?? 0 } : null;
}

/** How long a relay stays one without a station heartbeat that names it, s (`skein_autonomy::climb::RELAY_LAPSE_TICKS`, 100 ticks). */
const RELAY_LAPSE_S = 10;
/** The time without the station before the first climb, and before each further one, s (`CLIMB_AFTER_TICKS`, `CLIMB_EVERY_TICKS`). */
const CLIMB_AFTER_S = 10;
const CLIMB_EVERY_S = 20;

/** The relay's Task fact: what it does, in the Drones list's words for a relay. */
export const RELAY_TASK = 'relay · holding its place';
/** The relay's WHY line, where another drone's says what changed its task. */
export const RELAY_REASON = 'Holding its place as the relay';

/**
 * What the card's summary leads with for a climbed drone, by its own state: the relay's is the whole summary (when it
 * climbed, why it is the relay, what it does and what that keeps); a climbed drone that is not the relay says so and why,
 * one branch of its own rule (`Stranded::relay`: a teammate in hearing, and a station heartbeat naming it within
 * `RELAY_LAPSE_S`), and its task's own summary follows.
 */
export function climbSummary(own: OwnClimb, hz: number): string {
  const at = formatClock(own.climb.tick, hz);
  if (own.relay) return `Relay for its team since it climbed at ${at}: the station’s heartbeat names it, so it holds its place and takes no vehicle, and the team keeps its link through it.`;
  if (own.teammates === 0) return `Climbed at ${at}, and not the relay: it hears no teammate to relay for.`;
  return `Climbed at ${at}, and not the relay yet: no station heartbeat it heard in the last ${RELAY_LAPSE_S} s names it.`;
}

/**
 * WHY's sentences for a climbed drone, from its own state. Why it climbed, by the rule it climbed under (`Stranded::step`)
 * and the two counts its `Climb` holds: the time without the station (`CLIMB_AFTER_S`, and `CLIMB_EVERY_S` more for each
 * teammate climbed before it, `rank`), and its rank among the drones it heard (`heard`, itself among them): lowest of
 * those not climbed, searchers before custodians and then by the value of the task. For the relay, why it holds: the
 * relay rule.
 */
export function climbReasons(own: OwnClimb): string[] {
  const { rank, heard } = own.climb;
  const quiet = `${CLIMB_AFTER_S + CLIMB_EVERY_S * rank} s or more had passed without the station`;
  const order = 'searchers before custodians, then by the value of the task';
  const climbed =
    heard <= 1
      ? `Why it climbed: ${quiet}, and it heard no teammate, so the climb was its own to make.`
      : rank === 0
        ? `Why it climbed: ${quiet}, and of the ${heard} drones it heard, itself among them, it ranked lowest: ${order}.`
        : `Why it climbed: ${quiet} with ${rank} of the ${heard} drones it heard, itself among them, already climbed; of the rest it ranked lowest: ${order}.`;
  if (!own.relay) return [climbed];
  const n = own.teammates;
  return [climbed, `Why it holds its place: a station heartbeat it heard in the last ${RELAY_LAPSE_S} s names it and it hears ${n} teammate${n === 1 ? '' : 's'}, so it is the relay: their reports reach the station through it, and it bids for no vehicle.`];
}

/** The station's answer about drone `id` that a card may show at `tick`: its own drone's, and not from a later tick. */
function stationAt(lens: 'picture' | 'truth' | 'view', id: number, tick: number, station: StationDroneInfo | null): StationDroneInfo | null {
  return lens !== 'view' && station?.id === id && station.tick <= tick ? station : null;
}

/**
 * The station's reading of the climb, said under its own name beside the drone's account (Picture and Truth; none under
 * View as, and none while neither side has a climb): what its last heartbeat reported and whether the station's own radio
 * hears it, which is what the map's chevron and `RELAY` show. `ownClimbed` only chooses whether a station with no climb
 * reported is worth a line: the words are the station's fields alone.
 */
export function stationClimbLine(lens: 'picture' | 'truth' | 'view', id: number, tick: number, station: StationDroneInfo | null, ownClimbed: boolean): string | null {
  const s = stationAt(lens, id, tick, station);
  if (s === null) return null;
  if (s.relay) return 'At the station: its last heartbeat reported the climb and the station hears it directly, so the map names it RELAY.';
  if (s.climbed) return 'At the station: its last heartbeat reported the climb, but the station does not hear it directly, so the map does not name it RELAY.';
  return ownClimbed ? 'At the station: no heartbeat has reported the climb yet.' : null;
}

/**
 * How the card's head shows the climb, as the map shows the drone in that lens: `relay`, its chip reads `RELAY`;
 * `climbed`, its glyph carries the chevron. The station's reading in Picture and Truth, whatever the drone's own account;
 * the drone's own under View as.
 */
export function climbHead(lens: 'picture' | 'truth' | 'view', id: number, tick: number, station: StationDroneInfo | null, own: OwnClimb | null): { relay: boolean; climbed: boolean } {
  if (lens === 'view') return { relay: own?.relay ?? false, climbed: own !== null };
  const s = stationAt(lens, id, tick, station);
  return { relay: s?.relay ?? false, climbed: s?.climbed ?? false };
}

/** A silent drone's, in the past tense, as its card is. */
export const CLIMBED_SILENT_NOTE = 'Its last heartbeat reported that it had climbed.';

/** A missing View-as answer stays empty; it never falls back to station knowledge. */
export function radioCardData(lens: 'picture' | 'truth' | 'view', id: number, tick: number, station: StationDroneInfo | null, own: DroneView | undefined): { radio: RadioReport | null; heard_station: number | null; deaf: boolean } | null {
  const data = lens === 'view' ? own?.id === id && own.tick <= tick ? own : null : station?.id === id && station.tick <= tick ? station : null;
  return data ? { radio: data.radio ?? null, heard_station: data.heard_station ?? null, deaf: data.deaf ?? false } : null;
}

/** A silent card's last fact: when the station last heard it, and how long ago. */
export function lastReportFact(info: StationDroneInfo, hz: number): Fact {
  return { label: 'Last report', value: `${formatClock(info.reported_tick, hz)} · ${ago(info, hz)} ago`, testId: 'last-report' };
}

/** A silent drone's card from the station's record alone (D12): its last heartbeat's fields, frozen. Pure. */
export function stationCard(info: StationDroneInfo, s: { coordFormat: CoordFormat }, session: StationCardSession): StationCard {
  const hz = session.tickHz;
  const frame = utmFrameOf(session.terrain.header);
  const ground = heightAt(session.terrain.header, session.terrain.heights, info.pos.e, info.pos.n);
  const heardGs = info.heard_station === null ? 'never' : formatClock(info.heard_station, hz);
  return {
    activity: info.activity,
    climbed: info.climbed,
    banner: stationBanner(info, hz),
    summary: `When last heard, at ${formatClock(info.reported_tick, hz)}, it was ${taskOf(info)}. It had heard the station at ${heardGs}.${info.climbed ? ` ${CLIMBED_SILENT_NOTE}` : ''}`,
    facts: [
      positionFact(info.pos.e, info.pos.n, frame, s.coordFormat),
      { label: 'Altitude', value: altitudeFact(info.pos.u - ground, info.pos.u) },
      { label: 'Speed', value: motionText(Math.hypot(info.vel.e, info.vel.n), (Math.atan2(info.vel.e, info.vel.n) * 180) / Math.PI) },
      { label: 'Task', value: taskOf(info) },
      lastReportFact(info, hz),
    ],
  };
}

/** Drone `id`'s fleet group in the scenario's roster (ids from 1, in group order, D23), its 0-based index and the group count; null outside the fleet. */
export function fleetGroupOf(fleet: FleetGroupFile | FleetGroupFile[], id: number): { index: number; of: number; group: FleetGroupFile } | null {
  const groups = Array.isArray(fleet) ? fleet : [fleet];
  let end = 0;
  for (let i = 0; i < groups.length; i++) {
    end += groups[i].count;
    if (id >= 1 && id <= end) return { index: i, of: groups.length, group: groups[i] };
  }
  return null;
}

/**
 * A never-heard drone's card (OD28): roster facts only, from the scenario, the station's plan of its own fleet: its class
 * and the tasking its fleet group was given (the group's policy, `patrol` when the file names none). It takes no record,
 * so no drone truth can reach it. Pure.
 */
export function rosterCard(id: number, session: { scenario: { fleet: FleetGroupFile | FleetGroupFile[] } }): { summary: string; facts: Fact[] } {
  const g = fleetGroupOf(session.scenario.fleet, id);
  const policy = g?.group.policy ?? 'patrol';
  const tasking = g === null ? 'not in the roster' : g.of === 1 ? policy : `${policy} · fleet group ${g.index + 1} of ${g.of}`;
  return {
    summary: `No report from D${id} yet: the station knows it from the roster alone.`,
    facts: [
      { label: 'Class', value: ROSTER_CLASS },
      { label: 'Tasking', value: tasking, title: "Its fleet group's policy in the scenario: what it was sent to do, not what it does now" },
      { label: 'Last report', value: 'none', testId: 'last-report' },
    ],
  };
}
