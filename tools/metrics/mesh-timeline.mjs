#!/usr/bin/env node
// The station's contact with its fleet over a run, through the WASM API, for Far Valleys' design record
// (docs/perf/m2a-ui/far-valleys-design.md):
// - MESH (`Sim::write_mesh`: heard, fleet, groups out, longest silence, station antenna): one line per tick on which
//   the heard count, the groups out or the antenna changes, and one at each `--at` second.
// - `--links-at S`: at second S, the true radio links up between drones (RADIO_LINK, the Truth lens's rows: a, b, SINR
//   a→b and b→a in dB, flags 1 a→b up, 2 b→a up, 4 weak, 8 cut), by the mission areas their ends are in (`-` for
//   none): each pair of areas' link count and SINR range. A link comes up at the radio's SINR_up and stays up down to
//   SINR_up − hysteresis (M2 §3.4).
// Build the Node package first (bash tools/parity/parity.sh does).
// Usage: node tools/metrics/mesh-timeline.mjs SCENARIO [SEED] [--at S,S,...] [--links-at S]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

/** Floats per row of the drone and RADIO_LINK layers, as the engine reports them (`frameStrides()`). */
const { drone: DRONE_STRIDE, radioLink: RADIO_LINK_STRIDE } = JSON.parse(WasmSim.frameStrides());

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const at = (flag('--at') ?? '').split(',').filter(Boolean).map(Number);
const linksAt = flag('--links-at');
const [path, seedArg] = args;
if (!path) throw new Error('usage: node tools/metrics/mesh-timeline.mjs SCENARIO [SEED] [--at S,S,...] [--links-at S]');
const seed = BigInt(seedArg ?? '1');
const scenarioJson = readFileSync(path, 'utf8');
const sc = JSON.parse(scenarioJson);
const headerPath = join(dirname(path), sc.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(path), sc.roads), 'utf8');
const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
const hz = Number(sim.durationTicks()) / sc.duration_s;
const atTicks = new Set(at.map((s) => Math.round(s * hz)));
const linksTick = linksAt === null ? null : Math.round(Number(linksAt) * hz);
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
console.log(`${sc.name}, seed ${seed}: MESH as heard/fleet, groups out, longest silence (s), station antenna (m)`);
let last = '';
while (sim.tick() < sim.durationTicks()) {
  sim.step();
  const t = Number(sim.tick());
  const [heard, fleet, out, longest, antenna] = sim.mesh();
  const key = `${heard}/${fleet} ${out} ${antenna}`;
  if (key !== last || atTicks.has(t)) {
    console.log(`t=${(t / hz).toFixed(1)} s  heard ${heard}/${fleet}  groups out ${out}  longest silent ${longest.toFixed(1)} s  antenna ${antenna} m`);
    last = key;
  }
  if (t === linksTick) {
    const d = sim.drones();
    const areaOf = [null];
    for (let i = 0; i + DRONE_STRIDE <= d.length; i += DRONE_STRIDE) {
      areaOf.push((sc.areas ?? []).find((a) => inside({ e: d[i], n: d[i + 1] }, a.polygon))?.name ?? '-');
    }
    const l = sim.radioLinks();
    const by = new Map();
    for (let i = 0; i + RADIO_LINK_STRIDE <= l.length; i += RADIO_LINK_STRIDE) {
      const [a, b, ab, ba, flags] = l.subarray(i, i + RADIO_LINK_STRIDE);
      if (a === 0 || !(flags & 3)) continue;
      const key = [areaOf[a], areaOf[b]].sort().join(' – ');
      const e = by.get(key) ?? { n: 0, lo: Infinity, hi: -Infinity, flags: new Set() };
      e.n += 1;
      e.lo = Math.min(e.lo, ab, ba);
      e.hi = Math.max(e.hi, ab, ba);
      e.flags.add(flags);
      by.set(key, e);
    }
    console.log(`t=${(t / hz).toFixed(1)} s  drone links up, by the areas their ends are in:`);
    for (const [key, e] of [...by].sort()) {
      console.log(`  ${key}: ${e.n} links, SINR ${e.lo.toFixed(1)} to ${e.hi.toFixed(1)} dB, flags ${[...e.flags].sort((x, y) => x - y).join(' ')}`);
    }
  }
}
