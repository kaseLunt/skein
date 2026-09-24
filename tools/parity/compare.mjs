#!/usr/bin/env node
// Compares two digest streams and reports the first divergent tick.
import { readFileSync } from 'node:fs';

const [aPath, bPath] = process.argv.slice(2);
const a = JSON.parse(readFileSync(aPath, 'utf8'));
const b = JSON.parse(readFileSync(bPath, 'utf8'));
if (a.digests.length !== b.digests.length) {
  console.error(`length differs: ${a.digests.length} vs ${b.digests.length}`);
  process.exit(1);
}
const i = a.digests.findIndex((d, k) => d !== b.digests[k]);
if (i >= 0) {
  console.error(`first divergence at tick ${i + 1}: ${a.digests[i]} vs ${b.digests[i]}`);
  process.exit(1);
}
console.log(`parity ok: ${a.scenario}, ${a.digests.length} ticks, final ${a.digests.at(-1)}`);
