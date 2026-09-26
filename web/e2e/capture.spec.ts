import { type Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * Screenshots of the operator view for the controller and reviewers, one set per task (opt-in):
 *   CAPTURE=1 npx playwright test --grep @capture
 * Written to web/captures/m1c/<name>.png, which git ignores; Playwright clears test-results on
 * every run. Valley Watch, seed 1, paused on a fixed tick.
 */

/** web/captures/m1c/, resolved from this file so captures land there whatever the working directory. */
const OUT = fileURLToPath(new URL('../captures/m1c/', import.meta.url));

interface CaptureStore {
  getState(): {
    session: object | null;
    curr: { tick: number } | null;
    pause(): void;
    seek(tick: number): Promise<void>;
  };
}

/** Open Valley Watch (seed 1) at `width × height`, paused on `tick`, with the scene rendered. */
export async function openAt(page: Page, tick: number, width = 1600, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  // Let a few display frames render after the seek.
  await page.waitForTimeout(800);
}

test('@capture the operator view', async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100.png') });
  // 3D perspective, one keypress away (spec §9 rule 3).
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-3d.png') });
  // And back: the return lands on the map at the scale it left.
  await page.keyboard.press('m');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-map-again.png') });

  // Zoomed in to about 1 m per px over the tile's highest ground, then 3D and back: the switch
  // pivots on the ground there, not on the tile centre's level.
  await zoomOverHighGround(page);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-high-ground-map.png') });
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-high-ground-3d.png') });
  await page.keyboard.press('m');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'valley-watch-3100-high-ground-map-again.png') });
});

interface TerrainStore {
  getState(): {
    session: {
      terrain: {
        header: { cols: number; rows: number; cell_m: number; height_offset_m: number; height_scale_m: number };
        heights: Uint16Array;
      };
    } | null;
  };
}

/**
 * From the default framing, wheel the map in about the highest point at least 1.5 km inside the
 * tile until it shows at most 1 m per px, then drag that point to the stage's centre.
 */
async function zoomOverHighGround(page: Page): Promise<void> {
  const peak = await page.evaluate(() => {
    const { header, heights } = (window as unknown as { __skeinStore: TerrainStore }).__skeinStore.getState().session!.terrain;
    // At least 1.5 km inside the tile's edges, so the 3D view looks over terrain, not off the edge.
    const margin = Math.ceil(1500 / header.cell_m);
    let best = margin * header.cols + margin;
    for (let r = margin; r < header.rows - margin; r++) {
      for (let c = margin; c < header.cols - margin; c++) if (heights[r * header.cols + c] > heights[best]) best = r * header.cols + c;
    }
    const width = (header.cols - 1) * header.cell_m;
    const depth = (header.rows - 1) * header.cell_m;
    const e = (best % header.cols) * header.cell_m;
    const n = Math.floor(best / header.cols) * header.cell_m;
    return { e, n, u: header.height_offset_m + heights[best] * header.height_scale_m, width, depth };
  });
  const stage = (await page.locator('.stage').boundingBox())!;
  const bar = page.getByTestId('scale-bar');
  const mpp = async () => Number(await bar.getAttribute('data-mpp'));
  // North up with the tile centred: where the peak stands on the stage.
  const scale = await mpp();
  const x = stage.x + stage.width / 2 + (peak.e - peak.width / 2) / scale;
  const y = stage.y + stage.height / 2 - (peak.n - peak.depth / 2) / scale;
  await page.mouse.move(x, y);
  for (let i = 0; i < 60 && (await mpp()) > 1; i++) {
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(50);
  }
  // Zooming about the cursor kept the peak under it; drag it to the centre.
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  console.log(`high ground: e ${peak.e} m, n ${peak.n} m, ${peak.u.toFixed(0)} m, shown at ${await mpp()} m per px`);
}
