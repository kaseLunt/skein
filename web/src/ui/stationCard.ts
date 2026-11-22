import { heightAt } from '../scene/coords';
import { ACTIVITY_CODE, type DroneState, droneState } from '../transport/frame';
import type { Activity, DroneView, FleetGroupFile, RadioReport, StationDroneInfo, TerrainHeader, Vec2 } from '../transport/types';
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

/** A drone's climb as its card says it (heal console design, items 2 and 3): the chip, and one plain sentence; null with no climb to say. */
export interface ClimbCard {
  relay: boolean;
  note: string;
}

/**
 * The station's reading, for Picture and Truth: what its last heartbeat reported and what the station's own radio hears
 * (`StationDroneInfo.climbed`, `relay`). It says nothing the drone did not report: why it climbed is the drone's.
 */
export const RELAY_NOTE = 'Relay: it reported that it climbed, the station hears it directly, and it holds its place so that its team keeps its link to the station.';
export const CLIMBED_NOTE = 'It reported that it climbed. The station does not hear it directly, so it is not the relay: its reports arrive through a teammate.';
/** A silent drone's, in the past tense, as its card is. */
export const CLIMBED_SILENT_NOTE = 'Its last heartbeat reported that it had climbed.';

/** How long a relay stays one without a station heartbeat that names it, s (`skein_autonomy::climb::RELAY_LAPSE_TICKS`, 100 ticks). */
const RELAY_LAPSE_S = 10;

/**
 * The drone's own account, for View as (`DroneView.climb`, `relay`, `teammates`, its own state): when it climbed, and
 * whether it is the relay by its own rule, which asks that it hear a teammate and that a station heartbeat named it within
 * `RELAY_LAPSE_S`. Each sentence is one branch of that rule.
 */
export function ownClimbNote(view: Pick<DroneView, 'climb' | 'relay' | 'teammates'>, hz: number): string | null {
  if (!view.climb) return null;
  const at = `It climbed at ${formatClock(view.climb.tick, hz)}.`;
  const n = view.teammates ?? 0;
  if (view.relay) return `${at} It is its team’s relay: the station’s heartbeat names it and it hears ${n} teammate${n === 1 ? '' : 's'}, so it holds its position.`;
  if (n === 0) return `${at} It is not the relay: it hears no teammate to relay for, so it carries on with its task.`;
  return `${at} It is not the relay: no station heartbeat it heard in the last ${RELAY_LAPSE_S} s names it, so it carries on with its task.`;
}

/**
 * The climb a drone's card shows in `lens`: the station's reading of it in Picture and Truth, its own account under View as.
 * As the Radio section's (`radioCardData`), a missing View-as answer stays empty and never falls back to the station's.
 */
export function climbCardData(lens: 'picture' | 'truth' | 'view', id: number, tick: number, station: StationDroneInfo | null, own: DroneView | undefined, hz: number): ClimbCard | null {
  if (lens === 'view') {
    const note = own?.id === id && own.tick <= tick ? ownClimbNote(own, hz) : null;
    return note === null ? null : { relay: own?.relay ?? false, note };
  }
  if (station?.id !== id || station.tick > tick || !station.climbed) return null;
  return { relay: station.relay, note: station.relay ? RELAY_NOTE : CLIMBED_NOTE };
}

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
