/**
 * What a Layers row may hide (design §4.11; C13), and what each shows at a session's start: all of it but two layers, each
 * off by default, the MGRS grid (D3) and the Comms layer, `C` (M2 §9: true links in the Truth lens in M2a). The footprint
 * keeps its own store value (`showFootprint`). Its own module, importing nothing, so the store reads the defaults without
 * importing the legend: `layers.ts` reaches the scene's layers for their styles, and they reach the store, a cycle the
 * store's initial state would meet half-built. `layers.ts` re-exports both (S8); M2a has added `'comms'` here, off by
 * default.
 */
export type LayerToggle = 'contours' | 'roads' | 'context' | 'trails' | 'links' | 'errorLines' | 'grid' | 'comms' | 'interference' | 'sources';
export const LAYER_DEFAULTS: Readonly<Record<LayerToggle, boolean>> = { contours: true, roads: true, context: true, trails: true, links: true, errorLines: true, grid: false, comms: false, interference: true, sources: true };
