/**
 * Every screen-space line width in the scene and the label layer, px. Spec §9 rule 9: lines must
 * survive video, so none is under 1.5 px; `readability.test.ts` checks every value and that no
 * line width is written anywhere else. CSS borders take theirs from the `--line-*` tokens in
 * `ui/app.css`'s `:root`, whole pixels of at least 2 px, since browsers snap border widths down
 * to whole device pixels.
 */
export const LINE_PX = {
  road: 1.5,
  /** A terrain contour (the terrain shader's falloff, px; design §4.11's legend draws its swatch at this width). */
  contour: 1.5,
  link: 2,
  /** An out-of-contact group's outline (M2 §9, U4): solid, in the neutral link ink, as fine as an area's. */
  groupOutline: 1.5,
  areaOutline: 1.5,
  areaHighOutline: 2,
  /** The exercise boundary and its corner ticks (design §4.4 F15). */
  boundary: 2,
  /** The MGRS grid (design §4.4 F16): a road's weight, quieter in ink. */
  grid: 1.5,
  ellipse: 1.5,
  velocity: 1.5,
  stalk: 1.5,
  footprint: 1.5,
  /** A track's trail (design §4.6, F18): its last 60 s, as fine as its ellipse. */
  trail: 1.5,
  /** A stale track's dead-reckoned trail (ruling 4): dotted at the trail's weight. */
  deadReckoned: 1.5,
  errorLine: 1.5,
  /** A true radio link in Truth's Comms layer (M2 §9, F41): solid, a weak one dotted, a cut one broken, at an error line's weight. */
  radioLink: 1.5,
  radioBridge: 3,
  /** The selection panel's NIS trace; its 2σ ellipse glyph draws at `ellipse`, as the map's ellipses do. */
  sparkline: 1.5,
  /**
   * A displaced label's leader: a whole number of pixels, drawn aligned to them (`alignStroke`), so
   * every pixel it covers is the full ink; a fractional width would spread over partly covered
   * rows and draw fainter than its colour.
   */
  labelLeader: 2,
  /** Symbol frames (`symbolGeometry.ts`): the frame's stroke, and the dark halo beyond it on each side. */
  symbolStroke: 2,
  symbolHalo: 2,
  /** A high-priority track's outer frame and the truth ghost's frame: lighter than a frame's stroke. */
  symbolHighFrame: 1.5,
  symbolGhost: 1.5,
  /** A drone's badge (design §4.5; ruling 1): handover's half-arrows now, M2a's and M2b's comms marks later. At least 10 px across. */
  badge: 1.5,
  /** An untracked truth ghost (design §4.5, cold visitor #6): bolder than a tracked one, so the most salient mark in Truth. */
  symbolGhostUntracked: 2.5,
  /**
   * An event's mark on the timeline's strip (`EventStrip`): whole pixels, drawn on the device-pixel
   * grid, so each mark is its full colour rather than a blend with the panel.
   */
  eventMark: 2,
  /**
   * The watch area being drawn (`DrawTool`), dashed over the map until it is placed: whole pixels,
   * as wide as a priority-2 outline.
   */
  drawOutline: 2,
  /** An icon's stroke (design §4.12): 1.5 px at 16 and 20 px, held by `vector-effect`. */
  icon: 1.5,
} as const;
