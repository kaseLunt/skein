import { expect, test } from '@playwright/test';
import type { useStore } from '../src/state/store';
import type { useRadio } from '../src/state/radio';
import { labelsOutside } from './frame';
import { SNAPSHOT_INTERVAL } from '../src/worker/session';
import { RADIO_LINK_STRIDE } from '../src/transport/frame';
type TestWindow = {
    __skeinStore: typeof useStore;
    __skeinRadio: typeof useRadio;
    __skeinRender: {
        request(): void;
    };
    __skeinMarks: {
        count: number;
        kind: Uint8Array;
    };
};
test('white cell places and lifts sources; seek and replay links reproduce the same state', async ({ page }) => {
    test.setTimeout(120000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/?scenario=/valley-watch-radio.json&seed=1&lookahead=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); s.pause(); await s.seek(100); });
    await page.keyboard.press('x');
    await expect(page.getByText('white cell — not an operator control')).toBeVisible();
    await page.getByRole('button', { name: 'Place 1 W', exact: true }).click();
    const box = await page.getByTestId('stage').boundingBox();
    await page.mouse.click(box!.x + box!.width * .65, box!.y + box!.height * .4);
    await expect(page.getByTestId('toast')).toContainText('Exercise input scheduled');
    await page.evaluate(async () => { await (window as unknown as TestWindow).__skeinStore.getState().seek(102); });
    await expect(page.getByRole('button', { name: /Lift J/ })).toHaveCount(1);
    await page.getByRole('button', { name: /Lift J/ }).click();
    await page.evaluate(async () => { await (window as unknown as TestWindow).__skeinStore.getState().seek(105); });
    const before = await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); return { digest: await s.transport!.query('digest', 0), log: await s.transport!.query('inputLog', 0) }; });
    expect(before.log).toHaveLength(2);
    await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); await s.seek(0); await s.seek(105); });
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('digest', 0))).toBe(before.digest);
    await page.getByRole('button', { name: 'Create replay link' }).click();
    const link = await page.getByRole('textbox', { name: 'Replay link' }).inputValue();
    await page.goto(link);
    await expect(page.getByTestId('stage')).toBeVisible();
    await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); s.pause(); await s.seek(105); });
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('digest', 0))).toBe(before.digest);
    expect(errors).toEqual([]);
});
test('Picture and View as ignore source truth; only Truth draws source ghosts and footprints', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/?scenario=/valley-watch-radio.json&lookahead=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); s.pause(); await s.seek(100); await s.transport!.inject({ PlaceJammer: { site: { e: 6000, n: 5300 }, power_w: 1 } }); await s.seek(102); s.select({ kind: 'drone', id: 1 }); });
    const initial = await page.locator('[data-testid="labels"]').innerText();
    await page.evaluate(() => { const w = window as unknown as TestWindow; w.__skeinRadio.setState({ truth: { tick: 1, grid: { cell_m: 500, cols: 21, rows: 21 }, jammers: [{ id: 999, site: { e: 5000, n: 5000 }, pos: { e: 5000, n: 5000, u: 5000 }, power_w: 999, active: true, footprint: [0, 1, 2] }] } }); w.__skeinRender.request(); });
    await expect(page.locator('[data-testid="labels"]')).not.toContainText('J999');
    expect(await page.locator('[data-testid="labels"]').innerText()).toBe(initial);
    await page.keyboard.press('3');
    await expect(page.locator('[data-testid="labels"]')).not.toContainText('J999');
    await page.keyboard.press('2');
    await page.keyboard.press('c');
    await expect.poll(() => page.evaluate(() => { const w = window as unknown as TestWindow; return Array.from(w.__skeinMarks.kind.subarray(0, w.__skeinMarks.count)).filter(k => k === 5).length; })).toBe(1);
    await expect(page.locator('[data-testid="labels"]')).toContainText('at 250 m AGL');
    await expect.poll(() => labelsOutside(page)).toEqual([]);
    await page.screenshot({ path: 'captures/m2b/truth-source.png' });
    await page.keyboard.press('1');
    await page.keyboard.press('x');
    await expect(page.getByTestId('exercise-panel')).toBeVisible();
    await expect.poll(() => labelsOutside(page)).toEqual([]);
    await page.screenshot({ path: 'captures/m2b/exercise-picture.png' });
});

test('a jammed station produces silent cards that ignore a poisoned live drone record', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/?scenario=/valley-watch-radio.json&lookahead=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    const id = await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        s.pause();
        await s.seek(100);
        await s.transport!.inject({ PlaceJammer: { site: s.session!.scenario.ground_station, power_w: 10 } });
        await s.seek(250);
        const current = (window as unknown as TestWindow).__skeinStore.getState();
        const contact = current.curr!.contact!;
        for (let o = 0; o < contact.length; o += 7) if (contact[o + 1] === 1) {
            current.select({ kind: 'drone', id: contact[o] });
            return contact[o];
        }
        return null;
    });
    expect(id).not.toBeNull();
    await expect(page.getByTestId('silent-banner')).toContainText('as last heard at the station');
    await expect(page.locator('.card-head')).not.toContainText('Awaiting station report');
    const before = await page.locator('.card-summary').innerText();
    await page.evaluate(() => {
        const w = window as unknown as TestWindow, s = w.__skeinStore.getState();
        if (s.droneInfo) w.__skeinStore.setState({ droneInfo: { ...s.droneInfo, pos: { e: 777777, n: 777777, u: 777777 }, footprint: [777777] } });
        w.__skeinRender.request();
    });
    await expect(page.locator('.card-summary')).toHaveText(before);
    await expect(page.getByTestId('facts').filter({ hasText: '777777' })).toHaveCount(0);
    await expect.poll(() => labelsOutside(page)).toEqual([]);
    await page.screenshot({ path: 'captures/m2b/silent-drone.png' });
});

test('the contested run fits the 64 MiB snapshot budget and restores an active-source state after thinning', async ({ page }) => {
    test.setTimeout(240000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?scenario=/valley-watch-contested.json&seed=1&lookahead=0&snapshotBudget=64');
    await expect(page.getByTestId('stage')).toBeVisible();
    const active = await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        s.pause();
        await s.seek(6500);
        const current = (window as unknown as TestWindow).__skeinStore.getState();
        return {
            digest: await s.transport!.query('digest', 0),
            truth: await s.transport!.query('interferenceTruth', 0),
            memory: await s.transport!.query('memory', 0),
            links: Array.from(current.curr!.radioLinks!),
            drones: current.session!.drones,
        };
    });
    expect(active.memory.tick).toBe(6500);
    expect(active.truth.jammers.filter((source) => source.active)).toHaveLength(1);
    expect(active.truth.jammers[0].footprint.length).toBeGreaterThan(0);
    // One-way reports can keep all 50 drones heard even while some cannot receive. Prove a
    // routing partition from the true two-way graph, rather than conflating it with station silence.
    const reached = new Set([0]), queue = [0];
    for (let next = 0; next < queue.length; next++) {
        for (let at = 0; at < active.links.length; at += RADIO_LINK_STRIDE) {
            const flags = active.links[at + 4];
            if ((flags & 3) !== 3 || (flags & 8) !== 0) continue;
            const [a, b] = [active.links[at], active.links[at + 1]];
            const neighbor = a === queue[next] ? b : b === queue[next] ? a : null;
            if (neighbor === null || reached.has(neighbor)) continue;
            reached.add(neighbor);
            queue.push(neighbor);
        }
    }
    expect(reached.size).toBeLessThan(active.drones + 1);
    expect(active.memory.budgetBytes).toBe(64 * 1024 * 1024);
    expect(active.memory.snapshotBytes).toBeLessThanOrEqual(active.memory.budgetBytes);

    const end = await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        await s.seek(s.session!.durationTicks);
        return s.transport!.query('memory', 0);
    });
    expect(end.tick).toBe(12000);
    expect(end.horizon).toBe(12000);
    expect(end.budgetBytes).toBe(64 * 1024 * 1024);
    expect(end.snapshotBytes).toBeLessThanOrEqual(end.budgetBytes);
    expect(end.snapshots).toBeLessThan(end.tick / SNAPSHOT_INTERVAL + 1);

    const restored = await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        await s.seek(6500);
        return {
            digest: await s.transport!.query('digest', 0),
            truth: await s.transport!.query('interferenceTruth', 0),
            memory: await s.transport!.query('memory', 0),
        };
    });
    expect(restored.memory.tick).toBe(6500);
    expect(restored.memory.snapshotBytes).toBeLessThanOrEqual(restored.memory.budgetBytes);
    expect(restored.digest).toBe(active.digest);
    expect(restored.truth).toEqual(active.truth);
    expect(errors).toEqual([]);
});
