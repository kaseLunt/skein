import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { outsideFace } from '../ui/glyphs';
import { shortcutFor } from '../ui/keys';
import { tabStop } from './About';
import { AGAINST_CENTRAL, COVERS, CREDITS, INTRO, LIMITS, SIMULATED } from './aboutText';
import { STEPS, TOUR_MINUTES } from './steps';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '../../..');
const text = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const json = (path: string) => JSON.parse(text(path));
const count = (n: number) => n.toLocaleString('en-US');

/** The study's readings (docs/perf/why-decentralized/sweep.json), as far as About reads them; `about` defines each field. */
type Contrast = { mean: number; standard_error: number; seeds_lower: number; seeds_equal: number; seeds_higher: number; within_two_standard_errors: boolean; claim_rests_on_this?: boolean };
type Measure = { share: Record<string, number>; contrasts: Record<string, Contrast>; against_undisturbed: { loss: Record<string, Contrast> } | null };
type Cell = {
  seeds: [number, number];
  window_s?: [number, number] | null;
  measures: { over_the_run: Measure; inside_the_window: Measure | null; watched_inside_the_window: Measure | null };
  by_seed: { custody: Record<string, number[]>; watched: Record<string, number[]> };
};
type Sweep = {
  about: string;
  arms: Record<string, unknown>;
  ideal_baseline: Cell & { scenario: string; reading: string };
  families: { key: string; scenario: string; what: string; from_s: number; cut_s: number | null; fleet: number | null; points: (Cell & { step: number })[] }[];
};
type StudyCell = { name: string; scenario: string; cell: Cell };

/**
 * What "Against a central controller" says, built from the study's readings and its scenes (the design is
 * docs/specs/2026-11-22-why-decentralized.md). A cell is the ideal baseline or one step of one family, named by its family's
 * key and its step. A setting is one set of runs: two cells are the same runs where they have one scenario and one window
 * and every run's custody and watch are equal, arm by arm and seed by seed, and such a pair counts once, as its first.
 */
function study(file = 'docs/perf/why-decentralized/sweep.json') {
  const sweep = json(file) as Sweep;
  const cells: StudyCell[] = [
    { name: 'ideal', scenario: sweep.ideal_baseline.scenario, cell: sweep.ideal_baseline },
    ...sweep.families.flatMap((f) => f.points.map((p) => ({ name: `${f.key} ${p.step}`, scenario: f.scenario, cell: p }))),
  ];
  const runs = cells.map((c) => JSON.stringify([c.scenario, c.cell.window_s ?? null, c.cell.by_seed]));
  const settings = cells.filter((_, i) => runs.indexOf(runs[i]) === i);
  const repeats = cells.flatMap((c, i) => (runs.indexOf(runs[i]) === i ? [] : [[c.name, cells[runs.indexOf(runs[i])].name]]));
  // Every cell's seeds are the baseline's, and every scene's fleet and vehicles are the first's: the tests hold both.
  const seeds = sweep.ideal_baseline.seeds[1] - sweep.ideal_baseline.seeds[0] + 1;
  const scenes = [...new Set(cells.map((c) => c.scenario))].map((path) => ({ path, ...(json(path) as { fleet: { count: number }; vehicles: { count: number }; custody?: unknown; link_cuts?: { nodes: number[] }[] }) }));
  const [fleet, vehicles] = [scenes[0].fleet.count, scenes[0].vehicles.count];
  // The two set against each other in a setting: decentralized minus central, custody over the run.
  const contrast = (c: StudyCell) => c.cell.measures.over_the_run.contrasts.decentralized_minus_central;
  // The third family's last step: the station alone on its side of the cut. And what the decentralized team's own drones
  // watch inside that cut, set against the same seeds of the family's step with no cut: its seeds where the two are equal.
  const [, , howMany] = sweep.families;
  const alone = howMany.points[howMany.points.length - 1];
  const watch = alone.measures.watched_inside_the_window?.against_undisturbed?.loss.decentralized;
  const again = reading();
  const sourced = [
    `${settings.length} settings`,
    `the station cut off from all ${fleet} drones`,
    `on ${seeds} seeds each`,
    `on ${again.cellSeeds} of them`,
    `had led by ${again.points(again.file.cell.custody.the_lead_before).toFixed(2)} points of custody`,
    `the gap was ${again.points(again.file.cell.custody.what_remains).toFixed(2)} points`,
    `a gap of ${again.couldShow(again.file.cell.custody.what_remains).toFixed(2)} could have shown`,
    `cut off from ${again.cut} of the ${fleet} drones, on ${again.lostSeeds} seeds`,
    `held ${again.points(again.lost.custody.decentralized_minus_central).toFixed(1)} points more`,
    `on every one of the ${watch?.seeds_equal} seeds`,
    `fly ${fleet} drones over ${vehicles} vehicles`,
  ];
  return { sweep, cells, settings, repeats, seeds, scenes, fleet, vehicles, contrast, howMany, alone, watch, sourced };
}

/**
 * The lead read again on seeds no file had named (docs/perf/why-decentralized/replication.json, by the design note's
 * fifth addendum), as far as About reads it: the cell on both codes, and the settings named for a claim on their own
 * seeds. A figure is a mean of per-seed differences, decentralized less central; `points` gives its size in points of
 * custody, whichever way it lies.
 */
type Figure = { mean: number; standard_error: number; n: number; shown: string; smallest_difference_it_could_show: number; shown_ahead?: string };
type Reading = {
  about: { seeds: { cell: [number, number]; settings: [number, number] } };
  cell: { scenario: string; seeds: [number, number]; custody: { the_rise: Figure; the_lead_before: Figure; the_leads_change: Figure; what_remains: Figure }; outcome: { number: number } };
  settings: {
    key: string;
    scenario: string;
    seeds: [number, number];
    claim_rests_on_this: boolean;
    points: { family: string; step: number }[];
    custody: { decentralized_minus_central: Figure };
    the_claim: { seeds: [number, number]; watched_by_the_team: { decentralized_minus_central: Figure } } | null;
  }[];
};
function reading() {
  const file = json('docs/perf/why-decentralized/replication.json') as Reading;
  const seedsOf = ([first, last]: [number, number]) => last - first + 1;
  const claims = file.settings.filter((s) => s.claim_rests_on_this);
  const [lost] = claims;
  // In points of custody: a figure's size, and the difference its seeds could have shown.
  const points = (f: Figure) => Math.abs(f.mean) * 100;
  const couldShow = (f: Figure) => f.smallest_difference_it_could_show * 100;
  return { file, claims, lost, cut: lost.points[0].step, cellSeeds: seedsOf(file.cell.seeds), lostSeeds: seedsOf(lost.seeds), points, couldShow };
}

describe('About’s figures against the files they come from (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  const said = [INTRO, ...SIMULATED.map(([, words]) => words), ...AGAINST_CENTRAL, ...LIMITS, COVERS, ...CREDITS];
  const says = (words: string) => said.some((s) => s.includes(words));

  test('every figure About gives is built here from its file, and no numeral is left over', () => {
    const tile = json('scenarios/tiles/valley-of-fire/tile.json') as { name: string; cols: number; rows: number; cell_m: number; provenance: { elevation: string; roads: string } };
    const imagery = json('scenarios/tiles/valley-of-fire/imagery.json') as { provenance: { imagery: string; acquired: string[] } };
    // The model's defaults, as the two scenarios that write every parameter out have them.
    const written = ['scenarios/ridge-handoff.json', 'scenarios/crossing.json'].map((f) => json(f) as { sensor: { max_range_m: number }; tracking: { report_period_s: number }; custody: { round_period_s: number; horizon_s: number } });
    const [params] = written;
    expect(written[1]).toMatchObject({ sensor: { max_range_m: params.sensor.max_range_m }, tracking: { report_period_s: params.tracking.report_period_s }, custody: { round_period_s: params.custody.round_period_s, horizon_s: params.custody.horizon_s } });
    // Parity: one case a line, native and WebAssembly digests equal on each.
    const cases = text('tools/parity/cases.txt').split('\n').filter((l) => l.trim() !== '' && !l.startsWith('#'));
    // The scale probe: a native build's tick at 200 drones, reported and not gated.
    const scale = json('docs/perf/m2b/scale-200.json') as { command: string; reported_not_gated: boolean; measurement: { drones: number; mean_tick_us: number } };
    expect([scale.command.startsWith('target/release/skein.exe bench'), scale.reported_not_gated]).toEqual([true, true]);
    // The tick's budget: the design's performance table.
    const budget = /^\| Engine tick, Valley Watch \(50 drones, 12 vehicles\), WASM \| ≤ (\d+) ms /m.exec(text('docs/specs/2026-09-24-skein-design.md'));
    expect(budget).not.toBeNull();
    // The scenes the guide offers: the tour's and the closing card's. None flies more than fifty.
    const scenes = new Set([...STEPS.map((s) => s.scenario), ...(readFileSync(join(HERE, 'Guide.tsx'), 'utf8').match(/scenario: '\/[a-z0-9-]+\.json'/g) ?? []).map((m) => m.slice("scenario: '".length, -1))]);
    expect(scenes.size).toBe(7);
    const fleets = [...scenes].map((s) => (json(`scenarios${s}`) as { fleet: { count: number } }).fleet.count);
    const license = text('web/src/fonts/OFL.txt');
    const fonts = readdirSync(join(ROOT, 'web/src/fonts'));
    const sourced = [
      // 1,024 cells of 10 m each way: 10.24 km.
      `about ${Math.round((tile.cols * tile.cell_m) / 1000)} by ${Math.round((tile.rows * tile.cell_m) / 1000)} km of desert`,
      `within ${count(params.sensor.max_range_m)} m`,
      `looking ${params.custody.horizon_s} s ahead`,
      `on ${cases.length} of ${cases.length} test cases`,
      `fly ${Math.max(...fleets)} drones or fewer`,
      `At ${scale.measurement.drones}, one step of the simulation takes ${(scale.measurement.mean_tick_us / 1000).toFixed(1)} ms in a native build, against a budget of ${budget![1]} ms`,
      // Against a central controller: the study's figures, each held to its readings by the three tests below.
      ...study().sourced,
      'USGS 3DEP elevation, 1/3 arc-second, public domain',
      'USDA NAIP, 2022, public domain',
      'SIL Open Font License 1.1',
      'MIL-STD-2525D',
    ];
    let left = said.join('\n');
    for (const words of sourced) {
      expect(says(words), words).toBe(true);
      left = left.split(words).join(' ');
    }
    expect(left.match(/\S*\d\S*/g) ?? []).toEqual([]);
    // The figures written as words, and the credits, each against its file.
    expect([says('shares that twice a second'), 1 / params.tracking.report_period_s]).toEqual([true, 2]);
    expect([says('Once a second the drones bid for each vehicle'), params.custody.round_period_s]).toEqual([true, 1]);
    expect([tile.name, says('The place is Valley of Fire, Nevada.')]).toEqual(['Valley of Fire, NV', true]);
    expect([tile.provenance.elevation.startsWith('USGS 3DEP 1/3 arc-second'), tile.provenance.elevation.includes('public domain')]).toEqual([true, true]);
    expect([tile.provenance.roads.startsWith('US Census TIGER/Line'), tile.provenance.roads.includes('public domain'), says('Roads: US Census TIGER/Line, public domain.')]).toEqual([true, true, true]);
    // "Shown in gray": the drape is the imagery's luma alone.
    expect([imagery.provenance.imagery.startsWith('USDA NAIP 2022'), imagery.provenance.imagery.includes('public domain'), imagery.provenance.acquired.every((d) => d.startsWith('2022-')), imagery.provenance.imagery.includes('luma'), says('shown in gray')]).toEqual([true, true, true, true, true]);
    expect([license.includes('IBM Corp.'), license.includes('SIL Open Font License, Version 1.1'), fonts.some((f) => f.startsWith('IBMPlexSans-')), fonts.some((f) => f.startsWith('IBMPlexMono-')), says('Type: IBM Plex Sans and IBM Plex Mono, © IBM Corp.')]).toEqual([true, true, true, true, true]);
    expect(text('docs/specs/2026-09-24-skein-design.md')).toContain('Symbols are drawn to MIL-STD-2525D');
    // The key About names is the one that shows the imagery.
    expect([says('Imagery (the B key)'), shortcutFor('b', false)?.label]).toEqual([true, 'Relief or Imagery']);
  });

  test('against a central controller, what was run: the ideal baseline and every distinct step of the three families, two steps of the third being runs of the first, each on the same seeds, the station assigning at the drones’ own round, in scenes of one fleet and one count of vehicles', () => {
    const s = study();
    const [run] = AGAINST_CENTRAL;
    // "The team here has no central controller": no scenario the repository commits has the station assign custody, and
    // the model's default is the auction, so every scene the app opens runs with none.
    const committed = readdirSync(join(ROOT, 'scenarios')).filter((f) => f.endsWith('.json'));
    expect([committed.length > 0, committed.filter((f) => (json(`scenarios/${f}`) as { custody?: { allocation?: string } }).custody?.allocation !== undefined)]).toEqual([true, []]);
    expect(text('crates/skein-model/src/params.rs')).toContain('allocation: Allocation::Auction,');
    expect(run.startsWith('The team here has no central controller. ')).toBe(true);
    // "The same scenes": each of the study's scenes is one the guide opens, in the tour or from its closing card.
    const offered = new Set([...STEPS.map((x) => x.scenario), ...(readFileSync(join(HERE, 'Guide.tsx'), 'utf8').match(/scenario: '\/[a-z0-9-]+\.json'/g) ?? []).map((m) => m.slice("scenario: '".length, -1))]);
    expect(s.scenes.map((x) => [x.path, offered.has(x.path.replace(/^scenarios/, ''))])).toEqual(s.scenes.map((x) => [x.path, true]));
    expect(run).toContain('To see what that is worth, the same scenes were also run with the ground station deciding');
    expect(s.sweep.families.map((f) => f.key)).toEqual(['cut_off', 'valley_watch_contested', 'how_many_lose_the_station']);
    const [cutOff, , howMany] = s.sweep.families;
    // "14 settings": the baseline and every step of the three families, less the two steps of the third that are runs
    // the first already holds. With no drone cut it is Cut Off with no cut. With as many cut as Cut Off cuts, it is Cut
    // Off's own cut held for the third family's window: the third family is Cut Off's world, it cuts the highest ids
    // first, and the drones Cut Off cuts are the fleet's highest ids. `study` then finds the two pairs by its own rule:
    // one scenario, one window, and every run's custody and watch equal in every arm on every seed.
    const cut = s.scenes.find((x) => x.path === cutOff.scenario)!.link_cuts!;
    expect([howMany.scenario, howMany.what.includes('the highest ids first'), cut.length]).toEqual([cutOff.scenario, true, 1]);
    expect(cut[0].nodes).toEqual(Array.from({ length: cut[0].nodes.length }, (_, i) => s.fleet - cut[0].nodes.length + 1 + i));
    expect(s.repeats).toEqual([['how_many_lose_the_station 0', 'cut_off 0'], [`how_many_lose_the_station ${cut[0].nodes.length}`, `cut_off ${howMany.cut_s}`]]);
    expect(s.settings.length).toBe(1 + s.sweep.families.reduce((n, f) => n + f.points.length, 0) - s.repeats.length);
    expect(run).toContain(`${s.settings.length} settings`);
    // "From a perfect network": the first setting is the baseline, on the ideal channel. "To the station cut off from all
    // 50 drones": the last is the third family's last step, which puts the whole fleet on the far side.
    expect([s.settings[0].name, s.sweep.ideal_baseline.reading.includes('on the ideal channel'), s.settings[s.settings.length - 1].cell === s.alone]).toEqual(['ideal', true, true]);
    expect([s.alone.step, howMany.fleet]).toEqual([s.fleet, s.fleet]);
    expect(run).toContain(`from a perfect network to the station cut off from all ${s.fleet} drones`);
    // "On 60 seeds each": every cell names the same seeds, and holds that many runs in every arm.
    const arms = Object.keys(s.sweep.arms);
    expect(arms).toEqual(['decentralized', 'central', 'each_for_itself', 'controller_alone']);
    for (const c of s.cells) {
      expect(c.cell.seeds, c.name).toEqual([1, s.seeds]);
      for (const reading of [c.cell.by_seed.custody, c.cell.by_seed.watched]) expect(Object.entries(reading).map(([arm, of]) => [arm, of.length]), c.name).toEqual(arms.map((arm) => [arm, s.seeds]));
    }
    expect(run).toContain(`on ${s.seeds} seeds each`);
    // "Deciding once a second which drone watches which vehicle": the station's round is the custody round, which no scene
    // of the study sets for itself, so it is the model's default, as the scenario that writes every parameter out has it.
    expect(text('crates/skein-autonomy/src/station.rs')).toMatch(/view\.custody\.allocation == Allocation::Central\s+&& view\s+\.tick\s+\.is_multiple_of\(TrackingParams::ticks\(view\.custody\.round_period_s, view\.dt\)\)/);
    expect([run.includes('with the ground station deciding once a second which drone watches which vehicle'), s.scenes.map((x) => x.custody), (json('scenarios/ridge-handoff.json') as { custody: { round_period_s: number } }).custody.round_period_s]).toEqual([true, s.scenes.map(() => undefined), 1]);
    // "50 drones over 12 vehicles": the study's three scenes, each with that fleet and that many vehicles.
    expect(s.scenes.map((x) => x.path)).toEqual(['scenarios/valley-watch.json', 'scenarios/cut-off.json', 'scenarios/valley-watch-contested.json']);
    expect(s.scenes.map((x) => [x.fleet.count, x.vehicles.count])).toEqual(s.scenes.map(() => [s.fleet, s.vehicles]));
    expect(AGAINST_CENTRAL[3]).toContain(`These scenes fly ${s.fleet} drones over ${s.vehicles} vehicles`);
    // "Are not measured": no scene above has another fleet, and the design's last words set the three aside by name.
    expect(text('docs/specs/2026-11-22-why-decentralized.md')).toMatch(/A scarcer fleet, vehicles that arrive during\s+a cut and drones that are lost are other questions\./);
    expect(AGAINST_CENTRAL[3]).toContain('A scarcer fleet, vehicles that arrive during a break and drones that are lost are not measured.');
    // "Which leaves an auction little to decide": the release note's own reading of why so little separates the arms, at
    // this fleet and this many vehicles. It is a reading and no measurement, and the paragraph says no more than it.
    expect(text('docs/releases/v0.3-why-decentralized.md')).toMatch(new RegExp(`Why so little separates the arms: ${s.fleet} drones to ${s.vehicles} vehicles[\\s\\S]{0,240}so an auction has little left to\\s+decide\\.`));
    // Each of the two paragraphs is the sentences held above and no more, and the four paragraphs are all there are: a
    // sentence or a paragraph added would be held to nothing here. The other two are held so in the tests below.
    expect(run).toBe([
      'The team here has no central controller.',
      `To see what that is worth, the same scenes were also run with the ground station deciding once a second which drone watches which vehicle: ${s.settings.length} settings, from a perfect network to the station cut off from all ${s.fleet} drones, on ${s.seeds} seeds each.`,
    ].join(' '));
    expect(AGAINST_CENTRAL[3]).toBe([
      `These scenes fly ${s.fleet} drones over ${s.vehicles} vehicles, which leaves an auction little to decide.`,
      'A scarcer fleet, vehicles that arrive during a break and drones that are lost are not measured.',
    ].join(' '));
    expect(AGAINST_CENTRAL.length).toBe(4);
  });

  test('against a central controller, the two set against each other: the station ahead in every setting of the reading before; the fault counted in every seed before its repair and in none after; the lead read again on seeds no file had named, shown before the repair, shown smaller after it and what remains inside two standard errors, the first of the outcomes fixed beforehand; the controller shown ahead at the one other setting named for a claim; and the controller’s arms not told apart at any cell a claim rests on', () => {
    const s = study();
    const r = reading();
    const [, both] = AGAINST_CENTRAL;
    // The measure is the operator's picture's: custody over the run, the readings' primary measure.
    expect(s.sweep.about).toContain("The primary measure, over_the_run, is custody in the operator's picture against the truth");
    expect(s.seeds).toBe(60);
    // "An earlier reading had the station slightly ahead in every setting": the reading before this one, of the arms as
    // they were before a claim was read by position, kept beside it. It has the same settings, and in each the central
    // arm is higher by more than two standard errors, and by under a point in all but one.
    const before = study('docs/perf/why-decentralized/sweep-third.json');
    expect([before.sweep.about.includes('its three addenda'), s.sweep.about.includes('each reads a claim by position, as the fourth says')]).toEqual([true, true]);
    expect(before.settings.map((c) => c.name)).toEqual(s.settings.map((c) => c.name));
    for (const c of before.settings) {
      const d = before.contrast(c);
      expect([d.mean < 0, d.within_two_standard_errors, -d.mean > 2 * d.standard_error], c.name).toEqual([true, false, true]);
    }
    expect(before.settings.filter((c) => -before.contrast(c).mean >= 0.01).map((c) => c.name)).toEqual(['how_many_lose_the_station 45']);
    expect(both).toContain('An earlier reading had the station slightly ahead in every setting.');
    // "A fault in the team, two drones holding one vehicle under different names": the identity gate's first row counts
    // such holds that last over 30 s, on the decentralized team. Every seed had one before the repair and none has after.
    const gate = json('docs/perf/identity/gate.json') as { cell: { arm: string }; passed: boolean; rows: { row: number; figure: string; holds: boolean; pairs: { before: number; after: number }[] }[] };
    const [episodes] = gate.rows;
    expect([gate.cell.arm, gate.passed, episodes.row, episodes.figure.startsWith('duplicate-custody episodes over 30 s'), episodes.holds]).toEqual(['decentralized', true, 1, true, true]);
    expect([episodes.pairs.length > 0, episodes.pairs.every((p) => p.before >= 1), episodes.pairs.every((p) => p.after === 0)]).toEqual([true, true, true]);
    expect(both).toContain('A fault was then found in the team and repaired, two drones holding one vehicle under different names.');
    // "The two were then measured again on other seeds, chosen before any was run": the reading's seeds are named in the
    // design note's fifth addendum, written before the tool that made the runs, which says no tool, test, scenario or
    // note names one of them. They are none of the study's.
    const note = text('docs/specs/2026-11-22-why-decentralized.md');
    expect(note).toMatch(/Written on 2026-11-28, before the tool that makes this reading exists/);
    expect(note).toMatch(/No tool, test, scenario or note names a seed from 3001 to 3480\./);
    expect([r.file.cell.seeds, r.file.about.seeds.cell, r.file.cell.seeds[0] > s.sweep.ideal_baseline.seeds[1]]).toEqual([[3001, 3480], [3001, 3480], true]);
    expect(both).toContain('The two were then measured again on other seeds, chosen before any was run.');
    // "On a perfect network, on 480 of them, the station had led by 0.30 points … before the repair, and after it the gap
    // was 0.07 points, which is less than those seeds can tell from none": the cell is the study's ideal baseline's scene,
    // on both codes. The lead before the repair is the station's, beyond two of its standard errors. Its change is above
    // zero and beyond two. What remains lies the station's way and inside two, and the cell could have shown more than
    // it reads. That is the first of the five outcomes the addendum fixed before the run. The sentence does not say the
    // lead is gone, and does not say the team is ahead.
    const { the_lead_before: lead, the_leads_change: change, what_remains: remains } = r.file.cell.custody;
    expect(r.file.cell.scenario).toBe(s.sweep.ideal_baseline.scenario);
    expect([lead.n, change.n, remains.n]).toEqual([r.cellSeeds, r.cellSeeds, r.cellSeeds]);
    expect([lead.shown, -lead.mean > 2 * lead.standard_error]).toEqual(['below zero', true]);
    expect([change.shown, change.mean > 2 * change.standard_error]).toEqual(['above zero', true]);
    expect([remains.shown, remains.mean < 0, Math.abs(remains.mean) <= 2 * remains.standard_error, remains.smallest_difference_it_could_show > Math.abs(remains.mean)]).toEqual(['not shown', true, true, true]);
    expect(r.file.cell.outcome.number).toBe(1);
    expect(note).toMatch(/1\. A lead before is shown, its change is shown above zero, and what remains is not a lead beyond two standard\s+errors\./);
    // "A gap of 0.10 could have shown": the addendum lets the outcome be said only with the remaining lead the cell could
    // have shown beside it, which is 2.8 of what remains' own standard errors.
    expect(note).toMatch(/with each size and with the remaining lead the cell could have shown/);
    expect(remains.smallest_difference_it_could_show).toBeCloseTo(2.8 * remains.standard_error, 12);
    const perfect = `On a perfect network, on ${r.cellSeeds} of them, the station had led by ${r.points(lead).toFixed(2)} points of custody in the operator’s picture before the repair, and after it the gap was ${r.points(remains).toFixed(2)} points, which is less than those seeds can tell from none; a gap of ${r.couldShow(remains).toFixed(2)} could have shown.`;
    expect(both).toContain(perfect);
    // "With the station cut off from 30 of the 50 drones, on 240 seeds, the run with the station assigning held 0.5 points
    // more in the operator's picture, and what the drones themselves were watching was not shown to differ": the one
    // setting besides the cell that the addendum named for a claim, the third family's step of that many drones, in the
    // study's scene for it and on the settings' own seeds, none of them the study's. There the central arm is higher by
    // more than two of the standard errors. The addendum has the claim said with what the team itself watches beside
    // it: on the same seeds that difference is inside two of its standard errors.
    expect(r.claims.map((c) => c.key)).toEqual([`${s.howMany.key}-${r.cut}`]);
    expect(s.howMany.points.map((p) => p.step)).toContain(r.cut);
    expect([r.lost.seeds, r.lost.the_claim?.seeds, r.file.about.seeds.settings]).toEqual([[3001, 3240], [3001, 3240], [3001, 3240]]);
    const gap = r.lost.custody.decentralized_minus_central;
    expect([r.lost.scenario, gap.n, gap.shown_ahead, -gap.mean > 2 * gap.standard_error]).toEqual([s.howMany.scenario, r.lostSeeds, 'the controller', true]);
    const watch = r.lost.the_claim!.watched_by_the_team.decentralized_minus_central;
    expect([watch.n, watch.shown, Math.abs(watch.mean) <= 2 * watch.standard_error]).toEqual([r.lostSeeds, 'not shown', true]);
    expect(note).toMatch(/say beside it what the team itself watches reads there/);
    const lost = `With the station cut off from ${r.cut} of the ${s.fleet} drones, on ${r.lostSeeds} seeds, the run with the station assigning held ${r.points(gap).toFixed(1)} points more in the operator’s picture, and what the drones themselves were watching was not shown to differ.`;
    expect(both).toContain(lost);
    // "No difference that was shown": the two questions of what a drone does with no order, each for itself against the
    // controller alone and the auction against each for itself, at every cell the readings mark for a claim: the third
    // family's steps with drones cut. Each is within two standard errors of zero, by its mark and by its figures.
    const questions = ['each_for_itself_minus_controller_alone', 'central_minus_each_for_itself'];
    const claims = s.cells.flatMap((c) => questions.filter((q) => c.cell.measures.over_the_run.contrasts[q].claim_rests_on_this === true).map((q) => ({ at: `${c.name}: ${q}`, d: c.cell.measures.over_the_run.contrasts[q] })));
    expect(claims.map((c) => c.at)).toEqual(s.howMany.points.filter((p) => p.step > 0).flatMap((p) => questions.map((q) => `${s.howMany.key} ${p.step}: ${q}`)));
    for (const c of claims) expect([c.d.within_two_standard_errors, Math.abs(c.d.mean) <= 2 * c.d.standard_error], c.at).toEqual([true, true]);
    // "On the first sixty seeds": those two questions' arms were not run on the other seeds, so the sentence is the
    // study's, on the seeds its first paragraph names.
    expect([s.sweep.ideal_baseline.seeds, s.seeds]).toEqual([[1, 60], 60]);
    expect([claims.length > 0, both.includes('On the first sixty seeds, what a drone did when no order reached it made no difference that was shown.')]).toEqual([true, true]);
    // The paragraph is those six sentences and no more: a sentence added to it would be held to nothing above.
    expect(both).toBe([
      'An earlier reading had the station slightly ahead in every setting.',
      'A fault was then found in the team and repaired, two drones holding one vehicle under different names.',
      'The two were then measured again on other seeds, chosen before any was run.',
      perfect,
      lost,
      'On the first sixty seeds, what a drone did when no order reached it made no difference that was shown.',
    ].join(' '));
  });

  test('against a central controller, the station cut off from every drone: the third family’s last step, its window four minutes, the picture all but empty inside it in every arm, and what the decentralized team’s own drones watch inside it equal to the step with no cut on every seed', () => {
    const s = study();
    const [, , alone] = AGAINST_CENTRAL;
    // "Cut off from every drone for four minutes": the step puts the whole fleet on the far side, for the family's cut.
    const [from, to] = s.alone.window_s!;
    expect([s.alone.step, from, to]).toEqual([s.fleet, s.howMany.from_s, s.howMany.from_s + s.howMany.cut_s!]);
    expect([alone.startsWith('With the station cut off from every drone for four minutes,'), (to - from) / 60]).toEqual([true, 4]);
    // "The operator's picture held almost nothing": custody inside the window is under 2 % in every arm.
    const arms = Object.keys(s.sweep.arms);
    const picture = s.alone.measures.inside_the_window!.share;
    expect([Object.keys(picture), Object.values(picture).every((share) => share >= 0 && share < 0.02)]).toEqual([arms, true]);
    expect(alone).toContain('the operator’s picture held almost nothing.');
    // "The team went on as before: what its own drones were watching was the same as with no break, on every one of the
    // 60 seeds". The team in the app is the decentralized arm: the scenario as written, with no controller. The measure
    // is the drones' own confirmed tracks inside the window, set against the same seeds of the family's step with no cut
    // over the same seconds. It is never set against the picture's level: here it is the team against itself. Its loss is
    // nothing, lower in no seed and higher in none, and equal in every seed the study ran.
    expect(s.sweep.arms.decentralized).toEqual({ label: 'decentralized', skein_run: '(the scenario as written)' });
    expect(s.sweep.about).toContain("The watched_ measures are the same rule read from each drone's own confirmed tracks");
    expect(s.sweep.about).toContain("against_undisturbed sets a step against the same seeds at its family's step with no disruption, over the same seconds: each arm's loss (this step minus that one)");
    expect([s.watch!.mean, s.watch!.seeds_lower, s.watch!.seeds_higher, s.watch!.seeds_equal]).toEqual([0, 0, 0, s.seeds]);
    // And over the whole run each seed's watch is that step's own, figure for figure, which no arm with a controller's is.
    const [undisturbed] = s.howMany.points;
    expect([undisturbed.step, undisturbed.window_s]).toEqual([0, null]);
    expect(arms.filter((arm) => JSON.stringify(s.alone.by_seed.watched[arm]) === JSON.stringify(undisturbed.by_seed.watched[arm]))).toEqual(['decentralized']);
    expect(alone).toContain(`The team went on as before: what its own drones were watching was the same as with no break, on every one of the ${s.watch!.seeds_equal} seeds.`);
    // The paragraph is those two sentences and no more.
    expect(alone).toBe([
      'With the station cut off from every drone for four minutes, the operator’s picture held almost nothing.',
      `The team went on as before: what its own drones were watching was the same as with no break, on every one of the ${s.watch!.seeds_equal} seeds.`,
    ].join(' '));
  });

  test('instructions sent again until every drone has them, the climb to relay in the one scenario that sets it, and the console saying of both what the station has heard, each by premise', () => {
    expect(says('The ground station sends an instruction again until every drone has it, so one given during a break reaches the cut-off drones when it heals. Only one scenario, Stranded, has cut-off drones climb to relay for the others; elsewhere a cut-off team waits for the break to end. What the console says of a climb, of the relay and of who has received an instruction is what the ground station has heard, so it trails what the drones themselves know.')).toBe(true);
    // In the engine: the two gates' committed baselines pass, each on its scenario.
    const intent = json('docs/perf/m2c/check-intent.json') as { scenario: string; passed: boolean; within_design_share: number };
    const reconnect = json('docs/perf/m2c/check-reconnect.json') as { scenario: string; passed: boolean; no_episode: number };
    expect([intent.scenario.startsWith('Cut Off'), intent.passed, intent.within_design_share]).toEqual([true, true, 1]);
    expect([reconnect.scenario.startsWith('Stranded'), reconnect.passed, reconnect.no_episode]).toEqual([true, true, 0]);
    // "Only one scenario, Stranded": the climb is a scenario's choice, and one committed scenario makes it.
    const climbs = readdirSync(join(ROOT, 'scenarios')).filter((f) => f.endsWith('.json') && (json(`scenarios/${f}`) as { custody?: { helpers?: string } }).custody?.helpers === 'climb');
    expect(climbs).toEqual(['stranded.json']);
    // "What the console says … is what the ground station has heard": the contract the console decodes carries the
    // station's reading of a climb and its count of who holds an instruction, and the console's code reads them.
    const contract = readFileSync(join(HERE, '../transport/types.ts'), 'utf8');
    expect([/climbed: boolean/.test(contract), /IntentReceipt: \{ version: number; received: number; fleet: number \}/.test(contract)]).toEqual([true, true]);
    const reads = (file: string, what: RegExp) => what.test(readFileSync(join(HERE, '..', file), 'utf8'));
    expect([reads('scene/Symbols.tsx', /rowClimb\(c, i\)/), reads('ui/orders.ts', /'IntentReceipt' in e\.kind/), reads('ui/stationCard.ts', /if \(s\.climbed\) return 'At the station:/)]).toEqual([true, true, true]);
    // "So it trails what the drones themselves know": the engine's test of it, on Stranded, by name.
    expect(text('crates/skein-engine/src/sim/heal_console_tests.rs')).toContain('fn stranded_the_picture_learns_of_the_climb_from_a_heartbeat_after_the_drone_knows_it()');
    // The tour's last step is that scenario, and the closing card offers it from its start.
    const guide = readFileSync(join(HERE, 'Guide.tsx'), 'utf8');
    expect([STEPS[STEPS.length - 1].scenario, guide.includes("{ scenario: '/stranded.json', name: 'Stranded' }")]).toEqual(['/stranded.json', true]);
    expect(said.some((s) => /not built yet|not yet on this console/i.test(s))).toBe(false);
  });

  test('a heard drone’s card is the drone’s own record and the rest is the station’s: said as a limit, and held to the branch the code takes (M2 D12)', () => {
    expect(says('While a drone is heard, its card reads the drone’s own record, its reasons included; the map, the lists, the counts and a silent drone’s card are built from what the ground station has received. Sending a drone’s reasons over the radio is not built.')).toBe(true);
    const code = (file: string) => readFileSync(join(HERE, '..', file), 'utf8');
    const panel = code('ui/DronePanel.tsx');
    // The branch: the card is chosen by the station's contact with the drone; silent, the station's card; heard, the
    // drone's own, built from the drone query's answer, where the silent one is built from the station query's.
    expect(panel).toContain("if (contact === 'silent') return <SilentCard id={id} />;");
    expect(panel).toContain('return <HeardCard id={id} />;');
    expect([panel.includes('const card = droneCard(info, { ...sampled, lens, viewDrone, coordFormat }, session);'), panel.includes('info: s.droneInfo?.id === id ? usableInfo(s.droneInfo, s.curr) : null,')]).toEqual([true, true]);
    expect([panel.includes('const card = stationCard(info, { coordFormat }, session);'), panel.includes('return { info: s.stationInfo?.id === id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null };')]).toEqual([true, true]);
    // In the engine: the drone query answers with the drone's own decision record, its reasons in it; the station query
    // with the station's fleet entry.
    expect(text('crates/skein-engine/src/sim.rs')).toContain('record: d.record.clone(),');
    expect(text('crates/skein-engine/src/query.rs')).toContain('let e = *self.station_fleet().get(&id)?;');
    // "Not built": no message type carries a decision record, a reason or the options a drone weighed.
    expect(/\bReason\b|DecisionRecord|Alternative/.test(text('crates/skein-model/src/msg.rs'))).toBe(false);
    // The map, the lists and the counts read the station's layers: a drone's state on them is CONTACT's.
    expect([code('scene/contact.ts').includes("The station's knowledge of each drone the display frame holds: CONTACT"), code('ui/lists.ts').includes('const state = droneState(rowActivity(c, i));')]).toEqual([true, true]);
  });

  test('the words: the scale figure is a native build’s, the vehicles are of unknown affiliation, and every character is one Plex Sans draws', () => {
    expect(says('18.9 ms in a native build')).toBe(true);
    expect(says('It has not been compared with real radios or field data.')).toBe(true);
    expect(COVERS).toContain('sensing, tracking, communications, coordination and human supervision, and nothing else');
    expect(COVERS).toContain('unknown affiliation');
    expect(INTRO).toContain('The drones and the vehicles are simulated');
    expect(SIMULATED.map(([term]) => term)).toEqual(['Sensing', 'Tracking', 'Coordination', 'Communications', 'Supervision']);
    for (const s of said) expect(outsideFace(s, 'sans'), s).toEqual([]);
  });

  test('the welcome, the step card and the closing card: the tour’s computed minutes, the count as what the station knows, what Space does, the wait said as a wait, a card for every drone and tracked vehicle, one order, and keys that are bound', () => {
    const guide = readFileSync(join(HERE, 'Guide.tsx'), 'utf8');
    expect(guide).toContain('Take the tour ({TOUR_MINUTES} min)');
    expect(TOUR_MINUTES).toBeGreaterThanOrEqual(3);
    // A step's card says what Space does, playing and paused, and at a hold why the run stopped.
    for (const words of ['Space pauses.', 'Paused. Play or Space goes on.', 'Paused here so this can be read. Play or Space goes on.', 'Paused at the end of this step. Next goes on.']) expect(guide, words).toContain(words);
    expect(shortcutFor(' ', false)?.label).toBe('Play or pause');
    // While a step's scene is simulated to its start, the card says so, and shows no caption.
    expect(guide).toContain('`Preparing this scene: simulating to ${formatClock(Math.round(step.start * hz), hz)}, where it starts. The counts at the top are not the scene’s until then.`');
    // The order a visitor can give in two presses: the button's own words, and the key the card's title gives it.
    expect(guide).toContain('To give an order, open a vehicle’s card and press Set high priority: it goes out through the ground station and asks for two drones on that vehicle.');
    const [track, intent] = [readFileSync(join(HERE, '../ui/TrackPanel.tsx'), 'utf8'), readFileSync(join(HERE, '../ui/intent.ts'), 'utf8')];
    expect([intent.includes("'Set high priority'"), track.includes("'Two custody slots while high: an operator input, sent through the ground station (H)'"), shortcutFor('h', false)?.label]).toEqual([true, true, 'Set or clear high priority on the selected track']);
    // True in all five steps: 0/6 held while six cut-off drones each hold a vehicle is what the station knows.
    expect(guide).toContain('The count at the top is vehicles held: those the ground station knows a drone is watching.');
    expect(STEPS[0].captions[1].text).toContain('is how many vehicles the ground station knows a drone is watching');
    // A selection is a drone or a track: an area's row and a vehicle Truth alone shows open no card.
    expect(guide).toContain('Every drone and every tracked vehicle opens a card, from the map or from its row in a list, and ? lists the keys.');
    expect(guide).not.toMatch(/list row opens a card|watched by a drone right now|\(2 min\)/);
    expect([shortcutFor('?', false)?.label, shortcutFor('g', false)?.label]).toEqual(['This list of keys', 'The guide: the welcome or the tour']);
  });
});

describe('Tab inside About', () => {
  test('Tab and Shift+Tab go round the dialog’s own controls; from the dialog itself Tab goes to the first and Shift+Tab to the last (review finding 8)', () => {
    // Three controls: Close, Source code, Take the tour. The dialog itself is no stop: −1.
    expect([tabStop(-1, 3, false), tabStop(-1, 3, true)]).toEqual([0, 2]);
    expect([0, 1, 2].map((at) => tabStop(at, 3, false))).toEqual([1, 2, 0]);
    expect([0, 1, 2].map((at) => tabStop(at, 3, true))).toEqual([2, 0, 1]);
    expect([tabStop(0, 1, false), tabStop(0, 1, true), tabStop(-1, 1, true)]).toEqual([0, 0, 0]);
  });
});
