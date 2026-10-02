import type { ListGroup, ListRow } from './lists';
import { numberName } from './trackNames';

/**
 * Whether `query` finds `row` (design §4.8; notes §4): a track by its number (`T039`, `039`, `39`, `T03`) or by an identity
 * it has held (`T12.26`, `12.26`, `D12 #26`, `D12·#26`); anything else by the words of its name. Case and spaces are ignored.
 * A number is written as `numberName` writes it: typed with its `T`, it finds the names it begins (`T1` finds T120, not
 * T012: the final review's m-5); digits alone find the name's digits or the number itself (`039` and `39` find T039).
 */
export function rowMatches(row: Pick<ListRow, 'name' | 'number' | 'ids'>, query: string): boolean {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const ident = /^[td]?(\d+)(?:\.|·?#)(\d+)$/.exec(q);
  if (ident) return row.ids.some((id) => id.origin === Number(ident[1]) && id.seq === Number(ident[2]));
  const digits = /^(t?)(\d+)$/.exec(q);
  if (digits && row.number !== null) {
    const name = numberName(row.number).toLowerCase();
    return digits[1] ? name.startsWith(q) : name.slice(1).startsWith(digits[2]) || String(row.number).startsWith(digits[2]);
  }
  return row.name.toLowerCase().replace(/\s+/g, '').includes(q);
}

/** The groups with only the rows `query` finds, and none left empty; all of them for an empty query. */
export function filterGroups(groups: ListGroup[], query: string): ListGroup[] {
  if (query.trim() === '') return groups;
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => rowMatches(r, query)) })).filter((g) => g.rows.length > 0);
}
