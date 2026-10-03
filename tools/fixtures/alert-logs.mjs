#!/usr/bin/env node
// The real event logs the alert derivation's tests read (web/src/ui/alerts.test.ts; M1.5c Task 6, Task 1 review n-3),
// committed as web/src/ui/fixtures/alert-logs.json, so they come from the engine rather than by hand:
// - a custody world: Valley Watch, seed 1, its events for T008, T009 and T010 from tick 2,450 to 3,315, Custody events
//   aside (each event naming one of those numbers, or retiring one);
// - an entry annunciated four times: Valley Watch, seed 2, T013's events from tick 3,880 to 4,619, Custody events aside
//   (its staleness reopens three times; Task 6 re-review m-1);
// - a patrol world: Test Ridges, seed 1, the whole log.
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

/** An excerpt's events: those from `from` to `to` naming one of its `numbers`, Custody events aside. */
const excerpt = (x) =>
  events(x.scenario, x.seed, x.to + 1).filter((e) => e.tick >= x.from && e.tick <= x.to && !('Custody' in e.kind) && names(e, x.numbers));

const custody = { scenario: 'scenarios/valley-watch.json', seed: 1, from: 2450, to: 3315, numbers: [8, 9, 10] };
const custodyEvents = excerpt(custody);
const reopens = { scenario: 'scenarios/valley-watch.json', seed: 2, from: 3880, to: 4619, numbers: [13] };
const reopensEvents = excerpt(reopens);
const patrol = { scenario: 'scenarios/test-ridges.json', seed: 1 };
const patrolEvents = events(patrol.scenario, patrol.seed);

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
  `  "patrol": ${block(patrol, patrolEvents)}`,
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
  console.log(`${OUT}: up to date (${custodyEvents.length} + ${reopensEvents.length} + ${patrolEvents.length} events)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${custodyEvents.length} + ${reopensEvents.length} + ${patrolEvents.length} events)`);
}
