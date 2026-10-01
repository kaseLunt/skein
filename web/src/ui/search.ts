import type { ListGroup, ListRow } from './lists';

/**
 * Whether `query` finds `row` (design §4.8; notes §4): a track by its number (`T039`, `039`, `39`, `T03`) or by an identity
 * it has held (`T12.26`, `12.26`, `D12 #26`, `D12·#26`); anything else by the words of its name. Case and spaces are ignored.
 */
export function rowMatches(row: Pick<ListRow, 'name' | 'number' | 'ids'>, query: string): boolean {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const ident = /^[td]?(\d+)(?:\.|·?#)(\d+)$/.exec(q);
  if (ident) return row.ids.some((id) => id.origin === Number(ident[1]) && id.seq === Number(ident[2]));
  const digits = /^t?(\d+)$/.exec(q);
  if (digits && row.number !== null) return String(row.number).padStart(3, '0').startsWith(digits[1]) || String(row.number).startsWith(digits[1]);
  return row.name.toLowerCase().replace(/\s+/g, '').includes(q);
}

/** The groups with only the rows `query` finds, and none left empty; all of them for an empty query. */
export function filterGroups(groups: ListGroup[], query: string): ListGroup[] {
  if (query.trim() === '') return groups;
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => rowMatches(r, query)) })).filter((g) => g.rows.length > 0);
}
