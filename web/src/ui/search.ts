import type { ListGroup, ListRow } from './lists';
import { numberName } from './trackNames';

/**
 * Whether `query` finds `row` (design §4.8; notes §4): a track by its number (`T039`, `039`, `39`, `T03`), by 2525's
 * track-number forms (`TN:00039`, `TN 39`, `T39`; the glossary's `T039` row, ruling 8), or by an identity it has held
 * (`T12.26`, `12.26`, `D12 #26`, `D12·#26`); anything else by the words of its name. Case and spaces are ignored. A number
 * is written as `numberName` writes it: typed with its `T`, it finds the names it begins (`T1` finds T120, never T012: the
 * final review's m-5) and the number it names whole (`T39` finds T039, `T1` T001); `TN` forms name the number whole alone;
 * digits alone find the name's digits or the number itself (`039` and `39` find T039).
 */
export function rowMatches(row: Pick<ListRow, 'name' | 'number' | 'ids'>, query: string): boolean {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const ident = /^[td]?(\d+)(?:\.|·?#)(\d+)$/.exec(q);
  if (ident) return row.ids.some((id) => id.origin === Number(ident[1]) && id.seq === Number(ident[2]));
  // 2525's track number (field T): `TN:00039`, `TN 39`, `TN39` name the number whole (the spaces are gone by here).
  const tn = /^tn:?(\d+)$/.exec(q);
  if (tn) return row.number !== null && row.number === Number(tn[1]);
  const digits = /^(t?)(\d+)$/.exec(q);
  if (digits && row.number !== null) {
    const name = numberName(row.number).toLowerCase();
    // With its `T`: the names it begins (`T1` finds T120, not T012), and the number whole, 2525's `T39` (T039).
    return digits[1] ? name.startsWith(q) || row.number === Number(digits[2]) : name.slice(1).startsWith(digits[2]) || String(row.number).startsWith(digits[2]);
  }
  return row.name.toLowerCase().replace(/\s+/g, '').includes(q);
}

/** The groups with only the rows `query` finds, and none left empty; all of them for an empty query. */
export function filterGroups(groups: ListGroup[], query: string): ListGroup[] {
  if (query.trim() === '') return groups;
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => rowMatches(r, query)) })).filter((g) => g.rows.length > 0);
}
