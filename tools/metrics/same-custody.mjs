#!/usr/bin/env node
// Compares two `skein check-custody` outputs on what the ideal gate measures: the scenario, the mean
// and every seed's custody fraction, bit for bit. Other fields (churn, transfers) may differ. It
// fails unless both name the same scenario and the same arm, and carry a finite mean and a finite
// custody fraction for each of at least one seed, so a NaN (null in JSON) cannot compare equal to
// itself. The arm is `check-custody`'s `arm` field, absent for the scenario as written: arms share
// their scenario's name, and two arms can hold identical fractions (Cut Off and its mast-off arm do in
// seed 1).
// Usage: node tools/metrics/same-custody.mjs A.json B.json
import { readFileSync } from 'node:fs';
const files = process.argv.slice(2);
if (files.length !== 2) throw new Error('usage: same-custody.mjs A.json B.json');
const [a, b] = files.map((f) => JSON.parse(readFileSync(f, 'utf8')));
const fail = (why) => { console.error(why); process.exit(1); };
if (a.scenario !== b.scenario) fail(`different scenarios: ${JSON.stringify(a.scenario)} and ${JSON.stringify(b.scenario)}`);
const arm = (c) => (c.arm === undefined ? 'the scenario as written' : `the arm ${JSON.stringify(c.arm)}`);
if (a.arm !== b.arm) fail(`different arms: ${arm(a)} and ${arm(b)}`);
for (const [f, c] of [[files[0], a], [files[1], b]]) {
  const seeds = Array.isArray(c.seeds) ? c.seeds : [];
  if (!Number.isFinite(c.mean) || !seeds.length || !seeds.every((s) => Number.isFinite(s.custody_fraction))) {
    fail(`${f}: no finite mean and custody fraction for every seed (mean ${JSON.stringify(c.mean)}, ${seeds.length} seeds)`);
  }
}
const key = (c) => JSON.stringify([c.mean, c.seeds.map((s) => [s.seed, s.custody_fraction])]);
if (key(a) !== key(b)) fail(`the ideal gate moved: ${a.mean} → ${b.mean}`);
console.log(`ideal gate unchanged: ${b.mean}`);
