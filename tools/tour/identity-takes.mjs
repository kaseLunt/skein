#!/usr/bin/env node
// The scan behind the smoke suite's "after a seek the selected track's card names the selected track"
// (web/e2e/smoke.spec.ts): the scene that test stands on, found by its premise.
//
// The test selects a track by its station number and seeks about the run, and every reader of the selection (the card,
// F, the selected label, the off-screen chevron, Esc's focus) must follow the number, never the identity the number
// holds now. That is only tested where the two part. The premise, in the engine's events:
//   - a station number N comes to hold an identity X by a rename (`TrackRenamed`) while no track holds X;
//   - another number M held X before, for 30 s or more, and had left it: so at an earlier tick X is M's;
//   - N was confirmed after M left X, under another identity: so there is a tick with neither N nor X in the picture,
//     and one where N is in it under the other identity while no track holds X;
//   - N then holds X for a minute or more: a head to select it at.
// The rule: the scenario's seeds 1 to 20 in order, the first seed that has such a take, the earliest in it.
//
// It first stood on Cut Off seed 1, where the cut lost T006 and T014 took its identity at the heal. Since a claim is
// read by position (v0.3.2) seed 1 drops no track, and the scan also says, for each seed, whether any identity of a
// track lost outright is held again later: none is, in seeds 1 to 20.
//
// Build the Node package first (`bash tools/parity/parity.sh` does). Twenty seeds of Cut Off take 4 min 16 s on the
// desktop. On this code seeds 4 and 20 have such a take, and seed 10 the one track lost outright.
//   node tools/tour/identity-takes.mjs                                  Cut Off, seeds 1 to 20
//   node tools/tour/identity-takes.mjs scenarios/valley-watch.json      another scenario
//   node tools/tour/identity-takes.mjs --seeds 4-4                      a range of seeds
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { identityTakes, lostIdentitiesTaken } from './identity-takes-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const { WasmSim } = require(join(ROOT, 'crates/skein-wasm/pkg-node/skein_wasm.js'));

const HZ = 10;
/** The premise's two lengths, ticks: the other number's hold before, and the taker's hold after. */
const PREMISE = { heldTicks: 30 * HZ, keepsTicks: 60 * HZ };

const args = process.argv.slice(2);
const at = args.indexOf('--seeds');
const [first, last] = (at >= 0 ? args.splice(at, 2)[1] : '1-20').split('-').map(Number);
const path = args[0] ?? 'scenarios/cut-off.json';

const scenarioJson = readFileSync(join(ROOT, path), 'utf8');
const scenario = JSON.parse(scenarioJson);
const headerPath = join(ROOT, dirname(path), scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(ROOT, dirname(path), scenario.roads), 'utf8');

/** A whole run's events at `seed`, and its length in ticks. */
function run(seed) {
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, BigInt(seed));
  const end = Number(sim.durationTicks());
  const events = [];
  while (Number(sim.tick()) < end) {
    sim.stepN(Math.min(100, end - Number(sim.tick())));
    events.push(...JSON.parse(sim.drainEventsJson()));
  }
  return { events, end };
}

const name = (n) => `T${String(n).padStart(3, '0')}`;
const identity = (key) => `D${key.replace('.', '·#')}`;
let found = null;
for (let seed = first; seed <= last; seed++) {
  const { events, end } = run(seed);
  const takes = identityTakes(events, end, PREMISE);
  const drops = events.filter((e) => 'TrackDropped' in e.kind && e.kind.TrackDropped.neighbor === null).length;
  const again = Object.keys(lostIdentitiesTaken(events, end));
  console.log(`seed ${seed}: ${takes.length} take${takes.length === 1 ? ' meets' : 's meet'} the premise; ${drops} track${drops === 1 ? '' : 's'} lost outright, ${again.length} of their identities held again`);
  for (const t of takes) {
    console.log(
      `  ${name(t.number)} takes ${identity(t.identity)} at tick ${t.takes_tick} and holds it to ${t.leaves_tick} (${t.leaves}); confirmed as ${identity(t.confirmed_as)} at ${t.confirmed_tick}; ` +
        `${name(t.before.number)} held ${identity(t.identity)} from ${t.before.from} to ${t.before.until} (${t.before.how})`,
    );
  }
  if (found === null && takes.length > 0) found = { seed, ...takes[0] };
}
if (found === null) console.log(`no seed of ${first} to ${last} of ${path} meets the premise`);
else console.log(`the first: ${JSON.stringify(found)}`);
