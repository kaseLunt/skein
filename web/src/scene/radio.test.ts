import { expect, test } from 'vitest';
import type { Frame } from '../transport/frame';
import type { RadioNode } from '../transport/types';
import { custodyDependsOn, interferenceSegments, radioBadgeGroups, radioCondition, radioLinksFor, visibleRadioLinks } from './radio';
import { MARK, newMarks } from './marks';
import { decodeRadioReport } from '../transport/decode';
const node: RadioNode = { id: 1, noise_dbm: -88, measured_tick: 80, window_start_tick: 60, jammed: true, deaf: false, heard_station: 80, neighbors: [] };
test('Picture links and classification ignore poisoned world layers and source sites', () => {
    const frame = { radio: { tick: 100, grid: { cols: 2, rows: 2, cell_m: 500 }, raised: [0], nodes: [node], links: [0, 1, 14, 20, 7] }, radioLinks: new Float32Array([99, 100, 999, 999, 3]) } as unknown as Frame;
    const contact = new Float32Array([1, 0, 3, 4, 7, 1, 0]);
    const expected = radioLinksFor('picture', frame);
    frame.radioLinks!.fill(NaN);
    frame.drones = new Float32Array([NaN]);
    frame.vehicles = new Float32Array([NaN]);
    expect(radioLinksFor('picture', frame)).toEqual(expected);
    expect(radioLinksFor('view', frame)).toEqual([]);
    expect(radioCondition(1, contact, frame.radio!.nodes)).toBe('jammed');
    contact[1] = 1;
    expect(radioCondition(1, contact, frame.radio!.nodes)).toBe('silent');
});
test('only a sole heard custodian needs the amber degraded cue', () => {
    const one = new Float32Array([1, 0, 3, 4, 7, 1, 0, 2, 1, 3, 4, 7, 1, 2]);
    expect(custodyDependsOn(1, one)).toBe(true);
    one[8] = 0;
    expect(custodyDependsOn(1, one)).toBe(false);
});
test('comms draws weak, directed and bridge links plus selected neighbors; no cut or healthy mesh clutter', () => {
    const rows = [0, 1, 20, 20, 3, 0, 2, 10, 20, 7, 0, 3, 10, 10, 1, 0, 4, 20, 20, 19, 0, 5, 20, 20, 11];
    expect(visibleRadioLinks(rows, null)).toEqual([5, 10, 15]);
    expect(visibleRadioLinks(rows, 1)).toEqual([0, 5, 10, 15]);
});
test('measured region has the union edge and hatches sampled cells only', () => {
    const grid = { cell_m: 500, cols: 3, rows: 3 };
    const single = interferenceSegments([0], grid, () => 0), pair = interferenceSegments([0, 1], grid, () => 0);
    expect(single.length / 6).toBe(5);
    expect(pair.length / 6).toBe(8);
    expect([...pair].every(Number.isFinite)).toBe(true);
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
