import { CONTACT, CONTACT_STRIDE, FLEET, FLEET_STRIDE } from '../transport/frame';
import type { RadioNode, SearchGrid } from '../transport/types';
import { BADGE_BUCKET_PX, BADGE_MIN } from '../ui/labels';
import { DRONE_DEAF, DRONE_JAMMED, DRONE_GROUPED, MARK, type Marks } from './marks';

/** Drones hidden under one far-tier count badge; selected or degraded drones keep their own labels. */
export function radioBadgeGroups(m: Marks, width: number, height: number, selected: number | null, named: readonly number[]): Map<number, number> {
    const cols = Math.ceil(width / BADGE_BUCKET_PX), rows = Math.ceil(height / BADGE_BUCKET_PX);
    const groups = new Map<number, number>(), counts = new Map<number, number>();
    for (let i = 0; i < m.count; i++) {
        if (m.kind[i] !== MARK.drone || !m.visible[i] || m.a[i] === selected || named.includes(m.a[i]) || (m.b[i] & (DRONE_DEAF | DRONE_JAMMED | DRONE_GROUPED)) !== 0) continue;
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
    for (let o = 0; o < contact.length; o += CONTACT_STRIDE) {
        if (contact[o] !== id) continue;
        if (contact[o + CONTACT.contact] === 1) return 'silent';
        break;
    }
    const node = nodes.find((n) => n.id === id);
    return node?.jammed ? 'jammed' : node?.deaf ? 'deaf' : null;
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
