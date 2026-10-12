#!/usr/bin/env node
// The real event logs the alert derivation's tests read (web/src/ui/alerts.test.ts; M1.5c Task 6, Task 1 review n-3),
// committed as web/src/ui/fixtures/alert-logs.json, so they come from the engine rather than by hand:
// - a custody world: Valley Watch, seed 1, its events for T008, T009 and T010 from tick 2,450 to 3,315, Custody events
//   aside (each event naming one of those numbers, or retiring one);
// - a chattering staleness: Valley Watch, seed 2, T013's events from tick 3,880 to 4,619, Custody events aside (stale four
//   times, each within 30 s of the measurement before: one entry annunciated four times until staleness took custody's
//   on-delay, now three voided spells and an entry; Task 6 re-review m-1, Task 14's ruling);
// - a custody entry real events open and clear (M2a Task 5, the controller's ruling): Valley Watch, seed 3, T005's events
//   from its confirmation at tick 1,334 to 2,414, unheld at the station from 1,968 until held again at 2,414, Custody events
//   aside;
// - a patrol world: Test Ridges, seed 1, the whole log;
// - a lost track (M1.5c Task 8; Task 1 review's case): Cut Off, seed 1, T006's events from tick 2,900 to its drop at
//   3,299 (last measured at 2,999), Custody events kept, so its entry names its last custodian;
// - three likely duplicates, dropped beside a neighbor (Task 1 review's cases): Valley Watch seed 8, T007 from tick 1,300
//   to its drop at 1,666 (T005 at 56.68 m); Valley Watch seed 18, T015's drop at 5,724 (T008); Cut Off seed 4, T016's
//   drop at 4,827 (T014), Custody events aside.
// They pin the derivation, never the engine: if the engine's events change, `--check` fails and the file is regenerated
// (and the tests' expectations reread). Build the Node package first (`bash tools/parity/parity.sh` does).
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

const custody = { scenario: 'scenarios/valley-watch.json', seed: 1, from: 2450, to: 3315, numbers: [8, 9, 10] };
const custodyEvents = excerpt(custody);
const reopens = { scenario: 'scenarios/valley-watch.json', seed: 2, from: 3880, to: 4619, numbers: [13] };
const reopensEvents = excerpt(reopens);
const heldAgain = { scenario: 'scenarios/valley-watch.json', seed: 3, from: 1334, to: 2414, numbers: [5] };
const heldAgainEvents = excerpt(heldAgain);
const patrol = { scenario: 'scenarios/test-ridges.json', seed: 1 };
const patrolEvents = events(patrol.scenario, patrol.seed);
const lost = { scenario: 'scenarios/cut-off.json', seed: 1, from: 2900, to: 3299, numbers: [6], custody: true };
const lostEvents = excerpt(lost);
const duplicateCases = [
  { scenario: 'scenarios/valley-watch.json', seed: 8, from: 1300, to: 1666, numbers: [7] },
  { scenario: 'scenarios/valley-watch.json', seed: 18, from: 5724, to: 5724, numbers: [15] },
  { scenario: 'scenarios/cut-off.json', seed: 4, from: 4827, to: 4827, numbers: [16] },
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
  console.log(`${OUT}: up to date (${custodyEvents.length} + ${reopensEvents.length} + ${heldAgainEvents.length} + ${patrolEvents.length} + ${lostEvents.length} + ${duplicateEvents.length} events)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${custodyEvents.length} + ${reopensEvents.length} + ${heldAgainEvents.length} + ${patrolEvents.length} + ${lostEvents.length} + ${duplicateEvents.length} events)`);
}
