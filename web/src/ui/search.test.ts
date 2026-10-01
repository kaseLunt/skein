import { expect, test } from 'vitest';
import type { ListGroup, ListRow } from './lists';
import { filterGroups, rowMatches } from './search';

test('a search finds a track by its number or an identity it held, a drone by its name, an area by its words (design §4.8)', () => {
  const track = { name: 'T039', number: 39, ids: [{ origin: 12, seq: 26 }] };
  for (const q of ['T039', 't039', '039', '39', 'T03', 'T12.26', '12.26', 'D12 #26', 'D12·#26']) expect(rowMatches(track, q), q).toBe(true);
  for (const q of ['T12.2', '12.27', 'T040', 'D13 #26']) expect(rowMatches(track, q), q).toBe(false);
  expect([rowMatches({ name: 'D12', number: null, ids: [] }, 'd12'), rowMatches({ name: 'D12', number: null, ids: [] }, '12')]).toEqual([true, true]);
  expect(rowMatches({ name: 'Ridge watch', number: null, ids: [] }, 'ridge W')).toBe(true);
});

test('a search keeps each group with the rows it finds, drops a group it empties, and an empty search keeps them all', () => {
  const row = (name: string, number: number): ListRow =>
    ({ key: `track:${number}`, name, number, ids: [{ origin: number, seq: 0 }] }) as unknown as ListRow;
  const groups: ListGroup[] = [
    { id: 'attention', title: 'Needs attention', rows: [row('T003', 3), row('T039', 39)] },
    { id: 'held', title: 'Held', rows: [row('T001', 1)] },
  ];
  expect(filterGroups(groups, '  ')).toBe(groups);
  expect(filterGroups(groups, '39').map((g) => [g.id, g.rows.map((r) => r.name)])).toEqual([['attention', ['T039']]]);
  expect(filterGroups(groups, 'T00').map((g) => [g.id, g.rows.map((r) => r.name)])).toEqual([['attention', ['T003']], ['held', ['T001']]]);
  expect(filterGroups(groups, 'T999')).toEqual([]);
});
