import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { LINK_STYLES } from '../scene/radioLinks';
import { RATES } from '../state/store';
import { outsideFace } from '../ui/glyphs';
import { shortcutFor } from '../ui/keys';
import { RUN_FIGURES, figureTicks } from './figures';
import { LOAD_SECONDS, STEPS, type Step, TOUR_MINUTES, captionIndex, frameAt, holdTick, rateOf, readingSeconds, scriptedSeconds, tourSeconds, viewAt, viewChanges } from './steps';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const SCENARIOS = join(ROOT, 'scenarios');

/** What a step's checks read of its committed scenario file. */
interface ScenarioFile {
  duration_s: number;
  ground_station: { e: number; n: number };
  fleet: { count: number; launch_center: { e: number; n: number } };
  vehicles: { count: number };
  areas: unknown[];
  channel?: string;
  link_cuts?: { nodes: number[]; from_s: number; to_s: number }[];
  custody?: { helpers?: string };
  jammers?: { site: { e: number; n: number }; on: [number, number][] }[];
}

const scenarioOf = (step: Step): ScenarioFile => JSON.parse(readFileSync(join(SCENARIOS, step.scenario), 'utf8')) as ScenarioFile;
const perf = (file: string) => JSON.parse(readFileSync(join(ROOT, 'docs/perf', file), 'utf8'));
/** A simulated second as the clock writes it: `T+05:00`. */
const clock = (s: number) => `T+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
/** A count as the captions write it: `3,921`. */
const count = (n: number) => n.toLocaleString('en-US');

describe('the tour’s steps against the committed scenarios (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  test('five steps, one per moment, in the design’s order', () => {
    expect(STEPS.map((s) => s.title)).toEqual(['Held at a glance', 'Hand off before losing sight', 'Jammed', 'Cut off, still working', 'Cut off by terrain, back by itself']);
    expect(STEPS.map((s) => `${s.scenario} ${s.seed}`)).toEqual(['/valley-watch.json 1', '/valley-watch.json 9', '/valley-watch-contested.json 1', '/cut-off.json 1', '/stranded.json 1']);
  });

  test('every step’s scenario file exists, its start and every caption lie inside the run, and its captions are in order from its start', () => {
    for (const step of STEPS) {
      expect(step.scenario, step.title).toMatch(/^\/[a-z0-9-]+\.json$/);
      expect(existsSync(join(SCENARIOS, step.scenario)), step.scenario).toBe(true);
      const run = scenarioOf(step);
      expect(step.start, step.title).toBeGreaterThan(0);
      expect(step.captions.length, step.title).toBeGreaterThan(0);
      // The first caption is the scene's own, from the second it opens at; each next one comes later, inside the run.
      const at = step.captions.map((c) => c.at);
      expect(at[0], step.title).toBe(step.start);
      expect(at, step.title).toEqual([...at].sort((a, b) => a - b));
      expect(new Set(at).size, step.title).toBe(at.length);
      expect(at[at.length - 1], step.title).toBeLessThan(run.duration_s);
      // A caption's second is a whole tick of the 10 Hz run, so it starts on the tick it names.
      for (const a of at) expect(Number.isInteger(Math.round(a * 10 * 1e6) / 1e6), `${step.title} at ${a}`).toBe(true);
    }
  });

  test('every step’s speed is a rate the timeline offers, a drone it selects is one the scenario flies, and a frame is ground inside the terrain tile', () => {
    const tile = JSON.parse(readFileSync(join(SCENARIOS, 'tiles/valley-of-fire/tile.json'), 'utf8')) as { cols: number; rows: number; cell_m: number };
    for (const step of STEPS) {
      expect(RATES as readonly number[], step.title).toContain(rateOf(step.speed));
      expect(rateOf(step.speed), step.title).toBe(step.speed * 10);
      const fleet = scenarioOf(step).fleet.count;
      for (const sel of [step.select, ...step.captions.map((c) => c.select)]) {
        if (sel?.kind === 'drone') expect(sel.id >= 1 && sel.id <= fleet, `${step.title}: D${sel.id} of ${fleet}`).toBe(true);
        // A track's identity is not known before the run: the tour selects drones alone.
        expect(sel?.kind ?? 'drone', step.title).toBe('drone');
      }
      if (step.frame) {
        const f = step.frame;
        expect([f.e0 >= 0, f.n0 >= 0, f.e1 <= tile.cols * tile.cell_m, f.n1 <= tile.rows * tile.cell_m, f.e1 - f.e0 >= 1000, f.n1 - f.n0 >= 1000], step.title).toEqual([true, true, true, true, true, true]);
      }
    }
    // Step 2 is framed on its handover, step 5 on the stranded team; the others show the whole exercise area.
    expect(STEPS.map((s) => s.frame !== undefined)).toEqual([false, true, false, false, true]);
    // No caption names a ground of its own: each framed step keeps its frame.
    expect(STEPS.map((s) => s.captions.map((c) => c.frame !== undefined).indexOf(true))).toEqual([-1, -1, -1, -1, -1]);
    expect([frameAt(STEPS[1], 0), frameAt(STEPS[1], 4), frameAt(STEPS[0], 0), frameAt(STEPS[4], 0), frameAt(STEPS[4], 4)]).toEqual([STEPS[1].frame, STEPS[1].frame, undefined, STEPS[4].frame, STEPS[4].frame]);
    // Step 5's frame holds where the team launches and the watch area its order draws, with 300 m round each. The
    // ground station is outside it, 4 km to the south: its caption says so, and Mesh says what the station hears.
    const [team, world] = [STEPS[4].frame!, scenarioOf(STEPS[4])];
    const inside = (e: number, n: number, pad: number) => e - pad >= team.e0 && e + pad <= team.e1 && n - pad >= team.n0 && n + pad <= team.n1 + pad;
    const launch = world.fleet.launch_center;
    expect(inside(launch.e, launch.n, 200)).toBe(true);
    const order = STEPS[4].inputs![0];
    const polygon = 'input' in order && 'AddWatchArea' in order.input ? order.input.AddWatchArea.polygon : [];
    expect([polygon.length, polygon.every((v) => inside(v.e, v.n, 100))]).toEqual([4, true]);
    const station = world.ground_station;
    expect([station.n < team.n0, Math.round(Math.hypot(launch.e - station.e, launch.n - station.n) / 1000)]).toEqual([true, 4]);
    // The step opens the Orders panel, where its order's line is read, and carries the scenario's own order.
    expect(STEPS.map((s) => s.panel ?? null)).toEqual([null, null, null, null, 'orders']);
    expect(STEPS.map((s) => s.inputs !== undefined)).toEqual([false, false, false, false, true]);
    expect(JSON.parse(JSON.stringify(STEPS[4].inputs))).toEqual(JSON.parse(readFileSync(join(SCENARIOS, 'inputs/stranded-order.json'), 'utf8')));
  });

  test('every caption but a step’s last is on screen long enough to read: its words at three a second and two seconds more, at the step’s speed; a hold waits for the visitor', () => {
    expect([readingSeconds('one two three'), readingSeconds('  one two three four five six  '), readingSeconds('a · b')]).toEqual([3, 4, 3]);
    const short: string[] = [];
    let captions = 0;
    for (const step of STEPS) {
      step.captions.slice(0, -1).forEach((c, i) => {
        captions++;
        if (c.hold) return;
        const shown = (step.captions[i + 1].at - c.at) / step.speed;
        // To a hundredth of a second: the times are tenths of simulated seconds.
        if (shown + 0.005 < readingSeconds(c.text)) short.push(`${step.title}, caption ${i}: ${shown.toFixed(1)} s for ${c.text.trim().split(/\s+/).length} words, needs ${readingSeconds(c.text).toFixed(1)} s`);
      });
    }
    expect(short).toEqual([]);
    expect(captions).toBe(18);
    // The rule bites: at the speeds and times the tour first shipped with, sixteen of its seventeen were short.
    const was: Step = { ...STEPS[2], speed: 2, captions: [{ ...STEPS[2].captions[0], at: 290 }, { ...STEPS[2].captions[1], at: 302.2 }] };
    expect((was.captions[1].at - was.captions[0].at) / was.speed).toBeLessThan(readingSeconds(was.captions[0].text));
    // A hold is the only caption shorter than its reading, and the run stops on it: step 2's handover, step 5's order.
    for (const [n, i] of [[1, 1], [4, 1]]) {
      const held = STEPS[n].captions[i];
      expect([held.hold, (STEPS[n].captions[i + 1].at - held.at) / STEPS[n].speed < readingSeconds(held.text)], `step ${n + 1}`).toEqual([true, true]);
    }
    // Step 5's Truth caption has the time between the climb and the station hearing of it, and is as long as that allows.
    const truth = STEPS[4].captions[2];
    expect([truth.text.trim().split(/\s+/).length, Math.round((STEPS[4].captions[3].at - truth.at) * 10) / 10]).toEqual([20, 8.8]);
  });

  test('a caption that names a moment starts on it: the station’s first lines after the switch-on, the 15 silent after 5 s, heard again after the heal, the order, the climb and the station hearing the climber', () => {
    const [, , jammed, cut, stranded] = STEPS;
    // The source: on at T+05:00, 1,500 m east of the ground station; the station's first report of it within 2.2 s.
    const world = scenarioOf(jammed);
    const [site, on] = [world.jammers![0].site, world.jammers![0].on[0]];
    expect([site.e - world.ground_station.e, site.n - world.ground_station.n]).toEqual([1500, 0]);
    expect(jammed.captions[0].text).toContain(`At ${clock(on[0])} a source of interference switches on east of the ground station`);
    const raised = (perf('m2b/check-interference.json').seeds as { evidence: { first_active_tick: number; first_raised_tick: number } }[]).map((s) => s.evidence.first_raised_tick - s.evidence.first_active_tick);
    expect([raised.length, Math.max(...raised)]).toEqual([20, 22]);
    expect([jammed.start < on[0], jammed.captions[1].at, jammed.captions[jammed.captions.length - 1].at < on[1]]).toEqual([true, on[0] + Math.max(...raised) / 10, true]);
    // The cut: 15 drones from T+05:00 to T+07:00. Its caption comes when the last of them is silent, 4.9 s on, and the
    // heal's when the last is heard again, 0.9 s after it, never before: ten seconds early it would name a count not yet shown.
    const c = scenarioOf(cut).link_cuts![0];
    const contact = perf('m2a/check-contact.json') as { contact_s: number; seeds: { seed: number; silent_after_s: number; heard_again_s: number }[] };
    const [silent, heard] = [Math.max(...contact.seeds.map((s) => s.silent_after_s)), Math.max(...contact.seeds.map((s) => s.heard_again_s))];
    expect([c.nodes.length, c.from_s, c.to_s, contact.contact_s, contact.seeds.length, silent, heard]).toEqual([15, 300, 420, 5, 20, 4.9, 0.9]);
    expect(contact.seeds.find((s) => s.seed === cut.seed)).toMatchObject({ silent_after_s: silent, heard_again_s: heard });
    expect(cut.captions.map((x) => x.at)).toEqual([cut.start, c.from_s + silent, 348, 386, c.to_s + heard]);
    expect([cut.start < c.from_s, cut.captions[1].text.startsWith('Mesh 35/50'), cut.captions[3].at < c.to_s, cut.captions[4].text.startsWith('Heard again')]).toEqual([true, true, true, true]);
    // Stranded, seed 1, by the reconnect gate's own record (docs/perf/m2c/check-reconnect.json): the team out at 24.9 s,
    // the order made at 28.0 s, drone 3 climbed at 29.0 s, the station hearing it again 12.9 s after the team went out,
    // and the last of the six 14.7 s after. The order's caption is on the order's tick, the Truth caption on the
    // climb's, and the picture's on the tick the station hears the climber; the last comes once all six are heard.
    const gate = perf('m2c/check-reconnect.json') as { scenario: string; passed: boolean; seeds: { seed: number; episode_start_s: number; reconnect_s: number; all_heard_s: number; order_s: number; climbs: { drone: number; climbed_s: number }[] }[] };
    const run = gate.seeds.find((x) => x.seed === stranded.seed)!;
    expect([gate.scenario.startsWith('Stranded'), gate.passed, scenarioOf(stranded).custody?.helpers]).toEqual([true, true, 'climb']);
    expect([run.episode_start_s, run.order_s, run.climbs, run.reconnect_s, run.all_heard_s]).toEqual([24.9, 28, [expect.objectContaining({ drone: 3, climbed_s: 29 })], 12.9, 14.7]);
    const back = Math.round((run.episode_start_s + run.reconnect_s) * 10) / 10;
    expect(stranded.captions.map((x) => x.at)).toEqual([stranded.start, run.order_s, run.climbs[0].climbed_s, back, 52.8]);
    expect([stranded.start < run.episode_start_s, stranded.inputs![0].tick, stranded.captions[2].select, stranded.captions[4].at > run.episode_start_s + run.all_heard_s]).toEqual([true, run.order_s * 10, { kind: 'drone', id: run.climbs[0].drone }, true]);
  });

  test('every figure a caption gives is the run’s own, read off the app by the browser test, or comes from the file named here: no numeral is left over', () => {
    const [watch, , jammed, cut, stranded] = STEPS.map(scenarioOf);
    const keep = perf('m2a/keep-station.json') as { before: { valley_watch_20_seeds: { transfers: number } }; after: { valley_watch_20_seeds: { transfers: number } } };
    const contact = perf('m2a/check-contact.json') as { contact_s: number; seeds: { heard_again_s: number }[] };
    const raised = (perf('m2b/check-interference.json').seeds as { evidence: { first_active_tick: number; first_raised_tick: number } }[]).map((s) => s.evidence.first_raised_tick - s.evidence.first_active_tick);
    const north = Math.round(Math.hypot(stranded.fleet.launch_center.e - stranded.ground_station.e, stranded.fleet.launch_center.n - stranded.ground_station.n) / 1000);
    const c = cut.link_cuts![0];
    const key = (k: string, label: string) => {
      expect(shortcutFor(k, false)?.label, k).toBe(label);
      return k;
    };
    /** By step and caption: the words whose figure a committed file gives, each built here from that file. */
    const sourced: Record<number, Record<number, string[]>> = {
      // scenarios/valley-watch.json: twelve vehicles.
      0: { 1: [`out of the ${watch.vehicles.count} in this scenario`] },
      // docs/perf/m2a/keep-station.json: Valley Watch's 20 seeds, before the rule and after.
      1: { 4: ['over 20 runs of this scene', `from ${count(keep.before.valley_watch_20_seeds.transfers)} to ${count(keep.after.valley_watch_20_seeds.transfers)}`] },
      // scenarios/valley-watch-contested.json and docs/perf/m2b/check-interference.json.
      2: { 0: [`At ${clock(jammed.jammers![0].on[0][0])}`], 2: [`within ${Math.max(...raised) / 10} s of switch-on in ${raised.length} test runs`] },
      // scenarios/cut-off.json and docs/perf/m2a/check-contact.json.
      3: {
        0: [`At ${clock(c.from_s)}`, `cuts ${c.nodes.length} of them off`],
        1: [`After ${contact.contact_s} s of silence`],
        3: [`heals at ${clock(c.to_s)}`],
        4: [`In ${contact.seeds.length} test runs`, `within ${Math.max(...contact.seeds.map((s) => s.heard_again_s))} s of the heal`],
      },
      // scenarios/stranded.json (the launch site from the ground station, to the kilometre) and the keys.
      4: {
        0: [`about ${north} km north of the ground station`],
        4: [`Press ${key('3', 'View as the selected drone')} for`, `; ${key('1', 'Operator picture')} returns`],
      },
    };
    expect(keep.before.valley_watch_20_seeds.transfers).toBeGreaterThan(keep.after.valley_watch_20_seeds.transfers);
    expect(stranded.fleet.launch_center.n).toBeGreaterThan(stranded.ground_station.n);
    STEPS.forEach((step, n) => {
      const figures = RUN_FIGURES[n];
      // A drone or a track a caption names is one the run's figures or the step's own selections name.
      const named = new Set([...figures.flatMap((f) => `${f.says} ${f.shows} ${f.read.at === 'row' ? f.read.track : ''}`.match(/\b[DT]\d+\b/g) ?? []), ...[step.select, ...step.captions.map((x) => x.select)].flatMap((sel) => (sel?.kind === 'drone' ? [`D${sel.id}`] : []))]);
      step.captions.forEach((caption, i) => {
        let left = caption.text;
        for (const words of [...figures.filter((f) => f.caption === i).map((f) => f.says), ...(sourced[n]?.[i] ?? [])]) {
          expect(caption.text, `${step.title}, caption ${i}`).toContain(words);
          left = left.split(words).join(' ');
        }
        left = left.replace(/\b[DT]\d+\b/g, (id) => (named.has(id) ? '' : id));
        expect(left.match(/\S*\d\S*/g) ?? [], `${step.title}, caption ${i}: ${caption.text}`).toEqual([]);
      });
      // Every figure belongs to a caption of its step, and is read at a tick inside that caption's time.
      for (const f of figures) {
        expect(f.caption < step.captions.length, f.says).toBe(true);
        for (const tick of figureTicks(step.captions, f, 10)) expect(captionIndex(step, tick, 10), `${f.says} at ${tick}`).toBe(f.caption);
      }
    });
    // The numbers written as words.
    expect([STEPS[0].captions[0].text.startsWith('Fifty drones (blue) search five areas'), watch.fleet.count, watch.areas.length]).toEqual([true, 50, 5]);
    expect([STEPS[0].captions[2].text.includes('the twelfth vehicle'), watch.vehicles.count]).toEqual([true, 12]);
    expect([STEPS[3].captions[0].text.startsWith('Fifty drones'), cut.fleet.count, STEPS[3].captions[0].text.includes('for two minutes'), (c.to_s - c.from_s) / 60]).toEqual([true, 50, true, 2]);
    expect([STEPS[4].captions[0].text.startsWith('Six drones'), STEPS[4].captions[3].text.includes('The other five return'), stranded.fleet.count]).toEqual([true, true, 6]);
    // The card's sentence the last caption gives is the card's own (`RELAY_NOTE`), and its chip the label's word.
    const cards = readFileSync(join(ROOT, 'web/src/ui/stationCard.ts'), 'utf8');
    const says = RUN_FIGURES[4].find((f) => f.read.at === 'climb')!;
    expect([cards.includes(says.shows), STEPS[4].captions[4].text.includes(says.says), readFileSync(join(ROOT, 'web/src/ui/labels.ts'), 'utf8').includes("RELAY_WORD = 'RELAY'")]).toEqual([true, true, true]);
    // The measured region's name in the caption is the Layers panel's and the map label's.
    const region = RUN_FIGURES[2].find((f) => f.read.at === 'region')!;
    expect([readFileSync(join(ROOT, 'web/src/ui/layers.ts'), 'utf8').includes(`label: '${region.shows}'`), readFileSync(join(ROOT, 'web/src/ui/LabelLayer.tsx'), 'utf8').includes(`line1: '${region.shows}'`), region.says.endsWith(region.shows)]).toEqual([true, true, true]);
    // A drone the cut-off step says returns is one of the 15 the script cuts off.
    const returning = RUN_FIGURES[3].find((f) => f.says.startsWith('a returning drone'))!;
    expect(c.nodes).toContain(Number(/D(\d+)$/.exec(returning.shows)![1]));
  });

  test('step 3’s Comms caption is true of every line that layer draws with nothing selected: an arrowhead’s one-way link, a thick bridge, or a weak link shown dotted', () => {
    const styles = LINK_STYLES.map((r) => r.style);
    // Drawn whatever is selected: the three bridge styles and the two one-way ones. Each carries an arrowhead or is a bridge.
    const always = styles.filter((s) => s.draw !== 'none' && !s.selectedOnly);
    expect(always.map((s) => `${s.kind}${s.bridge ? ' bridge' : ''}`)).toEqual(['twoWay bridge', 'oneWayAB bridge', 'oneWayBA bridge', 'oneWayAB', 'oneWayBA']);
    expect(always.every((s) => s.chevron !== 0 || s.bridge === true)).toBe(true);
    // The rest show only for a selected drone, which this step has none of, but for a weak one an end hangs by: dotted.
    expect(styles.filter((s) => s.selectedOnly).map((s) => `${s.kind} ${s.weakShows}`)).toEqual(['cut false', 'twoWay true']);
    expect([STEPS[2].select, ...STEPS[2].captions.map((c) => c.select)].every((sel) => sel === null || sel === undefined)).toBe(true);
    const caption = STEPS[2].captions[1].text;
    for (const words of ['The Comms layer’s lines are radio links that need attention', 'dotted where one is weak', 'an arrowhead where it works one way only', 'thick where part of the network hangs by that one link']) expect(caption, words).toContain(words);
    // The layer is on for that caption and off for the next, which says so.
    expect([viewAt(STEPS[2], 1).comms, viewAt(STEPS[2], 2).comms, STEPS[2].captions[2].text.startsWith('Links hidden')]).toEqual([true, false, true]);
  });

  test('a figure is read at its caption’s first tick and its last, or at the one end the caption names', () => {
    const captions = [{ at: 10 }, { at: 12.5 }, { at: 12.6 }, { at: 30 }];
    const figure = { says: '', read: { at: 'custody' as const }, shows: '' };
    expect(figureTicks(captions, { ...figure, caption: 0 }, 10)).toEqual([100, 124]);
    expect(figureTicks(captions, { ...figure, caption: 0, when: 'first' }, 10)).toEqual([100]);
    expect(figureTicks(captions, { ...figure, caption: 0, when: 'last' }, 10)).toEqual([124]);
    // A caption one tick long, and the last, which has no end: its first tick alone.
    expect(figureTicks(captions, { ...figure, caption: 1 }, 10)).toEqual([125]);
    expect(figureTicks(captions, { ...figure, caption: 3 }, 10)).toEqual([300]);
  });

  test('the tour’s length is computed from the steps: each one’s load, its playback at its speed, the reading of its last caption and of a caption it holds on; the welcome, the README and the design note say that many minutes', () => {
    expect(scriptedSeconds([{ ...STEPS[0], start: 100, speed: 4, captions: [{ at: 100, text: '' }, { at: 140, text: '' }] }])).toBe(10);
    // One step by hand: 8 s to load, 40 simulated seconds at 4×, a held caption of six words and a last one of three.
    const one: Step = { ...STEPS[0], start: 100, speed: 4, captions: [{ at: 100, text: 'a b c' }, { at: 120, text: 'one two three four five six', hold: true }, { at: 140, text: 'x y z' }] };
    expect(tourSeconds([one], 8)).toBe(8 + 10 + 4 + 3);
    expect(tourSeconds([one, one], 0)).toBe(2 * 17);
    const playback = scriptedSeconds();
    const reading = STEPS.reduce((sum, s) => sum + readingSeconds(s.captions[s.captions.length - 1].text), 0) + readingSeconds(STEPS[1].captions[1].text) + readingSeconds(STEPS[4].captions[1].text);
    expect(tourSeconds()).toBeCloseTo(STEPS.length * LOAD_SECONDS + playback + reading, 6);
    expect(TOUR_MINUTES).toBe(Math.round(tourSeconds() / 60));
    // As it stands: the playback, the reading on top of it and the five loads, in whole seconds, and the minutes said.
    expect([Math.round(playback), Math.round(reading), STEPS.length * LOAD_SECONDS, TOUR_MINUTES]).toEqual([196, 98, 35, 5]);
    // Wherever the length is written, it is this one.
    const word = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][TOUR_MINUTES];
    expect(readFileSync(join(ROOT, 'README.md'), 'utf8')).toContain(`[Take the ${word}-minute tour]`);
    expect(readFileSync(join(ROOT, 'docs/specs/2026-11-20-guide-and-tour.md'), 'utf8')).toContain(`**Take the tour (${TOUR_MINUTES} min)**`);
    expect(readFileSync(join(ROOT, 'web/src/guide/Guide.tsx'), 'utf8')).toContain('Take the tour ({TOUR_MINUTES} min)');
  });

  test('the words: plain characters Plex Sans draws, no caption over the card’s length, and nothing outside sensing, tracking, comms, coordination and supervision, in the captions or anywhere in the guide’s source', () => {
    const outside = /weapon|target|strike|engage|attack|enemy|hostile|kill|destroy|lethal|munition|effector/i;
    for (const step of STEPS) {
      for (const c of step.captions) {
        expect(outsideFace(c.text, 'sans'), c.text).toEqual([]);
        expect(c.text.length, c.text).toBeLessThanOrEqual(260);
        expect(c.text, c.text).not.toMatch(outside);
      }
    }
    // The welcome's, the closing card's and About's words, with the comments beside them: every file here but the tests,
    // which name the words they refuse. A link's `target` attribute and a key event's `currentTarget` are the DOM's names.
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'));
    expect(files).toEqual(expect.arrayContaining(['About.tsx', 'Guide.tsx', 'aboutText.ts', 'figures.ts', 'steps.ts']));
    const words = (f: string) => readFileSync(join(dir, f), 'utf8').replace(/currentTarget|target="_blank"/g, '');
    expect(files.filter((f) => outside.test(words(f)))).toEqual([]);
    expect(outside.test('a target')).toBe(true);
    // No caption says a drone takes, outbids or hands over but step 2's, whose browser test reads it off both drones' cards.
    const transfer = /\b(takes?|took|outbids?|outbid|hands? over|handed over|handing over)\b/i;
    expect(STEPS.map((s) => s.captions.some((c) => transfer.test(c.text)))).toEqual([false, true, false, false, false]);
  });
});

describe('the caption shown and the view it sets', () => {
  const step: Step = {
    title: 'A step',
    scenario: '/valley-watch.json',
    seed: 1,
    start: 100,
    lens: 'picture',
    comms: true,
    select: null,
    speed: 2,
    captions: [
      { at: 100, text: 'first' },
      { at: 110.5, text: 'second', comms: false, hold: true },
      { at: 120, text: 'third', lens: 'truth', select: { kind: 'drone', id: 3 } },
      { at: 130, text: 'fourth', lens: 'picture' },
    ],
  };

  test('the caption is the last whose second has come, to the tick; the first before any has, as a seek settles from tick 0', () => {
    expect([0, 999, 1000, 1104, 1105, 1199, 1200, 1300, 99_999].map((tick) => captionIndex(step, tick, 10))).toEqual([0, 0, 0, 0, 1, 1, 2, 3, 3]);
    // The session's own tick rate, not an assumed one.
    expect(captionIndex(step, 2210, 20)).toBe(1);
  });

  test('the view at a caption is the step’s own with each change up to it: a change stays until another caption makes one', () => {
    expect(viewAt(step, 0)).toEqual({ lens: 'picture', comms: true, select: null });
    expect(viewAt(step, 1)).toEqual({ lens: 'picture', comms: false, select: null });
    expect(viewAt(step, 2)).toEqual({ lens: 'truth', comms: false, select: { kind: 'drone', id: 3 } });
    expect(viewAt(step, 3)).toEqual({ lens: 'picture', comms: false, select: { kind: 'drone', id: 3 } });
    // The same selection object at each caption that keeps it, so a caption that changes nothing selects nothing again.
    expect(viewAt(step, 3).select).toBe(viewAt(step, 2).select);
  });

  test('the card sets the whole view at its first showing, then only what a new caption changes: shown again at the same caption it sets nothing, so a lens or a selection the visitor set stays (review finding 7)', () => {
    expect(viewChanges(step, null, 0)).toEqual({ lens: 'picture', comms: true, select: null });
    expect(viewChanges(step, null, 2)).toEqual(viewAt(step, 2));
    // Collapsed and shown at the same caption: nothing, whatever the visitor chose meanwhile.
    for (const i of [0, 1, 2, 3]) expect(viewChanges(step, i, i), `caption ${i}`).toEqual({});
    // A new caption sets what it changes and leaves the rest alone: the Comms layer at the second, not the lens.
    expect(viewChanges(step, 0, 1)).toEqual({ comms: false });
    expect(viewChanges(step, 1, 2)).toEqual({ lens: 'truth', select: { kind: 'drone', id: 3 } });
    expect(viewChanges(step, 2, 3)).toEqual({ lens: 'picture' });
    // Several captions at once, by a seek: what differs between the two, either way.
    expect(viewChanges(step, 0, 3)).toEqual({ comms: false, select: { kind: 'drone', id: 3 } });
    expect(viewChanges(step, 3, 0)).toEqual({ comms: true, select: null });
    // The last step's last caption asks for the 3 key: showing the card again there leaves the lens the visitor took.
    const last = STEPS[4].captions.length - 1;
    expect(viewChanges(STEPS[4], last, last)).toEqual({});
  });

  test('a hold stops the run on the caption’s own tick every time playback reaches it, and at no other time: not at the card’s first showing, not paused, not on the way back, not past it (review finding 5)', () => {
    // Played into: the hold's tick, at the session's tick rate.
    expect(holdTick(step, 0, 1, true, 10)).toBe(1105);
    expect(holdTick(step, 0, 1, true, 20)).toBe(2210);
    // Every time, with no memory of the last: a visitor who seeks back and plays on is stopped there again.
    expect([holdTick(step, 0, 1, true, 10), holdTick(step, 0, 1, true, 10)]).toEqual([1105, 1105]);
    // A slow frame that skipped the hold's caption still stops on it.
    expect(holdTick(step, 0, 2, true, 10)).toBe(1105);
    // The card's first showing, a paused scrub or a seek (`playing` false), the way back, and playing on from the hold.
    expect([holdTick(step, null, 1, true, 10), holdTick(step, 0, 1, false, 10), holdTick(step, 2, 1, true, 10), holdTick(step, 1, 1, true, 10), holdTick(step, 1, 2, true, 10), holdTick(step, 2, 3, true, 10)]).toEqual([null, null, null, null, null, null]);
  });

  test('the shipped steps: Jammed opens with the Comms layer on, hides it and then shows Truth; Cut off shows Truth and returns; step 2 selects D47 and then D28, and holds at the handover; the last step holds at its order, shows the climb in Truth with D3 selected, returns to the picture with nothing selected, and selects D3 again for its card', () => {
    const views = (s: Step) => s.captions.map((_, i) => viewAt(s, i));
    expect(views(STEPS[2]).map((v) => `${v.lens} ${v.comms}`)).toEqual(['picture true', 'picture true', 'picture false', 'truth false']);
    expect(views(STEPS[3]).map((v) => v.lens)).toEqual(['picture', 'picture', 'truth', 'picture', 'picture']);
    expect(views(STEPS[4]).map((v) => [v.lens, v.select?.kind === 'drone' ? v.select.id : null])).toEqual([['picture', null], ['picture', null], ['truth', 3], ['picture', null], ['picture', 3]]);
    // The picture's caption closes the card the Truth caption opened, and the last opens it again.
    expect([viewChanges(STEPS[4], 2, 3), viewChanges(STEPS[4], 3, 4)]).toEqual([{ lens: 'picture', select: null }, { select: { kind: 'drone', id: 3 } }]);
    expect(views(STEPS[1]).map((v) => (v.select?.kind === 'drone' ? v.select.id : null))).toEqual([47, 47, 47, 28, 28]);
    expect(STEPS.map((s) => s.captions.map((c) => c.hold === true).indexOf(true))).toEqual([-1, 1, -1, -1, 1]);
    expect(holdTick(STEPS[4], 0, 1, true, 10)).toBe(280);
    // The handover the search found (Valley Watch seed 9): D47 outbid at tick 2773, handed over at 2778.
    expect([Math.round(STEPS[1].captions[1].at * 10), Math.round(STEPS[1].captions[2].at * 10)]).toEqual([2773, 2778]);
    expect(holdTick(STEPS[1], 0, 1, true, 10)).toBe(2773);
  });
});
