import * as THREE from 'three';
import { trackColorInto } from '../scene/palette';
import { DASH_PX } from '../scene/symbolAtlas';
import { BOX_PX, EXTENTS, SYMBOLS, type Shape } from '../scene/symbolGeometry';

const C = BOX_PX / 2;
const path = (s: Shape) => s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (s.closed ? 'Z' : '');

/** One path of a glyph: its outline, fill opacity (0 for none), stroke width, CSS px, and dashes (none for a solid line). */
export interface GlyphPath {
  d: string;
  fill: number;
  width: number;
  dash: readonly number[] | null;
  /** Closed back to its start; an open one (the arch, a badge's strokes) ends round, as the atlas draws it (ruling 1). */
  closed: boolean;
  /** The attention mark (a track's triangle, filled; a silent drone's no-contact ring, stroked: M2a), drawn in the attention token. */
  attention: boolean;
}

/**
 * Atlas cell `cell`'s symbol as SVG (M7; OD22): the map's own shapes (`SYMBOLS`), widths and dashes (`DASH_PX`), the
 * symbol atlas's source, so a redrawn frame (M1.5c's 2525D) changes the lists and the cards with the map. The view box is
 * the symbol's ink about its anchor (`EXTENTS`, the halo's reach included). Pure.
 */
export function glyphGeometry(cell: number): { viewBox: string; paths: GlyphPath[] } {
  const spec = SYMBOLS[cell];
  const e = cell * 4;
  const viewBox = `${C + EXTENTS[e]} ${C + EXTENTS[e + 1]} ${EXTENTS[e + 2] - EXTENTS[e]} ${EXTENTS[e + 3] - EXTENTS[e + 1]}`;
  const frame = spec.shapes.map((s): GlyphPath => ({ d: path(s), fill: s.fill, width: s.width, dash: s.dashed ? DASH_PX : null, closed: s.closed, attention: false }));
  // An attention path keeps its shape's fill, width and closure: the triangle filled, the no-contact ring stroked (M2a).
  const marks = spec.attention.map((s): GlyphPath => ({ d: path(s), fill: s.fill, width: s.width, dash: null, closed: s.closed, attention: true }));
  return { viewBox, paths: [...frame, ...marks] };
}

/**
 * A map symbol for a list row or a card's header (M7), drawn from the atlas's own shapes (`glyphGeometry`). Strokes keep
 * the atlas's widths at any size (`non-scaling-stroke`), so no line thins under rule 9's 1.5 px. Its ink is a palette
 * token: a class, `friendly` (D2's selector test sees it), `friendly-silent` (a drone the station does not hear, M2a),
 * `truth`, or `alert` (a lost track's square, M1.5c), or a track's color from the map's own two age inks
 * (`trackColorInto`); the attention mark takes `--attention`, filled (the triangle) or stroked (the no-contact ring). No
 * color is written here (spec §9 rule 1).
 */
export function SymbolGlyph({ cell, ink, size = 20 }: { cell: number; ink: string; size?: 20 | 28 }) {
  const { viewBox, paths } = glyphGeometry(cell);
  const named = ink === 'friendly' || ink === 'friendly-silent' || ink === 'truth' || ink === 'alert';
  return (
    <svg className={named ? `glyph ${ink}` : 'glyph'} style={named ? undefined : { color: ink }} width={size} height={size} viewBox={viewBox} aria-hidden="true">
      {paths.map((p, i) =>
        p.attention ? (
          p.fill > 0 ? (
            <path key={i} className="attention-mark" d={p.d} fill="currentColor" />
          ) : (
            <path key={i} className="attention-mark" d={p.d} fill="none" stroke="currentColor" strokeWidth={p.width} strokeLinecap={p.closed ? undefined : 'round'} vectorEffect="non-scaling-stroke" />
          )
        ) : (
          <path key={i} d={p.d} fill={p.fill > 0 ? 'currentColor' : 'none'} fillOpacity={p.fill > 0 ? p.fill : undefined} stroke="currentColor" strokeWidth={p.width} strokeLinecap={p.closed ? undefined : 'round'} vectorEffect="non-scaling-stroke" strokeDasharray={p.dash ? p.dash.join(' ') : undefined} />
        ),
      )}
    </svg>
  );
}

/** The track ink's scratch color (`trackColorInto`). */
const scratch = new THREE.Color();

/** A track glyph's ink: its age, s, in the map's own two inks (`trackColorInto`), so a row and a card match its symbol. */
export function trackInk(age: number): string {
  return `#${trackColorInto(scratch, age).getHexString()}`;
}
