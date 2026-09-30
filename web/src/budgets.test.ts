import { readdirSync, statSync } from 'node:fs';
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
});
