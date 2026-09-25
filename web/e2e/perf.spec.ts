import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

interface PerfStore {
  getState(): {
    curr: { tick: number; stats: { stepMs: number; ticksStepped: number } } | null;
    session: { durationTicks: number } | null;
    setRate(r: number): void;
    play(): void;
    pause(): void;
    seek(t: number): Promise<void>;
  };
}

test('@perf M1a on Valley Watch', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch-m0.json&seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;

  const result = await page.evaluate(async () => {
    const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
    const s = store.getState();
    s.setRate(160);
    s.play();
    const deltas: number[] = [];
    const stepMs: number[] = [];
    let last = performance.now();
    let lastTick = -1;
    const end = last + 10_000;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        deltas.push(now - last);
        last = now;
        const c = store.getState().curr;
        if (c && c.tick !== lastTick && c.stats.ticksStepped > 0) {
          stepMs.push(c.stats.stepMs);
          lastTick = c.tick;
        }
        if (now < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    s.pause();
    const sorted = [...deltas].sort((a, b) => a - b);
    const p95FrameMs = sorted[Math.floor(sorted.length * 0.95)];
    const meanStepMs = stepMs.reduce((a, b) => a + b, 0) / Math.max(1, stepMs.length);
    const duration = s.session!.durationTicks;
    // How far playback got: seeks beyond it must simulate forward from the latest snapshot.
    const reachedTick = store.getState().curr!.tick;
    const seeks: { from: number; target: number; ms: number }[] = [];
    for (const target of [Math.floor(duration * 0.37), Math.floor(duration * 0.91), 55, duration]) {
      const from = store.getState().curr!.tick;
      const a = performance.now();
      await s.seek(target);
      seeks.push({ from, target, ms: performance.now() - a });
    }
    const maxSeekMs = Math.max(...seeks.map((x) => x.ms));
    return { p95FrameMs, meanStepMs, reachedTick, seeks, maxSeekMs, frames: deltas.length };
  });

  const out = { timeToFirstFrameMs, ...result, measuredAt: new Date().toISOString() };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-m1a.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  expect(result.frames).toBeGreaterThan(0);
});
