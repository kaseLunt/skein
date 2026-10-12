/**
 * What a Layers row may hide (design §4.11; C13), and what each shows at a session's start: all of it but the MGRS grid,
 * off by default (D3). The footprint keeps its own store value (`showFootprint`). Its own module, importing nothing, so the
 * store reads the defaults without importing the legend: `layers.ts` reaches the scene's layers for their styles, and they
 * reach the store, a cycle the store's initial state would meet half-built. `layers.ts` re-exports both (S8); M2a adds
 * `'comms'` here, off by default.
 */
export type LayerToggle = 'contours' | 'roads' | 'context' | 'trails' | 'links' | 'errorLines' | 'grid';
export const LAYER_DEFAULTS: Readonly<Record<LayerToggle, boolean>> = { contours: true, roads: true, context: true, trails: true, links: true, errorLines: true, grid: false };
