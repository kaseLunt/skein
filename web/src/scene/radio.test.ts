import { expect, test } from 'vitest';
import type { Frame } from '../transport/frame';
import type { RadioNode } from '../transport/types';
import { interferenceClusters, interferenceSegments, radioBadgeGroups, radioCondition } from './radio';
import { custodyDependsOn } from './holders';
import { MARK, newMarks } from './marks';
import { decodeRadioReport } from '../transport/decode';
const node: RadioNode = { id: 1, noise_dbm: -88, measured_tick: 80, window_start_tick: 60, jammed: true, deaf: false, heard_station: 80, neighbors: [] };
test('Picture classification ignore poisoned world layers and source sites', () => {
    const frame = { radio: { tick: 100, grid: { cols: 2, rows: 2, cell_m: 500 }, raised: [0], nodes: [node], links: [0, 1, 14, 20, 7] }, radioLinks: new Float32Array([99, 100, 999, 999, 3]) } as unknown as Frame;
    const contact = new Float32Array([1, 0, 3, 4, 7, 1, 0, 0]);
    frame.radioLinks!.fill(NaN);
    frame.drones = new Float32Array([NaN]);
    frame.vehicles = new Float32Array([NaN]);
    expect(radioCondition(1, contact, frame.radio!.nodes)).toBe('jammed');
    contact[1] = 1;
    expect(radioCondition(1, contact, frame.radio!.nodes)).toBe('silent');
});
test('only a sole heard custodian needs the amber degraded cue', () => {
    const one = new Float32Array([1, 4, 7, 0, 2, 4, 7, 1]);
    expect(custodyDependsOn(1, one)).toBe(true);
    one[7] = 0;
    expect(custodyDependsOn(1, one)).toBe(false);
});
test('measured region has the union edge and hatches sampled cells only', () => {
    const grid = { cell_m: 500, cols: 3, rows: 3 };
    const single = interferenceSegments([0], grid, () => 0, 'sw-ne'), pair = interferenceSegments([0, 1], grid, () => 0, 'sw-ne');
    expect(single.length / 6).toBe(5);
    expect(pair.length / 6).toBe(8);
    expect([...pair].every(Number.isFinite)).toBe(true);
});

/** Each segment of `interferenceSegments` as `[e0, n0, e1, n1]`, m: back from three.js's (x = e, z = −n). */
const enu = (a: Float32Array) => Array.from({ length: a.length / 6 }, (_, i) => [a[6 * i], -a[6 * i + 2], a[6 * i + 3], -a[6 * i + 5]]);
/** A hatch stroke runs across its cell, east and north both; a union edge along one axis. */
const isHatch = ([e0, n0, e1, n1]: number[]) => e0 !== e1 && n0 !== n1;

test("each hatch runs its own way across every cell, the union edge the same either way: south-west to north-east (the measured region's), north-west to south-east (Truth's footprint's)", () => {
    const grid = { cell_m: 500, cols: 3, rows: 3 };
    // Cell 4, the middle of 3 × 3: 500 to 1000 m east and north. Its four edges, then its one stroke.
    const up = enu(interferenceSegments([4], grid, () => 0, 'sw-ne')), down = enu(interferenceSegments([4], grid, () => 0, 'nw-se'));
    expect(up.slice(0, 4)).toEqual(down.slice(0, 4));
    expect(up.slice(0, 4).filter(isHatch)).toEqual([]);
    expect(up[4]).toEqual([500, 500, 1000, 1000]);
    expect(down[4]).toEqual([500, 1000, 1000, 500]);
    // An L of three cells: one stroke a cell each way, the same eight union edges whichever way the hatch runs.
    const cells = [0, 1, 3];
    const [a, b] = [enu(interferenceSegments(cells, grid, () => 0, 'sw-ne')), enu(interferenceSegments(cells, grid, () => 0, 'nw-se'))];
    expect(a.filter((s) => !isHatch(s))).toEqual(b.filter((s) => !isHatch(s)));
    expect(a.filter((s) => !isHatch(s))).toHaveLength(8);
    expect(a.filter(isHatch)).toEqual([[0, 0, 500, 500], [500, 0, 1000, 500], [0, 500, 500, 1000]]);
    expect(b.filter(isHatch)).toEqual([[0, 500, 500, 0], [500, 500, 1000, 0], [0, 1000, 500, 500]]);
    // Each stroke stands on the ground it crosses, lifted as the edges are.
    const lifted = interferenceSegments([4], grid, (e, n) => e + n, 'nw-se');
    expect(Array.from(lifted.subarray(24, 30))).toEqual([500, 1505, -1000, 1000, 1505, -500]);
});

test('the raised cells split into 4-connected clusters, largest first: two clusters and a cell alone, one only diagonal to another cell, whatever their order in the report', () => {
    // 6 × 4 cells, row by row from the south-west. A 2 × 2 block (7, 8, 13, 14), an L of three (10, 11, 17), and cell 22,
    // which touches 17 only at a corner: no edge shared, so a cluster of its own.
    const grid = { cell_m: 500, cols: 6, rows: 4 };
    expect(interferenceClusters([22, 17, 7, 10, 14, 8, 11, 13], grid)).toEqual([[7, 8, 13, 14], [11, 10, 17], [22]]);
    expect(interferenceClusters([], grid)).toEqual([]);
});

test('clusters of one size go lowest first cell first, whatever their order in the report; a cell reported twice counts once', () => {
    const grid = { cell_m: 500, cols: 5, rows: 5 };
    expect(interferenceClusters([18, 19, 7, 2], grid)).toEqual([[2, 7], [18, 19]]);
    expect(interferenceClusters([19, 18, 18, 2, 7, 7], grid)).toEqual([[2, 7], [18, 19]]);
});

test("a cluster on the grid's east edge never joins the next row's west end, though their indices run on", () => {
    // 4 × 3: cell 3 ends the bottom row and 4 starts the next; 3, 7 and 11 run up the east edge, 11 the top row's last.
    const grid = { cell_m: 500, cols: 4, rows: 3 };
    expect(interferenceClusters([3, 4, 7, 11], grid)).toEqual([[7, 3, 11], [4]]);
    // The west edge likewise: 4 and 8 run up it, 3 and 7 stand at the east edge of the rows below them.
    expect(interferenceClusters([8, 3, 4, 7], grid)).toEqual([[3, 7], [4, 8]]);
});

test('within each cluster the cells nearest its centroid come first, a tie by the lower index', () => {
    // A row of five: the middle first, then out from it, the west of each pair first.
    expect(interferenceClusters([1, 2, 3, 4, 5], { cell_m: 500, cols: 7, rows: 1 })).toEqual([[3, 2, 4, 1, 5]]);
    // An L of five on 5 × 5, its centroid (0.6, 0.6) in cells: the two cells beside the corner, the corner, then the ends;
    // the label stands by the bend, not on the cell the report lists first.
    expect(interferenceClusters([0, 1, 2, 5, 10], { cell_m: 500, cols: 5, rows: 5 })).toEqual([[1, 5, 0, 2, 10]]);
});

test('far-tier links inside one count badge omit only unlabelled members', () => {
    const m = newMarks();
    m.count = 5;
    for (let i = 0; i < m.count; i++) { m.kind[i] = MARK.drone; m.a[i] = i + 1; m.visible[i] = 1; m.x[i] = 50; m.y[i] = 50; }
    m.b[4] = 3;
    const groups = radioBadgeGroups(m, 1000, 800, 4, []);
    expect([...groups.keys()]).toEqual([1, 2, 3]);
    expect(groups.get(1)).toBe(groups.get(3));
    expect(radioBadgeGroups(m, 1000, 800, 4, [3]).size).toBe(0);
});

test('radio report preserves the measurement window provenance and rejects a missing bound', () => {
    expect(decodeRadioReport(node).window_start_tick).toBe(60);
    expect(() => decodeRadioReport({ ...node, window_start_tick: undefined })).toThrow(/window_start_tick/);
});
