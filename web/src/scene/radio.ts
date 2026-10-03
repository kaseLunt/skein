import { CONTACT, CONTACT_STRIDE, FLEET, FLEET_STRIDE, RADIO_LINK_STRIDE } from '../transport/frame';
import type { Frame } from '../transport/frame';
import type { RadioNode, SearchGrid } from '../transport/types';
import type { Lens } from '../state/store';
import { BADGE_BUCKET_PX, BADGE_MIN } from '../ui/labels';
import { MARK, type Marks } from './marks';

/** Drones hidden under one far-tier count badge; selected or degraded drones keep their own labels. */
export function radioBadgeGroups(m: Marks, width: number, height: number, selected: number | null, named: readonly number[]): Map<number, number> {
    const cols = Math.ceil(width / BADGE_BUCKET_PX), rows = Math.ceil(height / BADGE_BUCKET_PX);
    const groups = new Map<number, number>(), counts = new Map<number, number>();
    for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== MARK.drone || !m.visible[i] || m.a[i] === selected || named.includes(m.a[i]) || (m.b[i] & 3) !== 0) continue;
        const x = Math.max(0, Math.min(cols - 1, Math.floor(m.x[i] / BADGE_BUCKET_PX)));
        const y = Math.max(0, Math.min(rows - 1, Math.floor(m.y[i] / BADGE_BUCKET_PX)));
        const cell = y * cols + x;
        groups.set(m.a[i], cell);
        counts.set(cell, (counts.get(cell) ?? 0) + 1);
    }
    for (const [id, cell] of groups) if ((counts.get(cell) ?? 0) < BADGE_MIN) groups.delete(id);
    return groups;
}
/** All Picture radio cues are drawn from received reports, independent of truth buffers. */
export function radioCondition(id: number, contact: Float32Array, nodes: readonly RadioNode[]): 'silent' | 'deaf' | 'jammed' | null {
    for (let o = 0; o < contact.length; o += CONTACT_STRIDE)
        if (contact[o] === id && contact[o + CONTACT.contact] === 1)
            return 'silent';
    const node = nodes.find((n) => n.id === id);
    return node?.jammed ? 'jammed' : node?.deaf ? 'deaf' : null;
}
export function radioLinksFor(lens: Lens, frame: Frame): readonly number[] | Float32Array {
    if (lens === 'truth')
        return frame.radioLinks ?? [];
    return lens === 'picture' ? frame.radio?.links ?? [] : [];
}
/** A link worth drawing: weak, one-way, a bridge, or incident to the selection. */
export function visibleRadioLinks(rows: ArrayLike<number>, selected: number | null): number[] {
    const out: number[] = [];
    for (let o = 0; o < rows.length; o += RADIO_LINK_STRIDE) {
        const flags = rows[o + 4];
        if ((flags & 8) !== 0 || (flags & 3) === 0)
            continue;
        if ((flags & 4) !== 0 || (flags & 3) !== 3 || (flags & 16) !== 0 || rows[o] === selected || rows[o + 1] === selected)
            out.push(o);
    }
    return out;
}
/** A degraded node matters to custody only if no other heard custodian holds the same track. */
export function custodyDependsOn(id: number, contact: Float32Array): boolean {
    let origin = -1, seq = -1;
    for (let o = 0; o < contact.length; o += CONTACT_STRIDE)
        if (contact[o] === id && contact[o + CONTACT.contact] === 0) {
            origin = contact[o + CONTACT.heldOrigin];
            seq = contact[o + CONTACT.heldSeq];
        }
    if (origin < 0)
        return false;
    for (let o = 0; o < contact.length; o += CONTACT_STRIDE)
        if (contact[o] !== id && contact[o + CONTACT.contact] === 0 && contact[o + CONTACT.heldOrigin] === origin && contact[o + CONTACT.heldSeq] === seq)
            return false;
    return true;
}
export function fleetAge(id: number, fleet: Float32Array): number {
    for (let o = 0; o < fleet.length; o += FLEET_STRIDE)
        if (fleet[o] === id)
            return fleet[o + FLEET.age];
    return 0;
}
/** Exact union boundary plus diagonal hatch inside sampled cells; unsampled cells remain blank. */
export function interferenceSegments(cells: readonly number[], grid: SearchGrid, ground: (e: number, n: number) => number): Float32Array {
    const set = new Set(cells);
    const out: number[] = [];
    const s = grid.cell_m;
    const line = (e: number, n: number, e2: number, n2: number) => out.push(e, ground(e, n) + 5, -n, e2, ground(e2, n2) + 5, -n2);
    for (const c of cells) {
        const x = c % grid.cols, y = Math.floor(c / grid.cols), e = x * s, n = y * s;
        if (x === 0 || !set.has(c - 1))
            line(e, n, e, n + s);
        if (x === grid.cols - 1 || !set.has(c + 1))
            line(e + s, n, e + s, n + s);
        if (y === 0 || !set.has(c - grid.cols))
            line(e, n, e + s, n);
        if (y === grid.rows - 1 || !set.has(c + grid.cols))
            line(e, n + s, e + s, n + s);
        line(e, n, e + s, n + s);
    }
    return new Float32Array(out);
}
