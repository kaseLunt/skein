import { SLOT_MAPS, slotBox } from './slotMaps';
import type { buildSymbolAtlas } from './symbolAtlas';
import { BOX_PX, HALO_PX } from './symbolGeometry';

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
 * The slot maps as drawn (notes §9 item 1): for each live atlas condition, how many atlas pixels differ between its cell and
 * its base inside its slot's box and outside it. The frame (red) and mark (blue) channels are read in the box widened by
 * 1 CSS px for antialiasing; the halo and backing (green; Task 4 review m-5) in the box widened by the halo's 2 px more,
 * since a stroke's halo reaches that far past its ink. The readability suite expects some inside and none outside. Test use
 * only (`window.__skeinSlotSprites`).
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
      const box = slotBox(c.slot, c.cell, c.base);
      const within = (x: number, y: number, pad: number) => x >= (box[0] - pad) * scale && x <= (box[2] + pad) * scale && y >= (box[1] - pad) * scale && y <= (box[3] + pad) * scale;
      const differs = (x: number, y: number, ch: number) => px(c.cell!, x, y, ch) !== px(c.base!, x, y, ch);
      let [inside, outside] = [0, 0];
      for (let y = 0; y < cellPx; y++) {
        for (let x = 0; x < cellPx; x++) {
          const ink = differs(x, y, 0) || differs(x, y, 2);
          const halo = differs(x, y, 1);
          if (!ink && !halo) continue;
          if ((ink && !within(x, y, 1)) || (halo && !within(x, y, 1 + HALO_PX))) outside++;
          else inside++;
        }
      }
      out.push({ name: `${m.symbol}: ${c.name}`, inside, outside });
    }
  }
  atlas.dispose();
  return out;
}
