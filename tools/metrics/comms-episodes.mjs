#!/usr/bin/env node
// Explain degraded-custodian event edges with the station's received radio picture, CONTACT and
// custody LINK rows immediately before and after each tick. No source truth or drone decision
// record is read. Changes explain the displayed condition, not a physical cause of packet loss.
// Build the Node WASM package first (bash tools/parity/parity.sh does).
//   node tools/metrics/comms-episodes.mjs SCENARIO SEED [--out FILE] [--check]
// --check requires --out and compares the generated report without rewriting it.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const usage = 'usage: node tools/metrics/comms-episodes.mjs SCENARIO SEED [--out FILE] [--check]';
const [scenarioArg, seedArg, ...args] = process.argv.slice(2);
const seed = Number(seedArg);
if (!scenarioArg || seedArg === undefined || !Number.isSafeInteger(seed) || seed < 0) throw new Error(usage);
let outPath;
let check = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--check' && !check) check = true;
  else if (args[i] === '--out' && !outPath && args[i + 1] && !args[i + 1].startsWith('--')) outPath = resolve(ROOT, args[++i]);
  else throw new Error(usage);
}
if (check && !outPath) throw new Error('--check requires --out');

const require = createRequire(import.meta.url);
const { WasmSim } = require(join(ROOT, 'crates/skein-wasm/pkg-node/skein_wasm.js'));
const strides = JSON.parse(WasmSim.frameStrides());
assert.equal(strides.link, 4, 'update the LINK column reader when its contract changes');
// CONTACT: the drone's id, then its contact code, the two columns read here. The stride is 8 since M2c's `climb` column,
// its last, which moved neither.
assert.equal(strides.contact, 8, 'update the CONTACT column reader when its contract changes');
const codes = JSON.parse(readFileSync(join(ROOT, 'web/src/transport/fixtures/frame-codes.json'), 'utf8'));
const scenarioPath = resolve(ROOT, scenarioArg);
const scenarioJson = readFileSync(scenarioPath, 'utf8');
const scenario = JSON.parse(scenarioJson);
const headerPath = join(dirname(scenarioPath), scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(scenarioPath), scenario.roads), 'utf8');
const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, BigInt(seed));

/** Each radio report, its current heard condition and all heard custodians of its matched track. */
function facts() {
  const picture = JSON.parse(sim.radioPicture());
  const contact = sim.contact();
  const heard = new Map();
  for (let i = 0; i < contact.length; i += strides.contact) heard.set(contact[i], contact[i + 1] === codes.contact.heard);
  const links = sim.custodyLinks();
  const byTrack = new Map();
  const byDrone = new Map();
  // LINK: drone, origin, seq, kind. A handover holds but is not a custodian.
  for (let i = 0; i < links.length; i += strides.link) {
    if (links[i + 3] !== codes.link_kind.custody) continue;
    const [drone, origin, seq] = links.subarray(i, i + 3);
    const key = `${origin}:${seq}`;
    if (!byTrack.has(key)) byTrack.set(key, { origin, seq, custodians: [] });
    const track = byTrack.get(key);
    track.custodians.push(drone);
    byDrone.set(drone, [track]);
  }
  return new Map(picture.nodes.filter((node) => node.id !== 0).map((node) => [node.id, {
    jammed: node.jammed,
    deaf: node.deaf,
    heard: heard.get(node.id) ?? false,
    noise_dbm: node.noise_dbm,
    heard_station: node.heard_station,
    held: byDrone.get(node.id) ?? [],
  }]));
}

/** Only alarm-condition fields count; noise and timestamps remain visible in the raw facts. */
function conditionChanges(before, after) {
  if (!before || !after) return ['report_presence'];
  const changed = ['jammed', 'deaf', 'heard'].filter((key) => before[key] !== after[key]);
  if (JSON.stringify(before.held) !== JSON.stringify(after.held)) changed.push('custody');
  return changed;
}

const counts = () => ({ jammed: 0, deaf: 0, heard: 0, custody: 0, multiple: 0, report_presence: 0, confirmation_or_other: 0 });
const summary = { contact_lost: 0, opens: 0, closes: 0, open_changes: counts(), close_changes: counts(), opens_by_drone: {} };
const events = [];
const ticks = Number(sim.durationTicks());
let previous = facts();
try {
  for (let tick = 1; tick <= ticks; tick++) {
    sim.step();
    const current = facts();
    for (const event of JSON.parse(sim.drainEventsJson())) {
      if ('ContactLost' in event.kind) summary.contact_lost++;
      const edge = event.kind.DegradedCustodian;
      if (!edge) continue;
      const before = previous.get(edge.drone) ?? null;
      const after = current.get(edge.drone) ?? null;
      const changed = conditionChanges(before, after);
      const category = changed.length > 1 ? 'multiple' : changed[0] ?? 'confirmation_or_other';
      summary[edge.active ? 'opens' : 'closes']++;
      summary[edge.active ? 'open_changes' : 'close_changes'][category]++;
      if (edge.active) summary.opens_by_drone[edge.drone] = (summary.opens_by_drone[edge.drone] ?? 0) + 1;
      events.push({ tick: event.tick, drone: edge.drone, active: edge.active, changed, before, after });
    }
    previous = current;
  }
} finally {
  sim.free();
}

const normalized = (path) => relative(ROOT, path).split('\\').join('/');
const command = `node tools/metrics/comms-episodes.mjs ${normalized(scenarioPath)} ${seed}${outPath ? ` --out ${normalized(outPath)}` : ''}`;
const meta = {
  generator: command,
  scenario: normalized(scenarioPath),
  seed,
  ticks,
  source: 'WasmSim.radioPicture(), contact(), custodyLinks(), drainEventsJson(); station knowledge only',
  reading: 'before is tick - 1; after is tick. Changes classify event edges, not RF causes. An edge without changed fields can reflect the contact-confirmation delay.',
  summary,
};
// One edge per line keeps the complete before/after evidence compact and diffable.
const text = `${JSON.stringify(meta, null, 2).slice(0, -2)},\n  "events": [\n${events.map((event) => `    ${JSON.stringify(event)}`).join(',\n')}\n  ]\n}\n`;
if (check) {
  assert.equal(readFileSync(outPath, 'utf8'), text, `${outPath} is out of date: run ${command}`);
  console.log(`${outPath}: up to date (${summary.opens} opens, ${summary.closes} closes)`);
} else if (outPath) {
  writeFileSync(outPath, text);
  console.log(`wrote ${outPath} (${summary.opens} opens, ${summary.closes} closes)`);
} else {
  process.stdout.write(text);
}
