import { CONTACT, CONTACT_STRIDE, MESH, MESH_STRIDE } from '../transport/frame';
import { ageClock } from './labels';

/** A drone silent this long, s, turns the Mesh readout amber (M2 §9): a status caution, not an identity (M2a Task 12). */
export const MESH_ATTENTION_S = 30;

export interface MeshReadout {
  /** `Mesh 35/50 · 1 group out`; where the strip lacks room (R2's third step), `compact`, `Mesh 35/50`. */
  text: string;
  compact: string;
  /** The display groups out of contact: the count R2's icon-only form shows beside its glyph (none at 0). */
  groups: number;
  title: string;
  attention: boolean;
  /** The drones the station has never heard: in N, with no CONTACT row, position or symbol; `NO REPORT` rows in the Drones list (OD28). */
  neverHeard: number[];
}

/** The drones 1..`fleet` with no CONTACT row: never heard, so nothing to place or group them by. */
export function neverHeard(contact: Float32Array, fleet: number): number[] {
  const known = new Set<number>();
  for (let o = 0; o + CONTACT_STRIDE <= contact.length; o += CONTACT_STRIDE) known.add(contact[o + CONTACT.id]);
  const out: number[] = [];
  for (let id = 1; id <= fleet; id++) if (!known.has(id)) out.push(id);
  return out;
}

/**
 * Whether a drone with no CONTACT row is shown never heard (OD28; pre-flight L-15): once MESH counts a drone silent. MESH
 * counts a never-heard drone silent only once the run passes the contact time (`write_mesh`), so before that
 * `longest_silent_s` is 0: in a run's first seconds every drone is merely not heard yet. False before a MESH row. The one
 * rule `listedNeverHeard` and Truth's drone ghosts (`writeSymbols`, U1) read.
 */
export function namesNeverHeard(mesh: Float32Array): boolean {
  return mesh.length >= MESH_STRIDE && mesh[MESH.longestSilent] > 0;
}

/**
 * The drones to name never heard (OD28; pre-flight L-15): `neverHeard`, once MESH counts a drone silent
 * (`namesNeverHeard`). None before a MESH row. The one rule the Mesh tooltip and the Drones list's `NO REPORT` rows read.
 */
export function listedNeverHeard(mesh: Float32Array, contact: Float32Array): number[] {
  return namesNeverHeard(mesh) ? neverHeard(contact, mesh[MESH.fleet]) : [];
}

/** The status strip's Mesh readout (design §6, U9) from the MESH row and CONTACT; null before a frame carries one. */
export function meshReadout(mesh: Float32Array, contact: Float32Array): MeshReadout | null {
  if (mesh.length < MESH_STRIDE) return null;
  const [heard, fleet, groups, longest] = [mesh[MESH.heard], mesh[MESH.fleet], mesh[MESH.groupsOut], mesh[MESH.longestSilent]];
  const compact = `Mesh ${heard}/${fleet}`;
  const out = `${groups} ${groups === 1 ? 'group' : 'groups'} out`;
  const missing = listedNeverHeard(mesh, contact);
  const title = [
    `${heard} of ${fleet} drones heard`,
    ...(groups > 0 ? [`${out} of contact`] : []),
    ...(longest > 0 ? [`longest silent ${ageClock(longest)}`] : []),
    ...(missing.length > 0 ? [`never heard: ${missing.map((d) => `D${d}`).join(', ')}`] : []),
  ].join(' · ');
  return { text: groups > 0 ? `${compact} · ${out}` : compact, compact, groups, title, attention: longest >= MESH_ATTENTION_S, neverHeard: missing };
}
