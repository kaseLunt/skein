/*
 * The characters each IBM Plex face must draw (design §4.2; build notes §6). Plex Sans draws the words: printable ASCII,
 * the no-break space to ÿ, and the few marks the words use. Plex Mono draws identifiers, clocks, coordinates and the
 * timeline readout: ASCII and their marks, the readout's off-map dash among them. Every other mark is an icon
 * (`icons.tsx`). `fontCoverage.test.ts` reads the committed files' character tables against these lists.
 */

export type Face = 'sans' | 'mono';

export const SANS_MARKS = '—–−…→σχ≥’';
export const MONO_MARKS = '·×°−—';

const codes = (s: string) => [...s].map((c) => c.codePointAt(0)!);
const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const LISTS: Record<Face, ReadonlySet<number>> = {
  sans: new Set([...run(0x20, 0x7e), ...run(0xa0, 0xff), ...codes(SANS_MARKS)]),
  mono: new Set([...run(0x20, 0x7e), ...codes(MONO_MARKS)]),
};

/** The code points `face` must draw. */
export function faceChars(face: Face): ReadonlySet<number> {
  return LISTS[face];
}

/** The characters of `text` that `face` does not draw, each once, in order. */
export function outsideFace(text: string, face: Face): string[] {
  const out: string[] = [];
  for (const c of text) if (!LISTS[face].has(c.codePointAt(0)!) && !out.includes(c)) out.push(c);
  return out;
}

/** Why an area name is refused: the map could not draw it in its own type. */
export const NAME_PROBLEM = 'The map cannot show a character in this name: use letters, digits and common punctuation';

/** The operator's area name against the Sans list (build notes §6): the reason it is refused, or null. */
export function nameProblem(name: string): string | null {
  return outsideFace(name, 'sans').length > 0 ? NAME_PROBLEM : null;
}
