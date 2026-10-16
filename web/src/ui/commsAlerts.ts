import { collectGroups, newSilentGroups } from '../scene/contact';
import { boxOf } from '../scene/flight';
import type { SkeinState } from '../state/store';
import { CONTACT, CONTACT_STRIDE, FLEET, FLEET_STRIDE } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import type { AlertGo, ExternalEntry } from './alerts';
import { ageClock } from './labels';
import { MESH_ATTENTION_S } from './meshText';

/** Drones heard again within this many seconds of each other share one back-in-contact row. */
export const REGAIN_BATCH_S = 5;

/**
 * `D36-D50` for a run of three or more consecutive ids, `D7, D9` otherwise. The hyphen is ASCII: the alert row sets the
 * name in Plex Mono, which draws no en dash (`fontCoverage.test.ts` holds it).
 */
export function dronesName(ids: number[]): string {
  const s = [...ids].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    if (j - i >= 2) parts.push(`D${s[i]}-D${s[j]}`);
    else for (let k = i; k <= j; k++) parts.push(`D${s[k]}`);
    i = j + 1;
  }
  return parts.join(', ');
}

interface Gather {
  ids: number[];
  newest: number;
  /** Where the landed frame holds its drones: what Go to frames. */
  points: { e: number; n: number }[];
}

const fresh = (newest: number): Gather => ({ ids: [], newest, points: [] });

/**
 * Go to (design §4.9: every entry offers Go to): two or more drones placed, the box round them by M1.5c's one box rule
 * (`boxOf`, S7); one, its point, so the view keeps its scale rather than zoom to a box of no size; none placed (drones the
 * landed frame has no row for), the first drone, which `goTo` selects and centers on. Never an empty box: `goTo` sends a
 * box straight to `flyTo`, which would center one of infinite bounds at NaN.
 */
function goOf(g: Gather): AlertGo {
  if (g.points.length >= 2) return boxOf(g.points);
  if (g.points.length === 1) return { kind: 'point', ...g.points[0] };
  return { kind: 'drone', id: Math.min(...g.ids) };
}

/**
 * The comms rows of the alert queue (design §4.9's M2a rows), as M1.5c's entries from outside the log (S7), pure over the
 * log to the landed tick and the landed frame. Each `key` names its entry, stable across seeks (notes §3.2) and while its
 * condition holds (design §4.9: an entry is kept while it holds, and repeats merge into one open entry): cause, anchor,
 * onset tick. M1.5c's queue acknowledges it by `key@onset` (`AlertEntry.ackKey`: an entry from outside the log annunciates
 * once, at its onset), so an acknowledgment survives seeks and a branch before the onset drops it. `holding` is true for an
 * attention row (its group is silent now):
 * - Attention, one per display group of silent drones (CONTACT's group column, gathered by the display frame's own
 *   `collectGroups`) whose newest heartbeat is `MESH_ATTENTION_S` old or more (FLEET's age), opening that long after it;
 *   it lasts while the group does, and the Info row that follows the heal records it. Its anchor is the member with the
 *   newest heartbeat, the lowest id on a tie: the onset's own drone, so the key outlives the group's label, which the station
 *   moves to its lowest silent member as drones are heard again (Task 12 review I-1);
 * - Info, one per batch of drones heard again within `REGAIN_BATCH_S` of each other after a silence of
 *   `MESH_ATTENTION_S` or more (`ContactRegained`). Its anchor is its opener, the first drone heard again in the log, so
 *   the key holds as the batch fills.
 * Attention rows first, by onset; then Info rows, by onset.
 *
 * Limits: the landed frame carries no lineage of a group (the station regroups every step, and a drone heard again has no
 * last-heard position in the frame), so an Attention key also changes, a new entry counted and said, when (b) its anchor is
 * heard while the others stay out (the rest keyed by their own newest heartbeat), or (c) the group splits and a fragment
 * lacks the anchor; and (m-3) a drone newly silent that joins a group makes the group's newest heartbeat its own, so the
 * row leaves until that drone is `MESH_ATTENTION_S` silent and then opens under it, unacknowledged. A new silence reaching
 * `MESH_ATTENTION_S` is rightly a new entry.
 */
export function commsEntries(events: SimEvent[], contact: Float32Array, fleet: Float32Array, tick: number, hz: number): ExternalEntry[] {
  // CONTACT has a row per FLEET row of the same frame, in the same order.
  const rows = Math.min(Math.floor(contact.length / CONTACT_STRIDE), Math.floor(fleet.length / FLEET_STRIDE));
  const where = new Map<number, number>();
  for (let i = 0; i < rows; i++) where.set(contact[i * CONTACT_STRIDE + CONTACT.id], i * FLEET_STRIDE);
  // The landed frame's display groups, by the one gatherer the outlines, the symbols and the labels read (D-6).
  const g = { contact, contactCount: rows, fleet, fleetCount: rows, ...newSilentGroups(rows) };
  collectGroups(g);
  const out: ExternalEntry[] = [];
  for (let k = 0; k < g.groups; k++) {
    const members = fresh(g.groupAge[k]);
    if (members.newest < MESH_ATTENTION_S) continue;
    // The anchor: the first member, rows ascending by id, whose age is the group's newest. Both are FLEET's f32 age (the
    // group's kept in a `Float32Array`), so the comparison is exact.
    let anchor = -1;
    for (let i = 0; i < rows; i++) {
      if (g.rowGroupIndex[i] !== k) continue;
      const id = contact[i * CONTACT_STRIDE + CONTACT.id];
      members.ids.push(id);
      members.points.push({ e: fleet[i * FLEET_STRIDE + FLEET.e], n: fleet[i * FLEET_STRIDE + FLEET.n] });
      if (anchor < 0 && fleet[i * FLEET_STRIDE + FLEET.age] === g.groupAge[k]) anchor = id;
    }
    const onset = tick - Math.round((members.newest - MESH_ATTENTION_S) * hz);
    const count = `${members.ids.length} ${members.ids.length === 1 ? 'drone' : 'drones'}`;
    out.push({ key: `silent:${anchor}:${onset}`, level: 'attention', onset, name: dronesName(members.ids), message: `out of contact for ${ageClock(members.newest)} · ${count}`, go: goOf(members), holding: true });
  }
  out.sort((a, b) => a.onset - b.onset);
  let batch: (Gather & { onset: number }) | null = null;
  const flush = () => {
    // Keyed by its opener, `ids[0]`: the first regain in the log at the batch's onset tick, whatever joins it after.
    if (batch) out.push({ key: `regained:${batch.ids[0]}:${batch.onset}`, level: 'info', onset: batch.onset, name: dronesName(batch.ids), message: `back in contact after ${ageClock(batch.newest)}`, go: goOf(batch), holding: false });
    batch = null;
  };
  for (const e of events) {
    if (e.tick > tick || !('ContactRegained' in e.kind)) continue;
    const { drone, last } = e.kind.ContactRegained;
    const silentS = (e.tick - last) / hz;
    if (silentS < MESH_ATTENTION_S) continue;
    if (!batch || e.tick - batch.onset > REGAIN_BATCH_S * hz) {
      flush();
      batch = { ...fresh(0), onset: e.tick };
    }
    batch.ids.push(drone);
    batch.newest = Math.max(batch.newest, silentS);
    const f = where.get(drone);
    if (f !== undefined) batch.points.push({ e: fleet[f + FLEET.e], n: fleet[f + FLEET.n] });
  }
  flush();
  out.push(...jammingEntries(events, tick));
  return out;
}

let memo: { key: readonly unknown[]; rows: readonly ExternalEntry[] } | null = null;

/**
 * The comms rows now (S7): `commsEntries` at the landed tick from the store's `landedFrame`, memoized on what it reads, so
 * `alertsNow`'s identity check on its `extra` holds and the bell, the rail and the panel share one reading per change.
 */
export function commsExtra(s: Pick<SkeinState, 'events' | 'landedFrame' | 'landed' | 'session'>): readonly ExternalEntry[] {
  const key = [s.events, s.landedFrame, s.landed, s.session];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.rows;
  const f = s.landedFrame;
  const rows = f && s.session ? commsEntries(s.events, f.contact, f.fleet, s.landed ?? f.tick, s.session.tickHz) : [];
  memo = { key, rows };
  return rows;
}


/** Station-observed episodes; fresh reports never move their onset or acknowledgment identity. */
export function jammingEntries(events: readonly SimEvent[], tick: number): ExternalEntry[] {
  const out: ExternalEntry[] = [];
  const open = new Map<number, ExternalEntry>();
  for (const e of events) {
    if (e.tick > tick) continue;
    if ('InterferenceMeasured' in e.kind) {
      const m = e.kind.InterferenceMeasured;
      out.push({ key: `interference:${m.drone}:${e.tick}`, level: 'info', onset: e.tick, name: `D${m.drone}`, message: 'interference first measured', go: {kind: 'point', e: m.e, n: m.n}, holding: false });
    } else if ('DegradedCustodian' in e.kind) {
      const d = e.kind.DegradedCustodian;
      const entry = open.get(d.drone);
      if (d.active && !entry) {
        const row: ExternalEntry = {key: `degraded:${d.drone}:${e.tick}`, level: 'attention', onset: e.tick, name: `D${d.drone}`, message: 'degraded sole custodian', go: {kind: 'drone', id: d.drone}, holding: true};
        out.push(row);
        open.set(d.drone, row);
      } else if (!d.active && entry) {
        entry.holding = false;
        entry.cleared = e.tick;
        open.delete(d.drone);
      }
    }
  }
  return out;
}
