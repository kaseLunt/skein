import * as THREE from 'three';
import { over, parseHex, toHex } from '../ui/contrast';
import { isStale } from './trackState';

/**
 * Colours carry meaning and are defined once (spec §9 rule 1). This file and `ui/app.css`'s
 * `:root` are the only places a colour is written; `readability.test.ts` enforces it and checks
 * the two agree.
 */
export const COLORS = {
  /** Own drones, their custody links and the ground station: friendly. */
  friendly: '#4da3ff',
  /** A friendly drone the station does not hear (OD22, U3): the friendly hue at a ×0.78 tone in linear light. A tone, not a code: the no-contact badge and `LAST 0:42` say it. */
  friendlySilent: '#4492e5',
  /** A fresh operator track, under 10 s: a ground vehicle of unknown affiliation. */
  trackFresh: '#e8c547',
  /**
   * The same track once stale (OD22; ruling 3): the fresh yellow's chromaticity at 48 % of its luminance, so age changes
   * luminance, never hue; 3.16:1 on lit terrain as rounded to 8 bits (`readability.test.ts`).
   */
  trackStale: '#a78d31',
  /** Needs the operator: an unheld track, a short custody figure. */
  attention: '#f0902a',
  /** A track dropped: the only red, on the stage and the timeline. */
  alert: '#ff5d3a',
  /** The selection ring and the selected label. */
  selection: '#ffffff',
  /** Controls that send nothing, and focus rings: a list row's hover ring on the map (R8). */
  control: '#aab3bd',
  /** Mission areas, the operator's watch areas and the timeline's Orders lane: intent, not an affiliation. */
  intent: '#a8c4e0',
  /** Roads: structure, below every symbol. */
  road: '#6e7681',
  /** True vehicle positions: the evaluator's view, deliberately neutral. */
  truth: '#8a939e',
  /**
   * M2's neutral comms geometry (design §4.1 reserved it for M2): out-of-contact outlines (M2a), station-known links (M2b).
   * Structure, never an identity hue.
   */
  link: '#c3ccd6',
  /** The stage background, and the halo every symbol carries. */
  background: '#0b0f14',
  /** The HUD, the selection panel and the timeline: the instruments' ground. */
  panel: '#121922',
  /** Quiet structure: the stage chrome's rules and the panels' borders (--line). */
  edge: '#243140',
  /**
   * The exercise boundary (design §4.4 F15): the muted ink (`--muted`, at 1472H's 6:1 for text, ruling 7), a structure that
   * is present: 4.01:1 on lit terrain, still a quiet 2 px line. On the timeline, a likely duplicate's drop: no track lost.
   */
  boundary: '#95a4b3',
  /** Terrain in shadow and in full light: the map sits below every symbol in luminance. */
  terrainBase: '#161d25',
  terrainLit: '#38424d',
  /** Contour lines, drawn at `CONTOUR_ALPHA`. */
  contour: '#7f8c99',
} as const;

export type ColorName = keyof typeof COLORS;

/**
 * The fleet bar's searching drones: friendly at this weight over the panel, lighter than those
 * holding and still 3:1 against the panel it stands on (WCAG 1.4.11; `readability.test.ts`).
 */
export const FLEET_SEARCH_ALPHA = 0.6;

/**
 * A silent drone's tone (OD22, U3): `friendlySilent` is the friendly ink with each channel at this share of its linear-light
 * value, the same chromaticity, so the hue stays friendly and only the tone drops (`palette.test.ts` derives it).
 */
export const SILENT_TONE = 0.78;

/** Opacity multiplier for entities outside the selection's related set (spec §9 rule 6). */
export const DIM = 0.4;
/**
 * A dimmed label's words in the text ink: dimmed with the rest (rule 6), on a pill that does not dim,
 * so they keep 4.5:1 over every ground and line the map draws beneath it (rule 7;
 * `readability.test.ts`). With the whole label at `DIM` the readability audit measured 3.4:1, and with
 * the pill dimmed too, the lines showed through the words (1.6:1 over an area outline). app.css
 * writes it as `--label-dim-words`, held equal by the test.
 */
export const DIM_LABEL_TEXT = 0.65;
/** Contour lines blend into the terrain at this weight. */
export const CONTOUR_ALPHA = 0.22;
/** The MGRS grid's ink over lit terrain: 1.67:1, above the contours and below the roads (D3; `readability.test.ts`). */
export const GRID_ALPHA = 0.45;
/** The context ring beyond the exercise area is drawn at this share of the tile's luminance, same shade (design §4.4 F13): half. */
export const CONTEXT_LUMINANCE = 0.5;
/** Symbol halos are the background at this opacity. */
export const HALO_ALPHA = 0.85;
/** A track's 2σ ellipse is filled with the track's colour at this opacity (`Tracks`). */
export const TRACK_FILL_ALPHA = 0.12;
/**
 * The selected drone's footprint fill (design §4.6 F19): the cells it could observe now in the selection's white at this
 * opacity, faint, so they read as one area under the outline and coverage never takes a hue (`Footprint`). Labels and
 * symbols keep their contrast over it (`readability.test.ts`).
 */
export const FOOTPRINT_FILL_ALPHA = 0.08;
/**
 * Not a colour anything is drawn in: full-strength ink for masks and multipliers, never displayed.
 * The symbol atlas paints each channel's coverage in it (the sprite shader reads only the coverage
 * and draws the symbol in its tint, the halo and the attention colours), and a vertex-coloured
 * line layer's material carries it, so its per-vertex colours are multiplied by one and draw as written.
 */
export const MASK_INK = '#ffffff';

/**
 * `name` at opacity `alpha` over `ground`, as one opaque `#rrggbb` colour (mixed in sRGB, as the
 * canvas blends). A line joined from short pieces is drawn at full opacity in this colour rather
 * than translucent: LineMaterial's round caps overlap at every joint, and a translucent line would
 * blend there twice and bead.
 */
export function premixed(name: ColorName, alpha: number, ground: ColorName): string {
  return toHex(over(parseHex(COLORS[name]), alpha, parseHex(COLORS[ground])));
}

/** The map's ground tone in sRGB: what a dimmed line fades into. */
const dimGround = new THREE.Color(COLORS.terrainLit).convertLinearToSRGB();

/**
 * `out` (linear, as three.js holds colours) at opacity `alpha` over the lit terrain, as one opaque
 * colour mixed in sRGB like `premixed`: how a line layer drawn opaque, or a vertex-coloured one,
 * dims what the selection does not relate to (spec §9 rule 6). Toward the ground rather than the
 * near-black background, so over the map a dimmed line reads fainter, not darker. Allocates nothing.
 */
export function dimInto(out: THREE.Color, alpha: number): THREE.Color {
  if (alpha >= 1) return out;
  return out.convertLinearToSRGB().lerp(dimGround, 1 - alpha).convertSRGBToLinear();
}

/** The station drops a track at this age, s. */
export const STALE_S = 30;

const fresh = new THREE.Color(COLORS.trackFresh);
const stale = new THREE.Color(COLORS.trackStale);

/** A track's color at `ageS` into `out` (OD22): the unknown yellow while fresh, the same hue at 48 % luminance once stale. */
export function trackColorInto(out: THREE.Color, ageS: number): THREE.Color {
  return out.copy(isStale(ageS) ? stale : fresh);
}
