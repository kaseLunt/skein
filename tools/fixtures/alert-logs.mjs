#!/usr/bin/env node
// The real event logs the alert derivation's tests read (web/src/ui/alerts.test.ts; M1.5c Task 6, Task 1 review n-3),
// committed as web/src/ui/fixtures/alert-logs.json, so they come from the engine rather than by hand:
// - a custody world: Valley Watch, seed 1, its events for T013, T014 and T016 from tick 2,200 to 3,315, Custody events
//   aside (each event naming one of those numbers, or retiring one);
// - a chattering staleness: Valley Watch, seed 5, T009's events from its confirmation at tick 1,779 to 2,348, Custody
//   events aside (stale three times, each within 30 s of the measurement before: one entry annunciated three times until
//   staleness took custody's on-delay, now two voided spells and an entry; Task 6 re-review m-1, Task 14's ruling). Its
//   last spell unheld, from 2,247 to 2,348, is one tick longer than the on-delay;
// - a spell of the on-delay exactly: Valley Watch, seed 3, T012's events from its confirmation at tick 4,023 to 4,360,
//   unheld at the station from 4,260 until held again at 4,360, 100 ticks, Custody events aside;
// - a custody entry real events open and clear (M2a Task 5, the controller's ruling): Valley Watch, seed 37, T013's events
//   from its confirmation at tick 4,310 to 4,796, unheld at the station from 4,310 until held at 4,570, Custody events
//   aside;
// - a patrol world: Test Ridges, seed 1, the whole log;
// - a lost track (M1.5c Task 8; Task 1 review's case): Cut Off, seed 10, T013's events from tick 2,900 to its drop at
//   3,297 (last measured at 2,997), Custody events kept, so its entry names its last custodian;
// - three likely duplicates, dropped beside a neighbor (Task 1 review's cases): Valley Watch seed 29, T005 from tick 1,400
//   to its drop at 1,615 (T004 at 45.33 m); Valley Watch seed 10, T006's drop at 429 (T003); Cut Off seed 17, T003's
//   drop at 1,880 (T004), Custody events aside.
// They pin the derivation, never the engine: if the engine's events change, `--check` fails and the file is regenerated
// (and the tests' expectations reread). The moments above are the engine's since a teammate's claim is read by position
// (v0.3.2): the ones before them left their runs, and each was found again by what it shows, on the seed that has it.
// Build the Node package first (`bash tools/parity/parity.sh` does).
//   node tools/fixtures/alert-logs.mjs           rewrite web/src/ui/fixtures/alert-logs.json
//   node tools/fixtures/alert-logs.mjs --check   fail if the committed file is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'web/src/ui/fixtures/alert-logs.json');
const require = createRequire(import.meta.url);
const { WasmSim } = require(join(ROOT, 'crates/skein-wasm/pkg-node/skein_wasm.js'));

/** Scenario `path`'s events, seed `seed`, through tick `ticks` (the whole run when omitted). */
function events(path, seed, ticks) {
  const scenarioJson = readFileSync(join(ROOT, path), 'utf8');
  const scenario = JSON.parse(scenarioJson);
  const headerPath = join(ROOT, dirname(path), scenario.terrain);
  const headerJson = readFileSync(headerPath, 'utf8');
  const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
  const roadsJson = readFileSync(join(ROOT, dirname(path), scenario.roads), 'utf8');
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, BigInt(seed));
  const end = ticks ?? Number(sim.durationTicks());
  const out = [];
  for (let done = 0; done < end; done += 100) {
    sim.stepN(Math.min(100, end - done));
    out.push(...JSON.parse(sim.drainEventsJson()));
  }
  return out;
}

/** Whether event `e` names one of `numbers`, as its number or the number it retired. */
const names = (e, numbers) => {
  const k = Object.values(e.kind)[0];
  return [k.number, k.retired].some((n) => numbers.includes(n));
};

/** An excerpt's events: those from `from` to `to` naming one of its `numbers`, Custody events aside unless it keeps them. */
const excerpt = (x) =>
  events(x.scenario, x.seed, x.to + 1).filter((e) => e.tick >= x.from && e.tick <= x.to && (x.custody === true || !('Custody' in e.kind)) && names(e, x.numbers));

const custody = { scenario: 'scenarios/valley-watch.json', seed: 1, from: 2200, to: 3315, numbers: [13, 14, 16] };
const custodyEvents = excerpt(custody);
const reopens = { scenario: 'scenarios/valley-watch.json', seed: 5, from: 1779, to: 2348, numbers: [9] };
const reopensEvents = excerpt(reopens);
const onDelay = { scenario: 'scenarios/valley-watch.json', seed: 3, from: 4023, to: 4360, numbers: [12] };
const onDelayEvents = excerpt(onDelay);
const heldAgain = { scenario: 'scenarios/valley-watch.json', seed: 37, from: 4310, to: 4796, numbers: [13] };
const heldAgainEvents = excerpt(heldAgain);
const patrol = { scenario: 'scenarios/test-ridges.json', seed: 1 };
const patrolEvents = events(patrol.scenario, patrol.seed);
const lost = { scenario: 'scenarios/cut-off.json', seed: 10, from: 2900, to: 3297, numbers: [13], custody: true };
const lostEvents = excerpt(lost);
const duplicateCases = [
  { scenario: 'scenarios/valley-watch.json', seed: 29, from: 1400, to: 1615, numbers: [5] },
  { scenario: 'scenarios/valley-watch.json', seed: 10, from: 429, to: 429, numbers: [6] },
  { scenario: 'scenarios/cut-off.json', seed: 17, from: 1880, to: 1880, numbers: [3] },
];
const duplicateLogs = duplicateCases.map(excerpt);
const duplicateEvents = duplicateLogs.flat();

/** A log's block: its description's fields, then its events one to a line. */
const block = (meta, list) =>
  [
    '{',
    ...Object.entries(meta).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
    '    "events": [',
    list.map((e) => `      ${JSON.stringify(e)}`).join(',\n'),
    '    ]',
    '  }',
  ].join('\n');
const text = [
  '{',
  `  "generator": "node tools/fixtures/alert-logs.mjs",`,
  `  "custody": ${block(custody, custodyEvents)},`,
  `  "reopens": ${block(reopens, reopensEvents)},`,
  `  "onDelay": ${block(onDelay, onDelayEvents)},`,
  `  "heldAgain": ${block(heldAgain, heldAgainEvents)},`,
  `  "patrol": ${block(patrol, patrolEvents)},`,
  `  "lost": ${block(lost, lostEvents)},`,
  `  "duplicates": [${duplicateCases.map((x, i) => block(x, duplicateLogs[i])).join(', ')}]`,
  '}',
  '',
].join('\n');

if (process.argv.includes('--check')) {
  let committed = '';
  try {
    committed = readFileSync(OUT, 'utf8');
  } catch {
    // Missing: out of date.
  }
  if (committed !== text) {
    console.error(`${OUT} is out of date: run node tools/fixtures/alert-logs.mjs`);
    process.exit(1);
  }
  console.log(`${OUT}: up to date (${custodyEvents.length} + ${reopensEvents.length} + ${onDelayEvents.length} + ${heldAgainEvents.length} + ${patrolEvents.length} + ${lostEvents.length} + ${duplicateEvents.length} events)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${custodyEvents.length} + ${reopensEvents.length} + ${onDelayEvents.length} + ${heldAgainEvents.length} + ${patrolEvents.length} + ${lostEvents.length} + ${duplicateEvents.length} events)`);
}
