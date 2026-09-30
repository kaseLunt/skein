import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

/* The asset budgets of design §7 that a file's size decides (build notes §8: `ls -l`). */
const SRC = fileURLToPath(new URL('.', import.meta.url));

describe('asset budgets (design §7)', () => {
  test('the committed Plex files take at most 250 KB', () => {
    const dir = join(SRC, 'fonts');
    const bytes = readdirSync(dir).filter((f) => f.endsWith('.woff2')).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
    console.log(`fonts: ${bytes} B`);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(250_000);
  });

  test('the context ring takes at most 1.2 MB, and tile.json never names it', () => {
    const tile = join(SRC, '../../scenarios/tiles/valley-of-fire');
    const bytes = statSync(join(tile, 'context.u16')).size;
    console.log(`context: ${bytes} B`);
    expect([bytes, bytes <= 1_200_000]).toEqual([768 * 768 * 2, true]);
    expect(readFileSync(join(tile, 'tile.json'), 'utf8')).not.toMatch(/context/);
  });
});
