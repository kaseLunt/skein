import { expect, test } from 'vitest';
import type { ListGroup, ListRow } from './lists';
import { filterGroups, rowMatches } from './search';
import { numberName } from './trackNames';

test('a search finds a track by its number or an identity it held, a drone by its name, an area by its words (design §4.8)', () => {
  const track = { name: 'T039', number: 39, ids: [{ origin: 12, seq: 26 }] };
  for (const q of ['T039', 't039', '039', '39', 'T03', 'T12.26', '12.26', 'D12 #26', 'D12·#26']) expect(rowMatches(track, q), q).toBe(true);
  for (const q of ['T12.2', '12.27', 'T040', 'D13 #26']) expect(rowMatches(track, q), q).toBe(false);
  expect([rowMatches({ name: 'D12', number: null, ids: [] }, 'd12'), rowMatches({ name: 'D12', number: null, ids: [] }, '12')]).toEqual([true, true]);
  expect(rowMatches({ name: 'Ridge watch', number: null, ids: [] }, 'ridge W')).toBe(true);
});

test("a number typed with its T matches the names it begins, as `numberName` writes them; digits alone match either form (final review m-5)", () => {
  const named = (number: number) => ({ name: `T${String(number).padStart(3, '0')}`, number, ids: [] });
  const finds = (q: string) => [1, 12, 19, 39, 120, 1204].filter((n) => rowMatches(named(n), q));
  // `T1` begins T120 and T1204, and names T001 whole (2525's form, ruling 8); never T012.
  expect(finds('T1')).toEqual([1, 120, 1204]);
  expect(finds('T01')).toEqual([1, 12, 19]);
  expect(finds('T00')).toEqual([1]);
  expect(finds('t039')).toEqual([39]);
  // Digits alone match the padded name or the number itself: `39` finds T039, `1` T001, T012, T019, T120 and T1204.
  expect(finds('39')).toEqual([39]);
  expect(finds('1')).toEqual([1, 12, 19, 120, 1204]);
  expect(finds('01')).toEqual([12, 19]);
});

test("2525's track-number forms find the number they name: TN:00039, TN 39, TN39 and T39 find T039; T1 finds T001 by its number and still not T012 (ruling 8)", () => {
  const rows = [1, 12, 39, 390].map((number) => ({ name: numberName(number), number, ids: [] }));
  const found = (q: string) => rows.filter((r) => rowMatches(r, q)).map((r) => r.number);
  expect([found('TN:00039'), found('TN 39'), found('TN39'), found('T39'), found('T03'), found('T1')]).toEqual([[39], [39], [39], [39, 390], [39], [1]]);
  // The TN forms name a number whole, and only a track's: never a drone's or an area's words.
  expect([found('TN3'), found('tn:0390')]).toEqual([[], [390]]);
  expect(rowMatches({ name: 'D39', number: null, ids: [] }, 'TN39')).toBe(false);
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
