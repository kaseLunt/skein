import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { RATES } from '../state/store';
import { outsideFace } from '../ui/glyphs';
import { STEPS, type Step, captionIndex, rateOf, scriptedSeconds, viewAt } from './steps';

const SCENARIOS = join(fileURLToPath(new URL('.', import.meta.url)), '../../../scenarios');

/** What a step's checks read of its committed scenario file. */
interface ScenarioFile {
  duration_s: number;
  fleet: { count: number };
  channel?: string;
  link_cuts?: { nodes: number[]; from_s: number; to_s: number }[];
  mast?: { height_m: number; up_at_s: number };
  jammers?: { on: [number, number][] }[];
}

const scenarioOf = (step: Step): ScenarioFile => JSON.parse(readFileSync(join(SCENARIOS, step.scenario), 'utf8')) as ScenarioFile;

describe('the tour’s steps against the committed scenarios (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  test('five steps, one per moment, in the design’s order', () => {
    expect(STEPS.map((s) => s.title)).toEqual(['Held at a glance', 'Hand off before losing sight', 'Jammed', 'Cut off, still working', 'Reach restored, and why']);
    expect(STEPS.map((s) => `${s.scenario} ${s.seed}`)).toEqual(['/valley-watch.json 1', '/crossing.json 6', '/valley-watch-contested.json 1', '/cut-off.json 1', '/far-valleys.json 1']);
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

  test('every step’s speed is a rate the timeline offers, and a drone it selects is one the scenario flies', () => {
    for (const step of STEPS) {
      expect(RATES as readonly number[], step.title).toContain(rateOf(step.speed));
      expect(rateOf(step.speed), step.title).toBe(step.speed * 10);
      const fleet = scenarioOf(step).fleet.count;
      for (const sel of [step.select, ...step.captions.map((c) => c.select)]) {
        if (sel?.kind === 'drone') expect(sel.id >= 1 && sel.id <= fleet, `${step.title}: D${sel.id} of ${fleet}`).toBe(true);
        // A track's identity is not known before the run: the tour selects drones alone.
        expect(sel?.kind ?? 'drone', step.title).toBe('drone');
      }
    }
  });

  test('each scene opens before the moment its captions name: the source’s switch-on, the cut and its heal, the mast’s raise', () => {
    const [, , jammed, cut, far] = STEPS;
    const on = scenarioOf(jammed).jammers![0].on[0];
    expect([jammed.start < on[0], jammed.captions[1].at > on[0], jammed.captions[jammed.captions.length - 1].at < on[1]]).toEqual([true, true, true]);
    expect(jammed.captions[0].text).toContain('T+05:00');
    const c = scenarioOf(cut).link_cuts![0];
    expect([c.nodes.length, c.from_s, c.to_s]).toEqual([15, 300, 420]);
    expect([cut.start < c.from_s, cut.captions[cut.captions.length - 1].at > c.to_s]).toEqual([true, true]);
    expect([cut.captions[0].text.includes('T+05:00'), cut.captions[0].text.includes('15 of them'), cut.captions[3].text.includes('T+07:00')]).toEqual([true, true, true]);
    const mast = scenarioOf(far).mast!;
    expect([mast.height_m, mast.up_at_s]).toEqual([90, 481]);
    expect([far.start < mast.up_at_s, far.captions[1].at > mast.up_at_s]).toEqual([true, true]);
    expect([far.captions[0].text.includes('T+08:01'), far.captions[0].text.includes('90 m')]).toEqual([true, true]);
  });

  test('the fleets the captions count are the scenarios’: fifty drones, six drones', () => {
    expect(STEPS.map((s) => scenarioOf(s).fleet.count)).toEqual([50, 6, 50, 50, 6]);
    expect([STEPS[0].captions[0].text.startsWith('Fifty drones'), STEPS[1].captions[0].text.includes('six drones'), STEPS[3].captions[0].text.startsWith('Fifty drones'), STEPS[4].captions[0].text.startsWith('Six drones')]).toEqual([true, true, true, true]);
  });

  test('the figures the captions quote are the committed measurements’', () => {
    const perf = (file: string) => JSON.parse(readFileSync(join(SCENARIOS, '../docs/perf', file), 'utf8'));
    // Keep-station: custody transfers over Valley Watch's 20 seeds, before and after.
    const keep = perf('m2a/keep-station.json');
    expect([keep.before.valley_watch_20_seeds.transfers, keep.after.valley_watch_20_seeds.transfers]).toEqual([3921, 1193]);
    expect(STEPS[1].captions[3].text).toContain('from 3,921 to 1,193');
    // The measured region: its first raised cell at most 2.2 s after the source switches on, in each of 20 seeds.
    const raised = (perf('m2b/check-interference.json').seeds as { evidence: { first_active_tick: number; first_raised_tick: number } }[]).map((s) => s.evidence.first_raised_tick - s.evidence.first_active_tick);
    expect([raised.length, Math.max(...raised)]).toEqual([20, 22]);
    expect(STEPS[2].captions[2].text).toContain('within 2.2 s of switch-on in 20 test runs');
    // The cut: heard again 0.9 s after the heal on all 20 seeds, silent 4.9 s after it starts (the station's 5 s rule).
    const contact = perf('m2a/check-contact.json') as { contact_s: number; seeds: { silent_after_s: number; heard_again_s: number }[] };
    expect([contact.contact_s, contact.seeds.length, Math.max(...contact.seeds.map((s) => s.heard_again_s)), Math.max(...contact.seeds.map((s) => s.silent_after_s))]).toEqual([5, 20, 0.9, 4.9]);
    expect([STEPS[3].captions[1].text.includes('After 5 s of silence'), STEPS[3].captions[4].text.includes('In 20 test runs every cut-off drone was heard within 0.9 s of the heal')]).toEqual([true, true]);
    // The mast: six drones out before the raise, heard within a second of it, on all 20 seeds.
    const mast = perf('m2a-ui/check-mast.json') as { seeds: { out_before: number; heard_after_s: number }[] };
    expect([mast.seeds.length, Math.min(...mast.seeds.map((s) => s.out_before)), Math.max(...mast.seeds.map((s) => s.heard_after_s))]).toEqual([20, 6, 1]);
    expect(STEPS[4].captions[1].text).toContain('All six drones are heard within a second');
  });

  test('the scripted playback, each step from its start to its last caption at its speed, fits the welcome’s two minutes', () => {
    expect(scriptedSeconds()).toBeLessThanOrEqual(120);
    expect(scriptedSeconds([{ ...STEPS[0], start: 100, speed: 4, captions: [{ at: 100, text: '' }, { at: 140, text: '' }] }])).toBe(10);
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
    expect(files).toEqual(expect.arrayContaining(['About.tsx', 'Guide.tsx', 'steps.ts']));
    const words = (f: string) => readFileSync(join(dir, f), 'utf8').replace(/currentTarget|target="_blank"/g, '');
    expect(files.filter((f) => outside.test(words(f)))).toEqual([]);
    expect(outside.test('a target')).toBe(true);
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
      { at: 110.5, text: 'second', comms: false },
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

  test('the shipped steps: Jammed opens with the Comms layer on, hides it and then shows Truth; Cut off shows Truth and returns; the last step selects D3 after the raise; step 2 holds once, at the handover', () => {
    const views = (s: Step) => s.captions.map((_, i) => viewAt(s, i));
    expect(views(STEPS[2]).map((v) => `${v.lens} ${v.comms}`)).toEqual(['picture true', 'picture true', 'picture false', 'truth false']);
    expect(views(STEPS[3]).map((v) => v.lens)).toEqual(['picture', 'picture', 'truth', 'picture', 'picture']);
    expect(views(STEPS[4]).map((v) => v.select)).toEqual([null, null, { kind: 'drone', id: 3 }, { kind: 'drone', id: 3 }]);
    expect(views(STEPS[1]).map((v) => v.select)).toEqual(Array(4).fill({ kind: 'drone', id: 1 }));
    expect(STEPS.map((s) => s.captions.map((c) => c.hold === true).indexOf(true))).toEqual([-1, 1, -1, -1, -1]);
    // The handover the engine's test pins: outbid at tick 1229, handed over at 1234 (`sim.rs`).
    expect([Math.round(STEPS[1].captions[1].at * 10), Math.round(STEPS[1].captions[2].at * 10)]).toEqual([1229, 1234]);
  });
});
