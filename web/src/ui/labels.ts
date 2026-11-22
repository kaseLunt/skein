import { isStale } from '../scene/trackState';
import { droneState } from '../transport/frame';
import { formatClock } from './format';
import { numberName, trackName } from './trackNames';

/*
 * What each label says and how much it matters (spec §9 rules 4, 5 and 7; design direction §3).
 * Pure: `LabelLayer` turns these into placed DOM labels every frame.
 */

/** Detail follows zoom: metres per pixel at the focus decides the tier. */
export type Tier = 'far' | 'mid' | 'near';

export function tierOf(mpp: number): Tier {
  if (mpp > 16) return 'far';
  if (mpp > 5) return 'mid';
  return 'near';
}

/** Label priorities: higher wins space; low hides first. */
export const PRIORITY = {
  selected: 10,
  high: 8,
  /** An untracked ghost (design §4.5): just below a selected or HIGH label, hidden last among the rest. */
  untracked: 7,
  alert: 6,
  /**
   * A grouped silent drone's own label (`D46` over `LAST 1:00`, today at the near tier only): its alert rides on its group's
   * label (`4 OUT` over `LAST 0:42`, at `alert`), as design batch Q1 left it out of the cluster badges for that label, so it
   * places after its group's and above every held label. Under `alert`, it takes no cover pass (`COVER_PRIORITY`), yielding
   * to crowding rather than standing on a fellow member's symbol, and it never counts as a hidden alert (`countsHidden`) when
   * it finds no place (the controller's ruling on M2a Task 13: Far Valleys' near-tier crowding).
   */
  grouped: 5.5,
  /** An area the operator just drew, pending at the ground station: its name is on its label alone. */
  areaPending: 5,
  held: 4,
  area: 3,
  station: 3,
  search: 2,
  ghost: 1,
  /**
   * The exercise boundary's label: below every label but the grid's, so it hides first among them (design §4.4 F15). Below
   * a label the selection dims too: the label layer takes 2 off those (a dimmed search label's stands at 0), and the
   * boundary's is never dimmed.
   */
  boundary: -2,
  /** The MGRS grid's figures (D3): below the boundary's label, so they hide first, never dimmed. */
  grid: -3,
} as const;

/**
 * How a label is inked: line 2 in the attention colour or plain text, or the whole label in truth grey (a truth ghost's:
 * the evaluator's view). No label is drawn in a track's ink: a stale track's words take the attention colour (ruling 3).
 */
export type Tone = 'attention' | 'plain' | 'truth';

export interface LabelText {
  line1: string;
  line2: string;
  tone: Tone;
  priority: number;
  /** Line 1 is an identifier, set in Plex Mono (design §4.2, F8): a drone, track, ghost or the station. */
  mono?: boolean;
  /**
   * Words a screen reader hears straight after line 1, never shown (`visually-hidden`): an area label's figure in words,
   * ` drones inside`, so `Highway corridor · P2 · 44` is heard as `… 44 drones inside` (OD43).
   */
  heard?: string;
}

/**
 * A mission area's map label (OD43): its name and priority as the stage gives them (`areaLabel`: `Highway corridor · P2`,
 * `Junction west · pending`), then the drones inside it, `inside`, the figure the Areas list shows as `44 inside`, from the
 * same count (`dronesInside`): `Highway corridor · P2 · 44`, `Junction watch · P1 · 0`. A pending area reads the same, its
 * figure as its pending row in the Areas list shows it, at its own rank. Heard in words: `44 drones inside`. With none yet
 * (null: under View as, before the frame holds the viewed drone's answer, Task 12e), its name and priority alone.
 */
export function areaLabelText(text: string, inside: number | null, pending: boolean): LabelText {
  const priority = pending ? PRIORITY.areaPending : PRIORITY.area;
  if (inside === null) return { line1: text, line2: '', tone: 'plain', priority };
  return { line1: `${text} · ${inside}`, line2: '', tone: 'plain', priority, heard: inside === 1 ? ' drone inside' : ' drones inside' };
}

/** A time since, `0:12` or `12:05`: whole seconds, minutes unbounded, so it changes at most once a second (rule 7). */
export function ageClock(s: number): string {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** A drone's altitude amplifier on the map (2525D field X): its height above the ground, to 10 m, with its datum. */
export function altitudeAmplifier(aglM: number): string {
  return `${Math.max(0, Math.round(aglM / 10) * 10)} M AGL`;
}

/**
 * A track: named by its station number, `T039` (F38), or by its own identity, `D12·#3`, with none (under View as). Line 2
 * names one condition, the worst (ruling 3): unheld, else stale (from 10 s), else short of its slots, in the attention ink,
 * with `HIGH` after it where set. `1 OF 2` is exact: short means at least one custodian of at most 2 slots.
 */
export function trackLabel(number: number, origin: number, seq: number, ageS: number, held: boolean, high: boolean, short = false): LabelText {
  const line1 = trackName({ origin, seq }, number);
  const priority = high ? PRIORITY.high : PRIORITY.alert;
  const tail = high ? ' · HIGH' : '';
  if (!held) return { line1, mono: true, line2: `UNHELD${tail}`, tone: 'attention', priority };
  if (isStale(ageS)) return { line1, mono: true, line2: `STALE ${ageClock(ageS)}${tail}`, tone: 'attention', priority };
  if (short) return { line1, mono: true, line2: `1 OF 2${tail}`, tone: 'attention', priority };
  if (high) return { line1, mono: true, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high };
  return { line1, mono: true, line2: '', tone: 'plain', priority: PRIORITY.held };
}

/**
 * A truth ghost's label (spec §7.3; design §4.5): `V4`, the vehicle's number in the truth layer (its index from 1), in the
 * evaluator's ink at the lowest priority, so it gives way to every label of the operator picture; untracked (no operator
 * track holds it), `V8` / `NOT IN PICTURE` at `PRIORITY.untracked`, hidden last.
 */
export function ghostLabel(vehicle: number, untracked = false): LabelText {
  return { line1: `V${vehicle + 1}`, mono: true, line2: untracked ? 'NOT IN PICTURE' : '', tone: 'truth', priority: untracked ? PRIORITY.untracked : PRIORITY.ghost };
}

/**
 * A drone ghost's label (U1): its id, `TRUE POSITION` (a map amplifier, C14), in the truth gray at the lowest priority, as a
 * vehicle ghost's. The selected drone's (`aglM`, its true height above the ground, m; null otherwise) adds the altitude
 * amplifier, `TRUE POSITION · 240 M AGL`, at the selection's rank, so it stands beside the drone's own label, whose figure is
 * the station's: where the two differ, the station does not know it (a climb it has not heard of).
 */
export function droneGhostLabel(id: number, aglM: number | null = null): LabelText {
  if (aglM === null) return { line1: `D${id}`, mono: true, line2: 'TRUE POSITION', tone: 'truth', priority: PRIORITY.ghost };
  return { line1: `D${id}`, mono: true, line2: `TRUE POSITION · ${altitudeAmplifier(aglM)}`, tone: 'truth', priority: PRIORITY.selected };
}

/**
 * The lens bar's count of the untracked vehicles no label shows (design §4.5): `2 not in picture`, and nothing at none. The
 * one form of its words: the bar reserves its box with the longest it can read (`StageChrome`), the label layer writes it.
 */
export function notInPictureText(n: number): string {
  return n > 0 ? `${n} not in picture` : '';
}

/**
 * A lost track's label (ruling 4): its number, and `LOST · LAST MEASURED T+04:40` in the text ink (the red is the square's
 * alone: red words on a pill are 5.9:1, under 1472H's 6:1), at the alert priority. Only the operator's lenses draw it.
 */
export function lostLabel(number: number, measuredTick: number, hz: number): LabelText {
  return { line1: numberName(number), mono: true, line2: `LOST · LAST MEASURED ${formatClock(measuredTick, hz)}`, tone: 'plain', priority: PRIORITY.alert };
}

/**
 * An MGRS grid line's label (design §4.4 F16; D3): its figure, `22` or `223` (`gridFigure`), a coordinate, so in Plex Mono,
 * at the grid's priority, the lowest. Map structure: the label layer never dims it.
 */
export const gridLabelText = (figure: string): LabelText => ({ line1: figure, line2: '', tone: 'plain', priority: PRIORITY.grid, mono: true });

/**
 * A drone's altitude figure (spec §7.2) in the lists: its height above the ground under it, to the nearest 10 m, its datum
 * named, `250 m AGL`, as every height the frame shows names one (the map's `250 M AGL`, the card's `249 m AGL · 861 m MSL`,
 * the readout's `612 m MSL`; Task 8 review m-6).
 */
export function altitudeText(aglM: number): string {
  return `${Math.max(0, Math.round(aglM / 10) * 10)} m AGL`;
}

/** Line 2's word for a silent drone's age: a map amplifier, so upper case (2525D §5.3.6; M1.5c's C14). */
export const LAST_WORD = 'LAST';
/**
 * Line 2's word for the relay (heal console design, item 2): a climbed drone the station hears directly, by the station's
 * reading (CONTACT's `climb`; under View as, the drone's own rule). A map amplifier, so upper case.
 */
export const RELAY_WORD = 'RELAY';

/**
 * A drone's label, or `null` when its tier leaves it to a badge: at the far tier every drone is
 * badged; at the middle tier those not holding custody are. At the near tier every drone label
 * carries the altitude amplifier (`250 M AGL`), the only altitude cue on the top-down map, where stalks collapse.
 * The layer asks for the selected drone's label at the near tier, so it has the figure at every tier.
 * A drone the station does not hear (`silentS`, its heartbeat age, s; null while heard) reads `LAST 0:42` in the attention
 * ink at the alert priority, labeled at the middle tier unless `grouped` (its group's label stands for it); `grouped`, at
 * the near tier, at `PRIORITY.grouped`, just below the alert, which its group's label carries.
 * The relay (`relay`: heard, climbed and listed by the station's own radio) reads `RELAY`, in the text ink at a custodian's
 * rank, labeled at the middle tier as a custodian is: it is the drone its team is heard through. Silence and a degraded
 * radio come first, as the more urgent words.
 */
export function droneLabel(id: number, activity: number, aglM: number, tier: Tier, silentS: number | null = null, grouped = false, condition: 'deaf' | 'jammed' | null = null, deafS: number | null = 0, depends = false, relay = false): LabelText | null {
  const line1 = `D${id}`;
  if (silentS !== null) {
    // Out of contact (M2 §9, OD22): `LAST 0:42`, the attention ink, the alert priority. In a group, the middle tier leaves it
    // to the group's label (U4), and where it keeps a label of its own (the near tier) that label ranks just below the alert,
    // its alert riding on its group's (`PRIORITY.grouped`); at the far tier every drone is badged.
    if (tier === 'far' || (tier === 'mid' && grouped)) return null;
    const last = `${LAST_WORD} ${ageClock(silentS)}`;
    return { line1, mono: true, line2: tier === 'near' ? `${last} · ${altitudeAmplifier(aglM)}` : last, tone: 'attention', priority: grouped ? PRIORITY.grouped : PRIORITY.alert };
  }
  // The activity code is the station's, the drone's last-heard activity (CONTACT; under View as the viewed drone's own),
  // classed by `droneState`.
  const state = droneState(activity);
  const holding = state === 'custody' || state === 'handover';
  if (condition !== null) {
    const amplifier = condition === 'jammed' ? 'JAMMED' : deafS === null ? 'DEAF' : `DEAF ${ageClock(deafS)}`;
    // Amber and the alert rank only where a held track depends on this drone (M2 §9); otherwise the rank its activity earns.
    const earned = state === 'handover' ? PRIORITY.alert : holding ? PRIORITY.held : PRIORITY.search;
    return { line1, mono: true, line2: tier === 'near' ? `${amplifier} · ${altitudeAmplifier(aglM)}` : amplifier, tone: depends ? 'attention' : 'plain', priority: depends ? PRIORITY.alert : earned };
  }
  if (tier === 'far' || (tier === 'mid' && !holding && !relay)) return null;
  const altitude = tier === 'near' ? altitudeAmplifier(aglM) : '';
  if (relay && state !== 'handover') {
    return { line1, mono: true, line2: altitude ? `${RELAY_WORD} · ${altitude}` : RELAY_WORD, tone: 'plain', priority: PRIORITY.held };
  }
  if (state === 'handover') {
    return { line1, mono: true, line2: altitude ? `HANDOVER · ${altitude}` : 'HANDOVER', tone: 'plain', priority: PRIORITY.alert };
  }
  return { line1, mono: true, line2: altitude, tone: 'plain', priority: holding ? PRIORITY.held : PRIORITY.search };
}

/** The ground station's label (U12): `GS`, and `MAST 90 M` beneath it while its tethered mast is up (a map amplifier, C14). */
export function stationLabel(mastM: number | null): LabelText {
  return { line1: 'GS', mono: true, line2: mastM === null ? '' : `MAST ${Math.round(mastM)} M`, tone: 'plain', priority: PRIORITY.station };
}

/** An out-of-contact group's label (M2 §9, U4): `4 OUT` over `LAST 0:42`, the newest heartbeat among its drones, at the alert priority. Map amplifiers, so upper case (C14). */
export function groupLabel(count: number, newestS: number): LabelText {
  return { line1: `${count} OUT`, mono: false, line2: `${LAST_WORD} ${ageClock(newestS)}`, tone: 'attention', priority: PRIORITY.alert };
}

/**
 * The badge that stands for a cluster of drones, a map amplifier in upper case (C14): `6 SEARCHING`,
 * `4 CUSTODY · 2 SEARCHING`. Custody counts handovers (still watching, make-before-break); searching
 * counts patrols (M0's brain works its area the same way); idle drones have not decided yet. A drone the station does not
 * hear counts `out` (`3 OUT`; M2a), never by its last-heard activity.
 */
export function badgeText(custody: number, searching: number, idle = 0, out = 0): string {
  const parts: string[] = [];
  if (custody > 0) parts.push(`${custody} CUSTODY`);
  if (searching > 0) parts.push(`${searching} SEARCHING`);
  if (idle > 0) parts.push(`${idle} IDLE`);
  if (out > 0) parts.push(`${out} OUT`);
  return parts.join(' · ');
}

/** Drones cluster into one badge per screen bucket this many px square, from this many drones. */
export const BADGE_BUCKET_PX = 96;
export const BADGE_MIN = 3;
