import { expect, test } from '@playwright/test';
import type { useStore } from '../src/state/store';
import type { useRadio } from '../src/state/radio';
import { ciTimeout, framesSettled, labelKeys, labelsOutside, openGround } from './frame';
import { KEY } from '../src/ui/labelKeys';
import type { sceneStats } from '../src/scene/sceneStats';
import { MARK } from '../src/scene/marks';
import { SNAPSHOT_INTERVAL } from '../src/worker/session';
import { RADIO_LINK_STRIDE } from '../src/transport/frame';
type TestWindow = {
    __skeinStore: typeof useStore;
    __skeinSceneStats: typeof sceneStats;
    __skeinRadio: typeof useRadio;
    __skeinRender: {
        request(): void;
        frames: number;
    };
    __skeinMarks: {
        count: number;
        kind: Uint8Array;
    };
};
// Loaded-run calibration of the reconciliation's cases is recorded in docs/perf/m2b/measurements.md; the web review lane's
// four cases were timed with the machine quiet, and their budget comments say so.
const onCi = (ms: number) => process.env.CI ? 2 * ms : ms;

test('white cell places and lifts sources; seek and replay links reproduce the same state', async ({ page }) => {
    test.setTimeout(onCi(ciTimeout(9_900)));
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
test('Picture and View as draw zero source geometry even with poisoned truth, including lens transitions', async ({ page }) => {
    test.setTimeout(onCi(ciTimeout(23_300)));
    await page.goto('/?scenario=/valley-watch-radio.json&lookahead=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        s.pause();
        await s.seek(100);
        await s.transport!.inject({ PlaceJammer: { site: { e: 6000, n: 5300 }, power_w: 10 } });
        await s.seek(102);
        s.select({ kind: 'drone', id: 1 });
        s.setLens('truth');
    });
    const geometry = () => page.evaluate((kind) => {
        const w = window as unknown as TestWindow;
        return {
            markers: w.__skeinSceneStats.sourceMarkers,
            footprints: w.__skeinSceneStats.sourceFootprintSegments,
            marks: Array.from(w.__skeinMarks.kind.subarray(0, w.__skeinMarks.count)).filter(k => k === kind).length,
        };
    }, MARK.jammer);
    // Positive control from the actual active source: both the symbol writer and the footprint
    // GPU set must contain geometry, so an always-empty test hook cannot prove the boundary.
    await expect.poll(async () => (await geometry()).markers).toBe(1);
    await expect.poll(async () => (await geometry()).footprints).toBeGreaterThan(0);
    await expect.poll(async () => (await geometry()).marks).toBe(1);
    await framesSettled(page);
    // Three 2 Hz query periods return identical Truth answers; a paused scene owes no canvas redraw.
    const drawn = await page.evaluate(async () => {
        const render = (window as unknown as TestWindow).__skeinRender;
        const before = render.frames;
        await new Promise((resolve) => setTimeout(resolve, 1600));
        return {before, after: render.frames};
    });
    expect(drawn.after).toBe(drawn.before);
    const truth = await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('interferenceTruth', 0));
    expect(truth.jammers[0].footprint.length).toBeGreaterThan(0);
    // A syntactically valid, current-tick truth answer is deliberately kept in the store in each
    // forbidden lens. Its nonempty geometry must be rejected by the actual rendering paths.
    for (const lens of ['picture', 'view', 'truth', 'view', 'picture'] as const) {
        await page.evaluate(({ lens, truth }) => {
            const w = window as unknown as TestWindow;
            w.__skeinStore.getState().setLens(lens);
            w.__skeinRadio.setState({ truth: { ...truth, jammers: truth.jammers.map(source => ({ ...source, id: 999 })) } });
            w.__skeinRender.request();
        }, { lens, truth });
        await framesSettled(page);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().lens)).toBe(lens);
        if (lens !== 'truth') expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinRadio.getState().truth?.jammers[0].id)).toBe(999);
        if (lens === 'view') expect((await page.locator('.label:not([hidden])').allTextContents()).join(' ')).not.toMatch(/T\d{3}/);
        if (lens === 'truth') {
            expect((await geometry()).markers).toBe(1);
            expect((await geometry()).footprints).toBeGreaterThan(0);
        } else {
            expect(await geometry(), lens).toEqual({ markers: 0, footprints: 0, marks: 0 });
            expect((await page.locator('.label:not([hidden])').allTextContents()).join(' ')).not.toContain('J999');
        }
    }
    await expect.poll(() => labelsOutside(page)).toEqual([]);
});

test('the measured region and its label give way to the true links in Truth while Comms is on, and the legend says so; with Comms off the region and its label are drawn again (ruling (c))', async ({ page }) => {
    // Three local runs, one worker, the machine quiet: 17.6, 17.4 and 17.3 s; the slowest taken. Timed quiet, not loaded:
    // no loaded run of it is recorded in docs/perf/m2b/measurements.md.
    test.setTimeout(onCi(ciTimeout(17_600)));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/?scenario=/valley-watch-contested.json&seed=1&lookahead=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); s.pause(); await s.seek(4200); });
    // The Layers legend, whose measured interference row says where the region is drawn.
    await page.keyboard.press('l');
    const caption = page.getByTestId('layers-panel').locator('[data-row="interference"] .layer-caption');
    const measured = () => page.evaluate(() => (window as unknown as TestWindow).__skeinSceneStats.measuredRegionSegments);
    // Positive control: at 7:00 the scripted source is on and the station's picture holds raised cells, drawn in Picture.
    await expect.poll(measured).toBeGreaterThan(0);
    await page.evaluate(() => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        s.setLens('truth');
        if (!s.layers.comms) s.toggleLayer('comms');
    });
    await framesSettled(page);
    expect(await page.evaluate(() => { const s = (window as unknown as TestWindow).__skeinStore.getState(); return [s.curr?.tick, s.lens, s.layers.comms, s.layers.interference]; })).toEqual([4200, 'truth', true, true]);
    expect(await measured()).toBe(0);
    expect(await labelKeys(page, 'interference')).toEqual([]);
    await expect(caption).toHaveText('Not drawn while Comms is on: its lines would read as true links');
    await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().toggleLayer('comms'));
    await expect.poll(measured).toBeGreaterThan(0);
    await expect(caption).toHaveText('Raised receiver measurements; unsampled ground stays blank');
    // Its label is back. Here the main cluster's cell nearest its centroid has no room among the drones the source degrades
    // (with that cell its only anchor, no label stood), so the label stands by another of the cluster's cells, its other
    // anchors (`addInterferenceLabel`).
    await framesSettled(page);
    expect(await labelKeys(page, 'interference')).toEqual([KEY.interference]);
    expect(errors).toEqual([]);
});

test('about 3 simulated seconds of play in the jamming window rebuild the measured region and its label\'s clusters only for each new radio picture, never per frame', async ({ page }) => {
    // Three local runs, one worker, the machine quiet, with its count held open through the pause: 20.2, 20.1 and 20.2 s;
    // the slowest taken (20.0, 19.9 and 20.1 s before). Timed quiet, not loaded: no loaded run of it is recorded in
    // docs/perf/m2b/measurements.md.
    test.setTimeout(onCi(ciTimeout(20_200)));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/?scenario=/valley-watch-contested.json&seed=1&lookahead=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    // 7:00, inside the scripted source's window (300–900 s), to be played at 1×: a frame a tick, a new picture a second.
    await page.evaluate(async () => { const s = (window as unknown as TestWindow).__skeinStore.getState(); s.pause(); s.setRate(10); await s.seek(4200); });
    // Positive control: the station's picture holds raised cells there, drawn in Picture.
    await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__skeinSceneStats.measuredRegionSegments)).toBeGreaterThan(0);
    await framesSettled(page);
    const counts = () => page.evaluate(() => {
        const w = window as unknown as TestWindow;
        return { region: w.__skeinSceneStats.measuredRegionBuilds, clusters: w.__skeinSceneStats.measuredClusterBuilds, tick: w.__skeinStore.getState().curr!.tick };
    });
    const before = await counts();
    // Play until 30 playback frames have reached the store, then pause. The count runs on through the pause until the
    // frames settle, so it holds every frame that reached the store and every radio picture they brought other than the one
    // the seek landed with, a frame in flight at the pause included.
    type Tally = { frames: number; pictures: Set<unknown>; off: () => void };
    await page.evaluate(async () => {
        const w = window as unknown as TestWindow & { __rebuildTally: Tally };
        const store = w.__skeinStore;
        const landed = store.getState().curr!.radio;
        await new Promise<void>((resolve) => {
            const tally: Tally = { frames: 0, pictures: new Set(), off: () => {} };
            tally.off = store.subscribe((s, p) => {
                if (s.curr === p.curr || s.curr === null) return;
                if (s.curr.radio !== landed) tally.pictures.add(s.curr.radio);
                if (s.curr.stats.ticksStepped > 0 && ++tally.frames === 30) {
                    store.getState().pause();
                    resolve();
                }
            });
            w.__rebuildTally = tally;
            store.getState().play();
        });
    });
    await framesSettled(page);
    const tally = await page.evaluate(() => {
        const t = (window as unknown as { __rebuildTally: Tally }).__rebuildTally;
        t.off();
        return { frames: t.frames, pictures: t.pictures.size };
    });
    const after = await counts();
    const played = { ...tally, ticks: after.tick - before.tick, region: after.region - before.region, clusters: after.clusters - before.clusters };
    // Bounds that hold however loaded the machine is: the frames share each picture object until the next is decoded, a
    // new one at each new simulated second, so fewer pictures than frames; a frame sent with a picture of its own would
    // make them equal.
    expect(played.frames, JSON.stringify(played)).toBeGreaterThanOrEqual(30);
    expect(played.pictures, JSON.stringify(played)).toBeLessThan(played.frames);
    // Each new picture rebuilds the region and its clusters at most once, and the frames between rebuild nothing. 30 frames
    // step 30 ticks or more, so a new second, and with it a new picture and a rebuild, comes.
    expect(played.region, JSON.stringify(played)).toBeGreaterThanOrEqual(1);
    expect(played.region, JSON.stringify(played)).toBeLessThanOrEqual(played.pictures);
    expect(played.clusters, JSON.stringify(played)).toBeGreaterThanOrEqual(1);
    expect(played.clusters, JSON.stringify(played)).toBeLessThanOrEqual(played.pictures);
    expect(errors).toEqual([]);
});

test('a jammed station produces silent cards that ignore a poisoned live drone record', async ({ page }) => {
    test.setTimeout(onCi(ciTimeout(6_900)));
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
    await expect(page.getByTestId('contact-banner')).toContainText('as last heard at the station');
    await expect(page.locator('.card-head')).not.toContainText('Awaiting station report');
    const before = await page.locator('.card-summary').innerText();
    await page.evaluate(async (id) => {
        const w = window as unknown as TestWindow, s = w.__skeinStore.getState();
        const live = await s.transport!.query('drone', id!);
        if (!live) throw new Error('Expected a live record for the poisoned silent drone');
        w.__skeinStore.setState({ droneInfo: { ...live, pos: { e: 777777, n: 777777, u: 777777 }, footprint: [777777] } });
        w.__skeinRender.request();
    }, id);
    await framesSettled(page);
    await expect(page.locator('.card-summary')).toHaveText(before);
    await expect(page.getByTestId('facts').filter({ hasText: '777777' })).toHaveCount(0);
    await expect.poll(() => labelsOutside(page)).toEqual([]);
    await page.screenshot({ path: 'captures/m2b/silent-drone.png' });
});

// The default budget retains every packed checkpoint; a constrained budget still exercises fallback thinning.
// Final-build loaded maxima: 50.141 s at 64 MiB and 67.861 s at 8 MiB; retain the prior 90.8 s timeout basis.
for (const budgetMiB of [64, 8]) {
    test(`@heavy the contested run ${budgetMiB === 64 ? 'retains all 121 checkpoints' : 'thins checkpoints'} within ${budgetMiB} MiB and restores an active-source state`, async ({ page }) => {
        test.setTimeout(onCi(ciTimeout(90_800)));
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(`/?scenario=/valley-watch-contested.json&seed=1&lookahead=0&snapshotBudget=${budgetMiB}`);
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
        expect(active.memory.budgetBytes).toBe(budgetMiB * 1024 * 1024);
        expect(active.memory.snapshotBytes).toBeLessThanOrEqual(active.memory.budgetBytes);

        const end = await page.evaluate(async () => {
            const s = (window as unknown as TestWindow).__skeinStore.getState();
            await s.seek(s.session!.durationTicks);
            return s.transport!.query('memory', 0);
        });
        expect(end.tick).toBe(12000);
        expect(end.horizon).toBe(12000);
        expect(end.budgetBytes).toBe(budgetMiB * 1024 * 1024);
        expect(end.snapshotBytes).toBeLessThanOrEqual(end.budgetBytes);
        const fullCheckpointCount = end.tick / SNAPSHOT_INTERVAL + 1;
        if (budgetMiB === 64) expect(end.snapshots).toBe(fullCheckpointCount);
        else expect(end.snapshots).toBeLessThan(fullCheckpointCount);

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
}


test('placement and watch-area drawing have one map owner, and Escape cancels the active tool', async ({page}) => {
    test.setTimeout(onCi(ciTimeout(7_900)));
    await page.goto('/?scenario=/valley-watch-radio.json&lookahead=0&at=10');
    await expect(page.getByTestId('stage')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().curr?.tick)).toBe(100);
    await page.keyboard.press('x');
    await page.getByRole('button', {name: 'Place 1 W', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Place 1 W', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('w');
    await expect(page.getByTestId('draw-tool')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Place 1 W', exact: true})).toHaveAttribute('aria-pressed', 'false');
    const point = await openGround(page), box = await page.getByTestId('stage').boundingBox();
    expect(point).not.toBeNull();
    await page.mouse.click(box!.x + point!.x, box!.y + point!.y);
    await expect(page.locator('.draw-outline rect')).toHaveCount(1);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('inputLog', 0))).toEqual([]);
    await page.getByRole('button', {name: 'Place 10 W', exact: true}).click();
    await expect(page.getByTestId('draw-tool')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().tool)).toBe('place');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().tool)).toBe('select');
    await expect(page.getByRole('button', {name: 'Place 10 W', exact: true})).toHaveAttribute('aria-pressed', 'false');
    await page.mouse.click(box!.x + point!.x, box!.y + point!.y);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('inputLog', 0))).toEqual([]);
    await page.keyboard.press('w');
    await expect(page.getByTestId('draw-tool')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('draw-tool')).toHaveCount(0);
    // Closing the shared slot also cancels a placement rather than leaving a hidden map tool armed.
    await page.getByRole('button', {name: 'Place 1 W', exact: true}).click();
    await page.keyboard.press('x');
    await expect(page.getByTestId('exercise-panel')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().tool)).toBe('select');
});

test('below 1500 px a card taking the slot from the exercise panel disarms Place: the tool returns to select and a map click places nothing', async ({page}) => {
    // Three local runs, one worker, the machine quiet: 3.2, 3.1 and 2.9 s, inside the 8.5 s it was given when added. Timed
    // quiet, not loaded: no loaded run of it is recorded in docs/perf/m2b/measurements.md.
    test.setTimeout(onCi(ciTimeout(8_500)));
    await page.setViewportSize({width: 1400, height: 900});
    await page.goto('/?scenario=/valley-watch-contested.json&seed=1&lookahead=0&at=10');
    await expect(page.getByTestId('stage')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().curr?.tick)).toBe(100);
    await page.keyboard.press('x');
    await expect(page.getByTestId('exercise-tag')).toHaveText('EXERCISE');
    await page.getByRole('button', {name: 'Place 1 W', exact: true}).click();
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().tool)).toBe('place');
    // A drone's card takes the slot at this width and unmounts the panel.
    await page.evaluate(() => (window as unknown as TestWindow & {__skeinStore: {getState(): {select(s: {kind: 'drone'; id: number}): void}}}).__skeinStore.getState().select({kind: 'drone', id: 1}));
    await expect(page.getByTestId('exercise-panel')).toHaveCount(0);
    await expect(page.getByTestId('exercise-tag')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().tool)).toBe('select');
    const box = await page.getByTestId('stage').boundingBox();
    await page.mouse.click(box!.x + box!.width * .65, box!.y + box!.height * .4);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('inputLog', 0))).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().tool)).toBe('select');
    await expect(page.getByTestId('toast')).toHaveCount(0);
});

test('at 1600 px with the panel shown in its hatched frame Place still schedules a source, and the lens bar ends with the EXERCISE tag, moving nothing', async ({page}) => {
    // Three local runs, one worker, the machine quiet, the frame's check included: 3.3, 3.3 and 3.3 s, inside the 8.5 s it
    // was given when added. Timed quiet, not loaded: no loaded run of it is recorded in docs/perf/m2b/measurements.md.
    test.setTimeout(onCi(ciTimeout(8_500)));
    await page.setViewportSize({width: 1600, height: 900});
    await page.goto('/?scenario=/valley-watch-contested.json&seed=1&lookahead=0&at=10');
    await expect(page.getByTestId('stage')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().curr?.tick)).toBe(100);
    await expect(page.getByTestId('exercise-tag')).toHaveCount(0);
    // Truth with the Comms words on: the tag ends the bar and moves none of the words before it.
    await page.keyboard.press('c');
    await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().setLens('truth'));
    await expect(page.getByTestId('comms-count')).toBeVisible();
    const words = ['lens-tag', 'comms-count', 'untracked-count'];
    const boxes = () => Promise.all(words.map((id) => page.getByTestId(id).boundingBox()));
    const before = await boxes();
    await page.keyboard.press('x');
    await expect(page.getByTestId('exercise-tag')).toBeVisible();
    expect(await boxes()).toEqual(before);
    const [last, tag] = await Promise.all(['untracked-count', 'exercise-tag'].map((id) => page.getByTestId(id).boundingBox()));
    expect(tag!.x).toBeGreaterThanOrEqual(last!.x + last!.width);
    // The panel's hatched frame (app.css): diagonal stripes drawn as the image of a border that has width.
    expect(await page.getByTestId('exercise-panel').evaluate((el) => { const s = getComputedStyle(el); return { image: s.borderImageSource, width: parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderLeftWidth) > 0 }; })).toEqual({ image: expect.stringMatching(/^repeating-linear-gradient\(45deg, /), width: true });
    await page.getByRole('button', {name: 'Place 1 W', exact: true}).click();
    const box = await page.getByTestId('stage').boundingBox();
    await page.mouse.click(box!.x + box!.width * .65, box!.y + box!.height * .4);
    await expect(page.getByTestId('toast')).toContainText('Exercise input scheduled');
    expect(await page.evaluate(() => (window as unknown as TestWindow).__skeinStore.getState().transport!.query('inputLog', 0))).toHaveLength(1);
    await page.keyboard.press('x');
    await expect(page.getByTestId('exercise-tag')).toHaveCount(0);
});

test('a live lift after seeking replaces an obsolete future lift and rejects invalid branches without changing replay', async ({page}) => {
    test.setTimeout(onCi(ciTimeout(5_600)));
    await page.goto('/?scenario=/valley-watch-radio.json&lookahead=0&at=0');
    await expect(page.getByTestId('stage')).toBeVisible();
    await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        await s.transport!.inject({PlaceJammer: {site: s.session!.scenario.ground_station, power_w: 1}});
        await s.seek(10);
        await s.transport!.inject({LiftJammer: {id: 1}});
        await s.seek(30);
        await s.seek(5);
    });
    const result = await page.evaluate(async () => {
        const s = (window as unknown as TestWindow).__skeinStore.getState();
        const digest = await s.transport!.query('digest', 0), log = await s.transport!.query('inputLog', 0);
        let refused = false;
        try { await s.transport!.inject({LiftJammer: {id: 999}}); } catch { refused = true; }
        const unchanged = digest === await s.transport!.query('digest', 0) && JSON.stringify(log) === JSON.stringify(await s.transport!.query('inputLog', 0));
        const scheduled = await s.transport!.inject({LiftJammer: {id: 1}});
        await s.seek(30);
        const branch = await s.transport!.query('digest', 0);
        await s.seek(0); await s.seek(30);
        return {refused, unchanged, scheduled, log: await s.transport!.query('inputLog', 0), matches: branch === await s.transport!.query('digest', 0)};
    });
    expect(result).toMatchObject({refused: true, unchanged: true, scheduled: 6, matches: true});
    expect(result.log[1]).toEqual({tick: 6, exercise: {LiftJammer: {id: 1}}});
});
