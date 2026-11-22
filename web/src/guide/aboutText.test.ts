import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { outsideFace } from '../ui/glyphs';
import { shortcutFor } from '../ui/keys';
import { tabStop } from './About';
import { COVERS, CREDITS, INTRO, LIMITS, SIMULATED } from './aboutText';
import { STEPS, TOUR_MINUTES } from './steps';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '../../..');
const text = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const json = (path: string) => JSON.parse(text(path));
const count = (n: number) => n.toLocaleString('en-US');

describe('About’s figures against the files they come from (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  const said = [INTRO, ...SIMULATED.map(([, words]) => words), ...LIMITS, COVERS, ...CREDITS];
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
    for (const words of ['Space pauses.', 'Paused. Play or Space goes on.', 'Paused here so this can be read. Play or Space goes on.']) expect(guide, words).toContain(words);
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
