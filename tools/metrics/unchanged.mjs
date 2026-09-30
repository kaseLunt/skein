#!/usr/bin/env node
// Checks regenerated metrics summaries against the committed ones. Every value in an OLD summary must
// be equal in the NEW one, unless its dotted path starts with a --may-change prefix; new keys are
// allowed. Only the files in OLD_DIR are compared, and each must exist in NEW_DIR. It fails when
// either directory holds no summaries, so an empty comparison cannot pass. It proves a change moved
// only the figures it names.
// Usage: node tools/metrics/unchanged.mjs OLD_DIR NEW_DIR [--may-change a,b.c,…]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [oldDir, newDir, flag, list = ''] = process.argv.slice(2);
if (!oldDir || !newDir || (flag !== undefined && flag !== '--may-change')) throw new Error('usage: unchanged.mjs OLD_DIR NEW_DIR [--may-change a,b.c,…]');
const prefixes = list.split(',').filter(Boolean);
const mayChange = (p) => prefixes.some((q) => p === q || p.startsWith(`${q}.`) || p.startsWith(`${q}[`));
const diffs = [];
function walk(a, b, path, file) {
  if (mayChange(path)) return;
  if (a !== null && typeof a === 'object') {
    if (b === null || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return diffs.push(`${file}: ${path}: shape changed`);
    if (Array.isArray(a) && a.length !== b.length) return diffs.push(`${file}: ${path}: length ${a.length} → ${b.length}`);
    for (const k of Object.keys(a)) walk(a[k], b[k], Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k, file);
  } else if (a !== b) diffs.push(`${file}: ${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
}
const summaries = (dir) => readdirSync(dir).filter((f) => f.endsWith('.json'));
const files = summaries(oldDir);
const fresh = summaries(newDir);
if (!files.length || !fresh.length) {
  console.error(`nothing to compare: ${files.length} summaries in ${oldDir}, ${fresh.length} in ${newDir}`);
  process.exit(1);
}
for (const f of files) {
  if (!fresh.includes(f)) diffs.push(`${f}: missing from ${newDir}`);
  else walk(JSON.parse(readFileSync(join(oldDir, f), 'utf8')), JSON.parse(readFileSync(join(newDir, f), 'utf8')), '', f);
}
if (diffs.length) {
  console.error(`${diffs.length} figure(s) changed that the change does not name:\n${diffs.slice(0, 40).join('\n')}`);
  process.exit(1);
}
console.log(`unchanged: ${files.length} summaries, every figure but ${prefixes.join(', ') || 'none'}`);
