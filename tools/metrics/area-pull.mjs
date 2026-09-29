#!/usr/bin/env node
// Why searchers crowd one mission area before another (the cold visitor's C4, reported, not gated),
// in the engine's own numbers, read through the WASM API; nothing here restates an engine default.
// - Scores. Each drone's decision record (`droneInfoJson`, spec §6.7) keeps the options it weighed
//   at its latest allocation round. Its search options are its search goal, if it is searching, and
//   its best other search cell, each with the priority, staleness, travel cost, teammate penalty and
//   score the engine computed (`Alternative::Search`: urgency × priority ÷ travel cost × penalty,
//   spec §6.4). Per area and sample tick: the drones whose goal lies in it, the options in it and
//   the best and worst of their scores. An area with no option has no score: no drone's goal or
//   best other cell lies in it. The first sample is the first tick at which every drone has decided
//   once, near the launch point.
// - Positions. How many drones are inside each area (`drones()`).
// The areas overlap (the Junction box lies partly in the Highway corridor). A cell counts in the
// area that gives it the priority the engine scored it with: of the areas containing its center
// (the grid from `viewConfigJson`), those of that priority, as `area_priority` takes the highest.
// The centers are checked against each searcher's flight target (`goalCenterCheck`). A drone counts
// in every area it is inside, so it can count in two. Build the Node package first (bash
// tools/parity/parity.sh does).
// Usage: node tools/metrics/area-pull.mjs SCENARIO [SEED]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

/** Floats per drone in the frame's drone layer (`skein_engine::frame::DRONE_STRIDE`): e, n first. */
const DRONE_STRIDE = JSON.parse(WasmSim.frameStrides()).drone;
const AT_TICKS = [600, 1200, 1800, 2400, 3000, 3600, 4200, 4800, 5400, 6000, 7200, 9000, 12000];

const path = process.argv[2];
if (!path) throw new Error('usage: node tools/metrics/area-pull.mjs SCENARIO [SEED]');
const seed = BigInt(process.argv[3] ?? '1');
const scenarioJson = readFileSync(path, 'utf8');
const sc = JSON.parse(scenarioJson);
const headerPath = join(dirname(path), sc.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(path), sc.roads), 'utf8');
const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
/** The engine's search grid (`CellGrid`): square cells numbered row by row from the south-west corner. */
const grid = JSON.parse(sim.viewConfigJson()).search;
const drones = sim.droneCount();

/** Whether `p` lies inside the polygon (even-odd rule, in `MissionArea::contains`' order). */
function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.n > p.n !== b.n > p.n && p.e < a.e + ((p.n - a.n) * (b.e - a.e)) / (b.n - a.n)) c = !c;
  }
  return c;
}

/** A cell's center, as `CellGrid::center` places it. */
function center(cell) {
  return { e: ((cell % grid.cols) + 0.5) * grid.cell_m, n: (Math.floor(cell / grid.cols) + 0.5) * grid.cell_m };
}

/** Every drone's decision record, as the "why?" query returns it. */
function records() {
  const out = [];
  for (let id = 1; id <= drones; id++) {
    const info = sim.droneInfoJson(id);
    if (info) out.push({ id, record: JSON.parse(info).record });
  }
  return out;
}

const penalties = new Set();
/** Search goals whose center matched the record's target (the flight goal the engine set), and not. */
const goalCheck = { matched: 0, mismatched: 0 };

function report(tick) {
  const recs = records();
  const d = sim.drones();
  const areas = sc.areas.map((a) => ({ area: a.name, inside: 0, goals: 0, options: 0, best: null, worstScore: null }));
  for (let i = 0; i + DRONE_STRIDE <= d.length; i += DRONE_STRIDE) {
    sc.areas.forEach((a, k) => {
      if (inside({ e: d[i], n: d[i + 1] }, a.polygon)) areas[k].inside++;
    });
  }
  let searching = 0;
  // Search options in no area of the priority the engine scored them with (none expected).
  let unassigned = 0;
  for (const { id, record } of recs) {
    if (record.activity === 'Search') searching++;
    record.alternatives.forEach((alt, index) => {
      const s = alt.Search;
      if (!s) return;
      penalties.add(s.penalty);
      const c = center(s.cell);
      const goal = record.activity === 'Search' && record.chosen === index;
      if (goal) {
        const hit = record.target && record.target.e === c.e && record.target.n === c.n;
        goalCheck[hit ? 'matched' : 'mismatched']++;
      }
      let assigned = false;
      sc.areas.forEach((a, k) => {
        if (a.priority !== s.priority || !inside(c, a.polygon)) return;
        assigned = true;
        const r = areas[k];
        r.options++;
        if (goal) r.goals++;
        if (!r.best || s.score > r.best.score) {
          r.best = { score: s.score, priority: s.priority, stalenessS: s.staleness_s, travelCost: s.travel_cost, penalty: s.penalty, drone: id, cell: s.cell };
        }
        if (r.worstScore === null || s.score < r.worstScore) r.worstScore = s.score;
      });
      if (!assigned) unassigned++;
    });
  }
  console.log(JSON.stringify({ tick, searching, of: drones, unassigned }));
  for (const r of areas) console.log(JSON.stringify({ tick, ...r }));
}

console.log(
  JSON.stringify({
    scenario: sim.scenarioName(),
    seed: Number(seed),
    source: 'WasmSim.droneInfoJson(id).record.alternatives[].Search, all drones; grid from WasmSim.viewConfigJson().search',
    grid: { cell_m: grid.cell_m, cols: grid.cols, rows: grid.rows },
  }),
);
// The first tick at which every drone has decided once (rounds are phased across drones).
while (Number(sim.tick()) < AT_TICKS[0]) {
  sim.step();
  if (records().every(({ record }) => record.alternatives.length > 0)) {
    report(Number(sim.tick()));
    break;
  }
}
for (const t of AT_TICKS) {
  while (Number(sim.tick()) < t) sim.stepN(Math.min(100, t - Number(sim.tick())));
  report(t);
}
console.log(JSON.stringify({ penaltiesSeen: [...penalties].sort((a, b) => b - a), goalCenterCheck: goalCheck }));
