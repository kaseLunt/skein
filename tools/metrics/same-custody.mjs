#!/usr/bin/env node
// Compares two `skein check-custody` outputs on what the ideal gate measures: the mean and every seed's
// custody fraction, bit for bit. Other fields (churn, transfers) may differ.
// Usage: node tools/metrics/same-custody.mjs A.json B.json
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const key = (c) => JSON.stringify([c.mean, c.seeds.map((s) => [s.seed, s.custody_fraction])]);
if (key(a) !== key(b)) { console.error(`the ideal gate moved: ${a.mean} → ${b.mean}`); process.exit(1); }
console.log(`ideal gate unchanged: ${b.mean}`);
