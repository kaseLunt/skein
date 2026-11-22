import { describe, expect, test } from 'vitest';
import { MESH_ATTENTION_S, listedNeverHeard, meshReadout, namesNeverHeard, neverHeard } from './meshText';

const contact = (ids: number[]) => new Float32Array(ids.flatMap((id) => [id, 0, 2, -1, -1, 0, 0, 0]));

describe('the Mesh readout (design §6, M2 §9, U9)', () => {
  test('heard over N, with the groups out; the groups only when there are any', () => {
    expect(meshReadout(new Float32Array([35, 50, 1, 42, 90]), contact([...Array(50).keys()].map((i) => i + 1)))).toMatchObject({ text: 'Mesh 35/50 · 1 group out', compact: 'Mesh 35/50', groups: 1, attention: true, neverHeard: [] });
    expect(meshReadout(new Float32Array([33, 50, 2, 12, 90]), contact([...Array(50).keys()].map((i) => i + 1)))?.text).toBe('Mesh 33/50 · 2 groups out');
    expect(meshReadout(new Float32Array([50, 50, 0, 0, 2]), contact([...Array(50).keys()].map((i) => i + 1)))?.text).toBe('Mesh 50/50');
  });

  test('amber from 30 s of silence, not before: a status caution (M2a Task 12 ruling)', () => {
    const all = contact([1, 2, 3]);
    expect(meshReadout(new Float32Array([2, 3, 0, MESH_ATTENTION_S - 0.1, 2]), all)?.attention).toBe(false);
    expect(meshReadout(new Float32Array([2, 3, 0, MESH_ATTENTION_S, 2]), all)?.attention).toBe(true);
  });

  test('never-heard drones count in N and name themselves in the tooltip; the Drones list gives them their rows (OD28)', () => {
    expect(neverHeard(contact([1, 2, 4]), 5)).toEqual([3, 5]);
    const m = meshReadout(new Float32Array([3, 5, 0, 31, 2]), contact([1, 2, 4]))!;
    expect(m.text).toBe('Mesh 3/5');
    expect(m.title).toBe('3 of 5 drones heard · longest silent 0:31 · never heard: D3, D5');
    expect(meshReadout(new Float32Array(0), contact([]))).toBeNull();
  });

  test("in a run's first contact time no drone is heard yet and none is named never heard: MESH counts none silent (L-15)", () => {
    const first = meshReadout(new Float32Array([0, 5, 0, 0, 2]), contact([]))!;
    expect([first.text, first.title, first.neverHeard, first.attention]).toEqual(['Mesh 0/5', '0 of 5 drones heard', [], false]);
    // The one rule the tooltip and the Drones list read: named only once MESH counts a drone silent; none before a MESH row.
    expect([listedNeverHeard(new Float32Array([0, 5, 0, 0, 2]), contact([])), listedNeverHeard(new Float32Array([3, 5, 0, 31, 2]), contact([1, 2, 4])), listedNeverHeard(new Float32Array(0), contact([]))]).toEqual([[], [3, 5], []]);
    // Its condition, which Truth's drone ghosts read too (`writeSymbols`, U1): MESH counts a drone silent, after a MESH row.
    expect([namesNeverHeard(new Float32Array([0, 5, 0, 0, 2])), namesNeverHeard(new Float32Array([3, 5, 0, 31, 2])), namesNeverHeard(new Float32Array(0))]).toEqual([false, true, false]);
  });
});
