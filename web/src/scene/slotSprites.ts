import { SLOT_MAPS, slotBox } from './slotMaps';
import type { buildSymbolAtlas } from './symbolAtlas';
import { BOX_PX } from './symbolGeometry';

/**
 * The atlas the check reads, handed in by the page (`main.tsx`): its builder and its layout. Only types come from
 * `symbolAtlas.ts`, so this lazily loaded module imports no three.js; a value import would make the bundler move three and
 * the symbol modules out of the main chunk into a shared one (`slotMaps.test.ts` holds it).
 */
export interface AtlasSource {
  build: typeof buildSymbolAtlas;
  /** `ATLAS_COLS`. */
  cols: number;
  /** `ATLAS_SCALE`. */
  scale: number;
}

/**
 * The slot maps as drawn (notes §9 item 1): for each live atlas condition, how many atlas pixels of the frame (red) and mark
 * (blue) channels differ between its cell and its base inside its slot's box (widened by 1 CSS px for antialiasing) and
 * outside it. The readability suite expects some inside and none outside. Test use only (`window.__skeinSlotSprites`).
 */
export function slotSprites({ build, cols, scale }: AtlasSource): { name: string; inside: number; outside: number }[] {
  const atlas = build();
  const { data, width } = atlas.image as { data: Uint8Array; width: number };
  const cellPx = BOX_PX * scale;
  const px = (cell: number, x: number, y: number, ch: number) => data[((Math.floor(cell / cols) * cellPx + y) * width + (cell % cols) * cellPx + x) * 4 + ch];
  const out: { name: string; inside: number; outside: number }[] = [];
  for (const m of SLOT_MAPS) {
    for (const c of m.conditions) {
      if (c.drawnBy !== 'atlas' || c.cell === null || c.base === null) continue;
      const [x0, y0, x1, y1] = slotBox(c.slot, c.cell, c.base).map((v, i) => (i < 2 ? v - 1 : v + 1) * scale);
      let [inside, outside] = [0, 0];
      for (let y = 0; y < cellPx; y++) {
        for (let x = 0; x < cellPx; x++) {
          const differs = px(c.cell, x, y, 0) !== px(c.base, x, y, 0) || px(c.cell, x, y, 2) !== px(c.base, x, y, 2);
          if (!differs) continue;
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) inside++;
          else outside++;
        }
      }
      out.push({ name: `${m.symbol}: ${c.name}`, inside, outside });
    }
  }
  atlas.dispose();
  return out;
}
