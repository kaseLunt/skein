// The pure parts of tools/metrics/scarce-fleet.mjs (design note docs/specs/2026-11-23-scarce-fleet.md): a cell's
// scenario from the committed Cut Off and the check that nothing else moved; the pilot's settle rule, the timeline it
// sets and its chart; the count of behaviour from a run export's duties; a cell's figures in each arm by each measure,
// with the claim marks; the readings; and the check of each committed file against itself. The arms, the contrasts, the
// measures and a paired difference are v0.3's, imported and not copied. Tested by tools/metrics/scarce-fleet.test.mjs.
import {
  ARMS, ARM_NAMES, CONTRASTS, DETECTABLE_SE, GRID, MEASURES, MUTED, SEEDS, STYLE, axis, clock, differences, frame, legend,
  mean, measure, n1, notes, readings, stepFigures,
} from './why-decentralized-lib.mjs';

export const fail = (why) => {
  throw new Error(`scarce-fleet: ${why}`);
};

/// The committed scenario every cell is built from, and where the study's files are kept.
export const SCENARIO = 'scenarios/cut-off.json';
export const DIR = 'docs/perf/scarce-fleet';
/// The commit the committed pilot and count of behaviour were read on: "the commit that holds this file", as each says
/// of itself, and the last to write them. Named here since the auction changed after it (v0.3.2, a teammate's claim read
/// by position): from then on the two files are readings of this commit's behaviour and not of the code's, and a run
/// cannot make them again. Whoever makes a new pilot, which the design note's next addendum defines, reads it on
/// committed code and names that commit here.
export const READ_ON = '11197a7f604900acf48f935d23a6345466ebda73';
/// What a reading is a reading of, as tools/metrics/identity.mjs has it: a change under any of these is another
/// behaviour's.
export const CODE = ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'];
/// Why a run cannot make `file` again, or hold it with `--check`, when the code is no longer that of the commit it was
/// read on: the refusal `--pilot` and `--behaviour` end on, with `--check` and without, before any run.
export const notThisCodes = (file, readOn = READ_ON) =>
  `the code is no longer that of ${readOn}, which ${file} was read on: the file is a reading of that commit and cannot ` +
  'be made again from this code. node tools/metrics/scarce-fleet.mjs --derived and node --test ' +
  'tools/metrics/scarce-fleet.test.mjs are the checks that still hold; a new pilot is for the next addendum of ' +
  'docs/specs/2026-11-23-scarce-fleet.md to define';
/// The family (the note's table): each fleet, to the same twelve vehicles, with the station lost to every drone for
/// each of these seconds. Twelve cells; a fleet's cell with no cut is its undisturbed one.
export const FLEETS = [50, 24, 16, 12];
export const CUTS_S = [0, 240, 600];
export const VEHICLES = 12;
/// The station's node id: a cut that names it alone takes down its link to every drone, and no link between drones.
export const STATION = 0;

/// The questions, each with its contrast, the measure its claim rests on and the cells it rests on there.
export const QUESTIONS = [
  {
    question: 'Does the decentralized team hold more than the central arm?',
    contrast: 'decentralized_minus_central',
    measure: 'over_the_run',
    fleets: FLEETS,
    cuts_s: CUTS_S,
    rests_on: 'custody in the operator\'s picture, against the truth, over the run, at every cell',
  },
  {
    question: 'What does a drone\'s own initiative buy when no order reaches it?',
    contrast: 'each_for_itself_minus_controller_alone',
    measure: 'watched_inside_the_window',
    fleets: [24, 16, 12],
    cuts_s: [240, 600],
    rests_on: 'what the team itself watches inside the window, at fleets of 24, 16 and 12 with cuts of 240 and 600 s',
  },
  {
    question: 'What does coordinating among themselves buy beyond that?',
    contrast: 'central_minus_each_for_itself',
    measure: 'watched_inside_the_window',
    fleets: [24, 16, 12],
    cuts_s: [240, 600],
    rests_on: 'what the team itself watches inside the window, at fleets of 24, 16 and 12 with cuts of 240 and 600 s',
  },
];

/// The pilot (the note's paragraph): the decentralized arm alone, no cut, on seeds that are not the study's.
/// - A fleet's settle time is the start of the first `bin_s` from which what the team watches stays within `within` of
///   its mean over the last `last_s`.
/// - The cut opens at the next multiple of `multiple_s` after the slowest fleet's settle time, and no later than
///   `latest_opening_s`. A run lasts `beyond_the_opening_s` more: the longest cut and 600 s after it.
export const PILOT = {
  seeds: [101, 110],
  run_s: 3600,
  bin_s: 10,
  within: 0.02,
  last_s: 600,
  multiple_s: 300,
  latest_opening_s: 2400,
  beyond_the_opening_s: 1200,
};

const clone = (x) => JSON.parse(JSON.stringify(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/// A cell in a sentence.
export const cellName = (cell) => `${cell.fleet} drones, ${cell.cut_s === undefined ? 'the pilot' : cell.cut_s === 0 ? 'no cut' : `a cut of ${cell.cut_s} s`}`;

/// The scenario of a cell: the committed Cut Off with exactly three things changed, the fleet's count, the run's length
/// and the cut. `cell` is `{ fleet, run_s, window }`, `window` the cut's [from, to] in seconds or `null` for none.
/// - A cut is one, of the station alone (`STATION`), so every drone loses it and the team's own links are untouched.
/// - No cut: a cut cannot be empty, so the list of cuts is.
/// `rebase` is prefixed to the terrain and roads paths, which are relative to the scenario's file.
export function cellScenario(scenario, cell, rebase = '') {
  const cuts = scenario.link_cuts;
  if (scenario.fleet?.count !== FLEETS[0] || scenario.vehicles?.count !== VEHICLES || scenario.channel !== 'radio' || !Array.isArray(cuts) || cuts.length !== 1) {
    fail(`${SCENARIO} is not the note's: ${FLEETS[0]} drones to ${VEHICLES} vehicles on the radio, with one cut`);
  }
  const { fleet, run_s: runS, window } = cell;
  if (!FLEETS.includes(fleet)) fail(`no fleet of ${fleet} drones`);
  if (!(Number.isInteger(runS) && runS > 0)) fail(`a run of ${runS} s`);
  if (window !== null && !(window.length === 2 && window.every(Number.isInteger) && window[0] > 0 && window[0] < window[1] && window[1] <= runS)) {
    fail(`a cut over ${window} s of a run of ${runS} s`);
  }
  const s = clone(scenario);
  s.fleet.count = fleet;
  s.duration_s = runS;
  s.link_cuts = window ? [{ nodes: [STATION], from_s: window[0], to_s: window[1] }] : [];
  s.terrain = rebase + s.terrain;
  s.roads = rebase + s.roads;
  return s;
}

/// The fields in which a cell's scenario may differ from the committed one. No other may.
export const CELL_FIELDS = ['duration_s', 'fleet.count', 'link_cuts'];

/// The fields at which `made` differs from `scenario`: a difference inside one of `CELL_FIELDS` is named by that field,
/// and any other by its own path (`differences`).
export function fieldsMoved(scenario, made) {
  const inside = (path) => CELL_FIELDS.find((f) => path === f || path.startsWith(`${f}.`) || path.startsWith(`${f}[`));
  return [...new Set(differences(scenario, made).map((path) => inside(path) ?? path))].sort();
}

/// The fields a cell's scenario must differ in: the cut always (the committed one cuts fifteen drones from the team),
/// and the run's length and the fleet's count wherever the cell's are not the committed ones.
export function cellMoves(scenario, cell) {
  return [...(cell.run_s === scenario.duration_s ? [] : ['duration_s']), ...(cell.fleet === scenario.fleet.count ? [] : ['fleet.count']), 'link_cuts'];
}

/// `made`, once it is shown to be the cell's scenario: against the committed one it moves exactly the fields the cell
/// must (`cellMoves`), each to the cell's own value, and nothing else. `rebase` is what `made`'s two paths were prefixed
/// with; taken off again, they must be the committed paths.
export function checkedCell(scenario, made, cell, rebase = '') {
  const back = (path) => (typeof path === 'string' && path.startsWith(rebase) ? path.slice(rebase.length) : path);
  const moved = fieldsMoved(scenario, { ...made, terrain: back(made.terrain), roads: back(made.roads) });
  const must = cellMoves(scenario, cell);
  if (!same(moved, must)) fail(`${cellName(cell)}: its scenario moves ${moved.join(', ') || 'nothing'}, where the cell moves ${must.join(', ')}`);
  const cut = cell.window ? [{ nodes: [STATION], from_s: cell.window[0], to_s: cell.window[1] }] : [];
  if (made.fleet.count !== cell.fleet || made.duration_s !== cell.run_s || !same(made.link_cuts, cut)) fail(`${cellName(cell)}: its scenario does not hold the cell's fleet, length and cut`);
  return made;
}

/// The settle time of a watch series, a value per `bin_s`: the start of the first bin from which the series stays
/// within `within` of its mean over the last `last_s`, which is `level`. `null` where it never does, which is where
/// the last bin itself is not within. "Within" leaves out the edge: a bin exactly `within` away has not settled. (The
/// note does not say; of the two readings this opens the cut later.)
export function settle(series, { bin_s: binS, within, last_s: lastS } = PILOT) {
  const tail = lastS / binS;
  if (!Number.isInteger(tail) || tail < 1 || series.length < tail) fail(`a series of ${series.length} bins has no last ${lastS} s`);
  const level = mean(series.slice(series.length - tail));
  // One past the last bin that is not within: every bin from there to the end is.
  let from = 0;
  series.forEach((w, b) => {
    if (!(Math.abs(w - level) < within)) from = b + 1;
  });
  return { level, settle_s: from < series.length ? from * binS : null };
}

/// The timeline from the fleets' settle times (`null` for a fleet that never settles).
/// - The slowest settle time is the latest; a fleet that never settles is slower than any time, and it is then `null`.
/// - The cut opens at the next multiple of `multiple_s` after it, and no later than `latest_opening_s`. "After" leaves
///   out the time itself: a settle time on a multiple opens the cut at the next one. (The note does not say; of the two
///   readings this opens the cut later.)
/// - A run lasts `beyond_the_opening_s` beyond the opening.
export function timeline(settles, { multiple_s: multipleS, latest_opening_s: latestS, beyond_the_opening_s: beyondS } = PILOT) {
  if (settles.length === 0) fail('a timeline of no fleet');
  const slowest = settles.includes(null) ? null : Math.max(...settles);
  const next = slowest === null ? Infinity : (Math.floor(slowest / multipleS) + 1) * multipleS;
  const opening = Math.min(next, latestS);
  return { slowest_settle_s: slowest, opening_s: opening, opening_is_the_latest_allowed: next >= latestS, run_s: opening + beyondS };
}

/// What the pilot reads of one run (`skein run --team-watch true`), and nothing else of it: its seed, the digest that
/// names it, and what the team watched per 10 s. The pilot is the decentralized arm's.
export function pilotRun(r) {
  if (r.arm !== undefined) fail(`the pilot is the decentralized arm, and this run is "${r.arm}"`);
  if (!r.team_watch) fail('a run without --team-watch true');
  return { seed: r.seed, final_digest: r.final_digest, watched_by_10s: r.team_watch.watched_by_10s };
}

/// The pilot's file from its runs: `runsOf(fleet)` is that fleet's runs (`pilotRun`) in seed order.
/// - A fleet: the mean over seeds of what the team watches per 10 s, its level (the mean over the last 600 s), its
///   settle time, whether it settled by the latest opening allowed, how far from its level it goes from the opening
///   that was set to the end of the pilot, and each seed's series and digest.
/// - `timeline`: the slowest settle time, the opening and the run's length, which the study reads from this file.
export function pilotFigures(runsOf) {
  const [first, last] = PILOT.seeds;
  const bins = PILOT.run_s / PILOT.bin_s;
  const fleets = FLEETS.map((fleet) => {
    const runs = runsOf(fleet);
    if (runs.length !== last - first + 1 || runs.some((r, i) => r.seed !== first + i)) fail(`${fleet} drones: the pilot's runs are not seeds ${first} to ${last}`);
    if (runs.some((r) => r.watched_by_10s.length !== bins)) fail(`${fleet} drones: a pilot run is not ${PILOT.run_s} s`);
    const series = Array.from({ length: bins }, (_, b) => mean(runs.map((r) => r.watched_by_10s[b])));
    return { fleet, ...settle(series), series, runs };
  });
  const t = timeline(fleets.map((f) => f.settle_s));
  const out = {
    about:
      'The pilot of the scarce-fleet study (docs/specs/2026-11-23-scarce-fleet.md), from tools/metrics/scarce-fleet.mjs ' +
      '--pilot at the commit that holds this file. It sets the study\'s timeline and looks at no contrast: the ' +
      `decentralized arm alone, the committed Cut Off with no cut and a run of ${PILOT.run_s} s, at each fleet, on seeds ` +
      `${first} to ${last}, which are not the study's. watched_by_10s is what the team watches, the custody rule read from ` +
      'each drone\'s own confirmed tracks, a vehicle counted while any drone\'s holds it, per 10 s, bin b covering ' +
      '(10b, 10b + 10] s: for a fleet the mean over the seeds, and under by_seed each seed\'s own, beside the final ' +
      'digest that names its run. level is the fleet\'s mean over the last ' +
      `${PILOT.last_s} s. settle_s is the start of the first ${PILOT.bin_s} s from which the fleet's series stays within ` +
      `${PILOT.within} of its level, null if it never does; a bin exactly ${PILOT.within} away is not within. ` +
      `settled_by_the_latest_opening says whether that is by ${PILOT.latest_opening_s} s. The cut opens at the next multiple ` +
      `of ${PILOT.multiple_s} s after the slowest fleet's settle time (a settle time on a multiple opens it at the next ` +
      `one) and no later than ${PILOT.latest_opening_s} s; a run of the study lasts ${PILOT.beyond_the_opening_s} s beyond ` +
      'the opening. A fleet that has not settled by then is run all the same and is said to be unsettled. ' +
      'furthest_from_level_after_the_opening is how far the fleet\'s series goes from its level between the opening that ' +
      'was set and the end of the pilot. Nothing here is timed, so the file is the same on every machine.',
    arm: 'decentralized',
    scenario: SCENARIO,
    rule: PILOT,
    timeline: t,
    fleets: fleets.map((f) => ({
      fleet: f.fleet,
      settle_s: f.settle_s,
      settled_by_the_latest_opening: f.settle_s !== null && f.settle_s <= PILOT.latest_opening_s,
      level: f.level,
      furthest_from_level_after_the_opening: Math.max(...f.series.slice(t.opening_s / PILOT.bin_s).map((w) => Math.abs(w - f.level))),
      watched_by_10s: f.series,
      by_seed: { final_digest: f.runs.map((r) => r.final_digest), watched_by_10s: f.runs.map((r) => r.watched_by_10s) },
    })),
  };
  return { ...out, reading: pilotReading(out) };
}

const f3 = (x) => x.toFixed(3);
const f4 = (x) => x.toFixed(4);
const signed = (x) => (x < 0 ? `−${f4(-x)}` : `+${f4(x)}`);

/// The pilot in a paragraph, from its figures alone.
export function pilotReading(p) {
  const t = p.timeline;
  const each = p.fleets.map((f) => {
    const how = f.settle_s === null
      ? 'the team\'s watch never settles'
      : `the team's watch settles at ${f.settle_s} s${f.settled_by_the_latest_opening ? '' : `, later than ${p.rule.latest_opening_s} s, so the fleet is run unsettled`}`;
    return `${f.fleet} drones: ${how} (level ${f3(f.level)}; from ${t.opening_s} s to the pilot's end it goes up to ${f3(f.furthest_from_level_after_the_opening)} from that level)`;
  });
  const slowest = t.slowest_settle_s === null ? 'A fleet never settles' : `The slowest settle time is ${t.slowest_settle_s} s`;
  return (
    `The pilot, decentralized, no cut, seeds ${p.rule.seeds[0]}–${p.rule.seeds[1]}, ${p.rule.run_s} s. ${each.join('. ')}. ` +
    `${slowest}, so the cut opens at ${t.opening_s} s${t.opening_is_the_latest_allowed ? ', the latest the note allows,' : ''} and a run of the study lasts ${t.run_s} s.`
  );
}

/// The pilot's file checked against itself, with no run made: every figure in it is made again from each seed's
/// series, and the paths at which the file differs are returned, an empty list where it does not.
export function pilotMismatches(p) {
  const made = pilotFigures((fleet) => {
    const f = p.fleets.find((x) => x.fleet === fleet) ?? fail(`the pilot has no fleet of ${fleet} drones`);
    return f.by_seed.watched_by_10s.map((series, i) => ({ seed: PILOT.seeds[0] + i, final_digest: f.by_seed.final_digest[i], watched_by_10s: series }));
  });
  return differences(made, p);
}

/// The study's timeline, read from the pilot's file and from nowhere else.
export function studyTimeline(pilot) {
  const wrong = pilotMismatches(pilot);
  if (wrong.length > 0) fail(`the pilot's file is not what its runs give, at ${wrong.join(', ')}`);
  return { opening_s: pilot.timeline.opening_s, run_s: pilot.timeline.run_s };
}

/// The pilot's cells, one a fleet: no cut, the pilot's length.
export const pilotCells = () => FLEETS.map((fleet) => ({ fleet, run_s: PILOT.run_s, window: null }));

/// The study's twelve cells on a timeline, a fleet at a time, its undisturbed cell first.
export function cells({ opening_s: openingS, run_s: runS }) {
  return FLEETS.flatMap((fleet) => CUTS_S.map((cutS) => ({ fleet, cut_s: cutS, run_s: runS, window: cutS === 0 ? null : [openingS, openingS + cutS] })));
}

/// How each fleet is drawn in the pilot's chart, in the order of `FLEETS`: the arms' strokes, since the pilot has one arm.
const FLEET_STYLE = ARM_NAMES.map((arm) => STYLE[arm]);

/// The pilot's chart: each fleet's watch through the pilot, a line a fleet, with a point at its settle time, a line
/// where the cut opens and another where a run of the study ends.
export function pilotChart(p) {
  const [W, X0, X1, Y0, Y1] = [720, 64, 700, 92, 312];
  const t = p.timeline;
  const a = axis(p.fleets.flatMap((f) => f.watched_by_10s), { min: 0, max: 1 });
  const said = [
    `A point is a fleet's settle time: the start of the first ${p.rule.bin_s} s from which its watch stays within ${p.rule.within} of its`,
    `mean over the last ${p.rule.last_s} s. A full point is one by ${clock(p.rule.latest_opening_s)}, a ring a later one, and a fleet with no point never settles.`,
    `The cut opens at the next multiple of ${clock(p.rule.multiple_s)} after the slowest settle time, and no later than ${clock(p.rule.latest_opening_s)}.`,
    `${a.lo > 0 ? 'The axis does not start at 0. ' : ''}The level of this watch is never set against the level of the operator's picture.`,
  ];
  const H = Y1 + 54 + 15 * said.length;
  const x = (s) => X0 + ((X1 - X0) * s) / p.rule.run_s;
  const y = (v) => Y1 - ((Y1 - Y0) * (v - a.lo)) / (a.hi - a.lo);
  let out = frame(
    W,
    H,
    'What the team watches through the pilot · four fleets, no cut',
    `Share of the ${VEHICLES} vehicles some drone's own track holds, per ${p.rule.bin_s} s; decentralized, the mean of seeds ${p.rule.seeds[0]} to ${p.rule.seeds[1]}`,
  );
  out += legend(p.fleets.map((f, i) => [64 + 120 * i, FLEET_STYLE[i], `${f.fleet} drones`]));
  for (const c of a.lines) {
    out += `<line x1="${X0}" x2="${X1}" y1="${n1(y(c))}" y2="${n1(y(c))}" stroke="${GRID}" stroke-width="1"/>\n`;
    out += `<text x="${X0 - 6}" y="${n1(y(c) + 4)}" text-anchor="end" font-size="11" fill="${MUTED}">${c.toFixed(a.decimals)}</text>\n`;
  }
  for (let s = 0; s <= p.rule.run_s; s += 600) out += `<text x="${n1(x(s))}" y="${Y1 + 18}" text-anchor="middle" fill="${MUTED}">${clock(s)}</text>\n`;
  for (const [s, label] of [[t.opening_s, `the cut opens ${clock(t.opening_s)}`], [t.run_s, `a run ends ${clock(t.run_s)}`]]) {
    out += `<line x1="${n1(x(s))}" x2="${n1(x(s))}" y1="${Y0}" y2="${Y1}" stroke="${MUTED}" stroke-width="1" stroke-dasharray="3 3"/>\n`;
    out += `<text x="${n1(x(s) - 4)}" y="${Y0 - 6}" text-anchor="end" fill="${MUTED}">${label}</text>\n`;
  }
  // The fleets, the first last so that its solid line shows where they meet; a bin is plotted at its centre.
  for (const [i, f] of [...p.fleets.entries()].reverse()) {
    const points = f.watched_by_10s.map((w, b) => `${n1(x((b + 0.5) * p.rule.bin_s))},${n1(y(w))}`);
    out += `<polyline fill="none" stroke="${FLEET_STYLE[i].color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"${FLEET_STYLE[i].dash} points="${points.join(' ')}"/>\n`;
  }
  for (const [i, f] of p.fleets.entries()) {
    if (f.settle_s === null) continue;
    const at = f.watched_by_10s[f.settle_s / p.rule.bin_s];
    out += `<circle cx="${n1(x(f.settle_s))}" cy="${n1(y(at))}" r="4" fill="${f.settled_by_the_latest_opening ? FLEET_STYLE[i].color : '#ffffff'}" stroke="${FLEET_STYLE[i].color}" stroke-width="1.5"/>\n`;
  }
  out += `<text transform="translate(18 ${n1((Y0 + Y1) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">share watched</text>\n`;
  out += `<text x="${n1((X0 + X1) / 2)}" y="${Y1 + 38}" text-anchor="middle" fill="${MUTED}">time since the run began, m:ss</text>\n`;
  out += notes(H, said);
  return `${out}</svg>\n`;
}

/// What a drone is counted as doing, from its own duty in a run export's tick record and from nothing else.
/// - `on_a_slot`, `handing_over`, `searching`: the drones holding a custody slot, handing one over, and with no slot.
///   Every drone is one of the three.
/// - `most_on_one_slot`, `most_on_one_track`: the most drones holding one slot, and the most holding the slots of one
///   track, each named as the drone itself names it. A track in the priority-2 area has two slots.
/// - `on_a_slot_with_no_track`: holders whose own tracker has no track of the slot's name.
/// - `on_a_slot_out_of_reach`: holders farther over the ground from their own estimate of the slot's track than their
///   sensor reaches.
export const COUNTS = ['on_a_slot', 'handing_over', 'searching', 'most_on_one_slot', 'most_on_one_track', 'on_a_slot_with_no_track', 'on_a_slot_out_of_reach'];

/// One tick record's counts (`COUNTS`) from its `drones`. `reachM` is the sensor's range.
export function dutyCount(drones, reachM) {
  const c = Object.fromEntries(COUNTS.map((k) => [k, 0]));
  const [slots, tracks] = [new Map(), new Map()];
  const one = (held, key) => held.set(key, (held.get(key) ?? 0) + 1).get(key);
  for (const d of drones) {
    const duty = d.duty;
    if (duty === undefined) fail(`drone ${d.id}: a record with no duty`);
    if (duty === null) {
      c.searching += 1;
    } else if (duty.kind === 'handover') {
      c.handing_over += 1;
    } else if (duty.kind === 'custody') {
      c.on_a_slot += 1;
      const track = duty.track.join(':');
      c.most_on_one_slot = Math.max(c.most_on_one_slot, one(slots, `${track}/${duty.slot}`));
      c.most_on_one_track = Math.max(c.most_on_one_track, one(tracks, track));
      const [de, dn] = [duty.e - d.e, duty.n - d.n];
      if (duty.e === null || duty.n === null) c.on_a_slot_with_no_track += 1;
      else if (de * de + dn * dn > reachM * reachM) c.on_a_slot_out_of_reach += 1;
    } else {
      fail(`drone ${d.id}: a duty of kind ${duty.kind}`);
    }
  }
  return c;
}

/// The count of behaviour samples a run every `EVERY_S`, from an export of every `EVERY_TICKS`th tick.
export const EVERY_S = 10;
export const EVERY_TICKS = 100;

/// One run's counts from its export (`skein export-run --every 100`), given as its parsed lines: the header, the tick
/// records and the end record. Only each record's tick and its drones' ids, positions and duties are read. The export
/// must be the run asked for: `{ arm, seed, fleet, run_s }`.
export function exportCounts(lines, { arm, seed, fleet, run_s: runS }) {
  const [header, ...rest] = lines;
  const end = rest.pop();
  const samples = runS / EVERY_S;
  if (header?.type !== 'header' || end?.type !== 'end') fail('an export without its header or its end record');
  if ((header.arm ?? undefined) !== ARMS[arm].run || header.seed !== seed) fail(`the export is of "${header.arm}", seed ${header.seed}, not of ${arm}, seed ${seed}`);
  if (header.drones.length !== fleet || header.ticks !== samples * EVERY_TICKS || header.every !== EVERY_TICKS || rest.length !== samples || end.records !== samples) {
    fail(`the export of ${arm}, seed ${seed} is not ${fleet} drones for ${runS} s, a record every ${EVERY_S} s`);
  }
  const reachM = header.params.sensor.max_range_m;
  const counts = Object.fromEntries(COUNTS.map((k) => [k, []]));
  rest.forEach((record, i) => {
    if (record.type !== 'tick' || record.tick !== (i + 1) * EVERY_TICKS || record.drones.length !== fleet) fail(`the export of ${arm}, seed ${seed}: record ${i + 1} is not tick ${(i + 1) * EVERY_TICKS} of ${fleet} drones`);
    const c = dutyCount(record.drones, reachM);
    for (const k of COUNTS) counts[k].push(c[k]);
  });
  return { seed, final_digest: end.final_digest, sensor_range_m: reachM, counts };
}

/// The sampled check's two cells on a timeline: the smallest fleet's undisturbed cell, and its longest cut, which is
/// set against it.
export function sampleCells(t) {
  const [fleet, cutS] = [Math.min(...FLEETS), Math.max(...CUTS_S)];
  return cells(t).filter((c) => c.fleet === fleet && (c.cut_s === 0 || c.cut_s === cutS));
}

/// The cell the count of behaviour is made at: the smallest fleet with the longest cut, on the study's timeline.
export const behaviourCell = (t) => sampleCells(t)[1];

/// The spans of a run the counts are summed up over, each (from, to] in seconds: a sample at second s is in a span
/// where from < s ≤ to. The 300 s before the cut opens; the cut; its last 300 s; and from its end to the run's.
export function behaviourSpans(cell) {
  const [from, to] = cell.window;
  return { the_300_s_before_the_cut: [from - 300, from], the_cut: [from, to], the_last_300_s_of_the_cut: [to - 300, to], after_the_cut: [to, cell.run_s] };
}

/// The count of behaviour's file from its runs: `runsOf(arm)` is that arm's runs (`exportCounts`) in seed order, at
/// `behaviourCell` of the pilot's timeline `t`.
/// - `by_seed`: each count at each sample, a list a seed.
/// - `by_10s`: over the seeds at each sample, each count's mean, with the most on one slot and on one track in any seed
///   and the fewest searching in any seed.
/// - `spans`: over each span's samples and the seeds, each count's mean, least and most.
/// It holds what drones are doing, and no figure of custody or of what is watched.
export function behaviourFigures(t, runsOf) {
  const cell = behaviourCell(t);
  const [first, last] = PILOT.seeds;
  const spans = behaviourSpans(cell);
  const samples = cell.run_s / EVERY_S;
  let reachM = null;
  const arms = Object.fromEntries(ARM_NAMES.map((arm) => {
    const runs = runsOf(arm);
    if (runs.length !== last - first + 1 || runs.some((r, i) => r.seed !== first + i)) fail(`${arm}: the runs are not seeds ${first} to ${last}`);
    if (runs.some((r) => COUNTS.some((k) => r.counts[k].length !== samples))) fail(`${arm}: a run is not ${cell.run_s} s`);
    reachM ??= runs[0].sensor_range_m;
    if (runs.some((r) => r.sensor_range_m !== reachM)) fail(`${arm}: a run with another sensor`);
    const at = (k, b) => runs.map((r) => r.counts[k][b]);
    const over = (k, [from, to]) => runs.flatMap((r) => r.counts[k].slice(from / EVERY_S, to / EVERY_S));
    const each = (value) => Object.fromEntries(COUNTS.map((k) => [k, value(k)]));
    const series = (value) => Array.from({ length: samples }, (_, b) => value(b));
    return [arm, {
      label: ARMS[arm].label,
      skein_export_run: ARMS[arm].flags.join(' ') || '(the scenario as written)',
      final_digest: runs.map((r) => r.final_digest),
      spans: Object.fromEntries(Object.entries(spans).map(([name, span]) => [name, {
        seconds: span,
        mean: each((k) => mean(over(k, span))),
        least: each((k) => Math.min(...over(k, span))),
        most: each((k) => Math.max(...over(k, span))),
      }])),
      by_10s: {
        mean: each((k) => series((b) => mean(at(k, b)))),
        most_on_one_slot_in_any_seed: series((b) => Math.max(...at('most_on_one_slot', b))),
        most_on_one_track_in_any_seed: series((b) => Math.max(...at('most_on_one_track', b))),
        fewest_searching_in_any_seed: series((b) => Math.min(...at('searching', b))),
      },
      by_seed: each((k) => runs.map((r) => r.counts[k])),
    }];
  }));
  const out = {
    about:
      'The count of behaviour of the scarce-fleet study (docs/specs/2026-11-23-scarce-fleet.md), from ' +
      'tools/metrics/scarce-fleet.mjs --behaviour at the commit that holds this file: what each arm\'s drones are doing ' +
      `through a run, counted before any run of the study. The smallest fleet with the longest cut, on the pilot's seeds, ` +
      `${first} to ${last}, which are not the study's, on the timeline the pilot set. Every ${EVERY_S} s (sample b is second ` +
      `${EVERY_S}(b + 1) of the run) each drone is counted by its own duty as skein export-run writes it: on_a_slot, holding a ` +
      'custody slot; handing_over, holding one until its successor reports; searching, with no slot. The three add up to ' +
      'the fleet. most_on_one_slot is the most drones holding one slot, and most_on_one_track the most holding the slots ' +
      'of one track, each named as the drone names it; a track in the priority-2 area has two slots, and two drones may ' +
      'hold one vehicle under two names. on_a_slot_with_no_track counts holders whose own tracker has no track of the ' +
      'slot\'s name, and on_a_slot_out_of_reach holders farther over the ground from their own estimate of that track than ' +
      'sensor_range_m. by_seed is each count at each sample, a list a seed; by_10s is over the seeds at each sample; ' +
      'spans is over each span\'s samples and the seeds, a sample at second s in a span (from, to] where from < s ≤ to. ' +
      'Nothing here is a figure of custody or of what is watched: no truth and no track of the operator\'s picture is ' +
      'read. Nothing is timed, so the file is the same on every machine.',
    scenario: SCENARIO,
    cell: { fleet: cell.fleet, cut_s: cell.cut_s, window_s: cell.window, run_s: cell.run_s },
    seeds: PILOT.seeds,
    sample_every_s: EVERY_S,
    sensor_range_m: reachM,
    arms,
  };
  return { ...out, readings: Object.fromEntries(ARM_NAMES.map((arm) => [arm, behaviourReading(out, arm)])) };
}

const f1 = (x) => x.toFixed(1);

/// One arm's behaviour in a paragraph, from the file's figures alone: span by span, the mean count on a slot,
/// searching and handing over, the fewest searching, the most on one slot and on one track, and the most holding a
/// slot with no track of their own or out of their sensor's reach.
export function behaviourReading(b, arm) {
  const each = Object.entries(b.arms[arm].spans).map(([name, s]) => (
    `${name.replace(/_/g, ' ')}, (${s.seconds[0]}, ${s.seconds[1]}] s: ${f1(s.mean.on_a_slot)} on a slot, ${f1(s.mean.searching)} searching and ` +
    `${f1(s.mean.handing_over)} handing over in the mean; never fewer than ${s.least.searching} searching; at most ${s.most.most_on_one_slot} on one slot ` +
    `and ${s.most.most_on_one_track} on one track; at most ${s.most.on_a_slot_with_no_track} on a slot with no track of it and ` +
    `${s.most.on_a_slot_out_of_reach} on a slot out of reach (${f1(s.mean.on_a_slot_out_of_reach)} in the mean)`
  ));
  return `${ARMS[arm].name}, ${b.cell.fleet} drones, the station lost from ${b.cell.window_s[0]} to ${b.cell.window_s[1]} s of ${b.cell.run_s}, seeds ${b.seeds[0]}–${b.seeds[1]}. ${each.join('. ')}.`;
}

/// The count of behaviour's file checked against itself, with no run made: every figure in it is made again from each
/// seed's counts on the timeline `t`, and the paths at which the file differs are returned.
export function behaviourMismatches(b, t) {
  const made = behaviourFigures(t, (arm) => {
    const a = b.arms[arm] ?? fail(`the count of behaviour has no arm ${arm}`);
    return a.final_digest.map((digest, i) => ({
      seed: PILOT.seeds[0] + i,
      final_digest: digest,
      sensor_range_m: b.sensor_range_m,
      counts: Object.fromEntries(COUNTS.map((k) => [k, a.by_seed[k][i]])),
    }));
  });
  return differences(made, b);
}

/// Whether a contrast by a measure at a cell is one a claim rests on (the note): question 1's by custody in the
/// operator's picture over the run at every cell; questions 2 and 3's by what the team watches inside the window, at
/// fleets of 24, 16 and 12 with cuts of 240 and 600 s. Everything else is description, the fleet of 50 included.
export function claimRestsOn(cell, measureKey, contrast) {
  const q = QUESTIONS.find((x) => x.contrast === contrast);
  return q !== undefined && q.measure === measureKey && q.fleets.includes(cell.fleet) && q.cuts_s.includes(cell.cut_s);
}

/// A measure of a cell with every contrast marked: the smallest difference the cell could have shown, 2.8 of its
/// standard errors (v0.3 gave it only where a contrast was description; here every cell carries it, so that every
/// claim cell does), and whether a claim rests on it.
function marked(cell, key, m) {
  return {
    ...m,
    contrasts: Object.fromEntries(Object.entries(m.contrasts).map(([name, d]) => [
      name,
      { ...d, smallest_difference_it_could_show: DETECTABLE_SE * d.standard_error, claim_rests_on_this: claimRestsOn(cell, key, name) },
    ])),
  };
}

/// Each run's value by each measure the cell has, arm by arm, in seed order. With `only`, the measures of that kind.
function bySeed(cell, runs, only = null) {
  const read = readings(cell.window, cell.run_s);
  return Object.fromEntries(MEASURES.filter(([key, , , which]) => read[key] && (only === null || which !== 'run')).map(([key]) => [
    key,
    Object.fromEntries(ARM_NAMES.map((arm) => [arm, runs[arm].map(read[key].value)])),
  ]));
}

/// A cell's figures from its runs in each arm (v0.3's `stepFigures`, every measure of v0.3's file), with:
/// - every contrast of every measure marked (`marked`);
/// - `by_seed`: each run's value by every measure, so that a sample of runs can be checked against the file and every
///   measure made again from it (`derivedMismatches`);
/// - `undisturbed_by_seed`: for a cell with a cut, the same fleet's runs with no cut read over this cell's seconds,
///   inside the window and after it: what the cell's losses are set against.
/// `undisturbed` is the same fleet's runs with no cut, `null` for the cell that is that.
export function cellFigures(cell, runs, undisturbed = null) {
  if ((cell.cut_s === 0) !== (undisturbed === null)) fail(`${cellName(cell)}: a cell with a cut is set against the one without, and that one against nothing`);
  const figures = stepFigures(runs, cell.window, cell.run_s, undisturbed);
  for (const [key] of MEASURES) if (figures.measures[key]) figures.measures[key] = marked(cell, key, figures.measures[key]);
  return {
    fleet: cell.fleet,
    cut_s: cell.cut_s,
    window_s: cell.window,
    ...figures,
    by_seed: bySeed(cell, runs),
    undisturbed_by_seed: undisturbed && bySeed(cell, undisturbed, 'windowed'),
  };
}

/// One question's reading at the cells its claim rests on, from the figures alone: at each, the two arms by the
/// question's measure, the paired difference with its standard error, whether it is beyond two of them, and the
/// smallest difference the cell could have shown; then the count either way.
export function questionReading(fleets, q) {
  const [a, b] = CONTRASTS[q.contrast];
  const at = fleets.flatMap((f) => f.cells.filter((c) => q.fleets.includes(c.fleet) && q.cuts_s.includes(c.cut_s)));
  const each = at.map((c) => {
    const m = c.measures[q.measure];
    const d = m.contrasts[q.contrast];
    if (d.claim_rests_on_this !== true) fail(`${cellName(c)}: no claim of ${q.contrast} is marked there`);
    const how = d.within_two_standard_errors ? 'within two standard errors of zero' : `${ARMS[d.mean > 0 ? a : b].name} higher beyond two standard errors`;
    return `${cellName(c)}: ${f3(m.share[a])} against ${f3(m.share[b])}, ${signed(d.mean)} ± ${f4(d.standard_error)}, ${how} (the smallest difference the cell could have shown: ${f4(d.smallest_difference_it_could_show)})`;
  });
  const ds = at.map((c) => c.measures[q.measure].contrasts[q.contrast]);
  const up = ds.filter((d) => !d.within_two_standard_errors && d.mean > 0).length;
  const down = ds.filter((d) => !d.within_two_standard_errors && d.mean < 0).length;
  return (
    `${q.question} ${ARMS[a].name} minus ${ARMS[b].name}, by ${q.rests_on}; paired by seed, ± standard error. ${each.join('. ')}. ` +
    `Of the ${ds.length} cells the claim rests on, ${ARMS[a].name} is higher beyond two standard errors at ${up}, ${ARMS[b].name} at ${down}, and neither at ${ds.length - up - down}.`
  );
}

/// What the pilot says of each fleet, as the readings carry it.
const pilotOf = (pilot, fleet) => {
  const f = pilot.fleets.find((x) => x.fleet === fleet) ?? fail(`the pilot has no fleet of ${fleet} drones`);
  return { settle_s: f.settle_s, settled_by_the_latest_opening: f.settled_by_the_latest_opening };
};

/// The whole of the readings from the runs: `runsAt(cell)` is the cell's runs in each arm (`runFigures`), all on seeds
/// 1 to `seeds`, on the timeline of `pilot`, the pilot's file. A fleet's cells begin with its undisturbed one, against
/// which the others are set.
export function studyFigures(pilot, runsAt, seeds = SEEDS) {
  const t = studyTimeline(pilot);
  const fleets = FLEETS.map((fleet) => {
    let undisturbed = null;
    const made = cells(t).filter((c) => c.fleet === fleet).map((cell) => {
      const runs = runsAt(cell);
      const figures = cellFigures(cell, runs, cell.cut_s === 0 ? null : undisturbed);
      if (figures.seeds[1] !== seeds) fail(`${cellName(cell)}: ${figures.seeds[1]} seeds, not ${seeds}`);
      if (cell.cut_s === 0) undisturbed = runs;
      return figures;
    });
    return { fleet, pilot: pilotOf(pilot, fleet), cells: made };
  });
  return {
    about:
      'A scarce fleet and a longer loss of the station, under four arms, from tools/metrics/scarce-fleet.mjs at the commit ' +
      'that holds this file; the design is docs/specs/2026-11-23-scarce-fleet.md and the arms are v0.3\'s as merged. A ' +
      `cell is the committed Cut Off with three things changed and nothing else: the fleet's count (${FLEETS.join(', ')}, to ` +
      `the same ${VEHICLES} vehicles), the run's length, and the cut, which is between the station and every drone, the ` +
      `team's own links untouched, for ${CUTS_S.join(', ')} s from the opening. timeline is the opening and the run's ` +
      `length, read from the pilot's file, ${DIR}/pilot.json; a fleet's pilot says whether its watch had settled. Every ` +
      `cell is run in every arm on the same seeds, 1 to ${seeds}. measures holds every arm by every measure of v0.3's ` +
      'file, share being the mean over seeds: over_the_run, inside_the_window and after_the_window are custody in the ' +
      'operator\'s picture against the truth by the M1 rule, over the run, over the cut and from its end to the run\'s; ' +
      'the watched_ measures are the same rule read from each drone\'s own confirmed tracks, a vehicle counted while ' +
      'any drone\'s holds it, sampled once a second, never to be set against the picture\'s level, only arm against arm ' +
      'at one fleet. contrasts are paired by seed, a minus b: their mean, its standard error, the seeds where a is ' +
      'lower, equal and higher, whether the mean is within two standard errors of zero, ' +
      `smallest_difference_it_could_show (${DETECTABLE_SE} standard errors, the difference a cell shows beyond two standard ` +
      'errors four times in five), and claim_rests_on_this. A claim rests on question 1\'s contrast by over_the_run at ' +
      'every cell, and on question 2\'s and question 3\'s by watched_inside_the_window at fleets of 24, 16 and 12 with ' +
      'cuts of 240 and 600 s. Every other cell is description, the fleet of 50 and central_minus_controller_alone ' +
      'included. against_undisturbed sets a cell against the same fleet and seeds with no cut, over the same seconds: ' +
      'each arm\'s loss and how each contrast moved. without_live_order, watched_before_the_window, ' +
      'seeds_where_the_controller_arms_are_one_run, the bytes and by_10s are as in v0.3\'s file. by_seed is each run\'s ' +
      'value by each measure, and undisturbed_by_seed the undisturbed cell\'s runs read over this cell\'s seconds.',
    arms: Object.fromEntries(ARM_NAMES.map((arm) => [arm, { label: ARMS[arm].label, skein_run: ARMS[arm].flags.join(' ') || '(the scenario as written)' }])),
    questions: QUESTIONS,
    timeline: t,
    fleets,
    readings: Object.fromEntries(QUESTIONS.map((q) => [q.contrast, questionReading(fleets, q)])),
  };
}

/// The readings checked against themselves and against the pilot's file, with no run made: the timeline is the
/// pilot's; every measure of every cell is made again from the per-seed values, its contrasts, its losses against the
/// undisturbed cell, what each cell could have shown and the claim marks with it; and the questions' readings are made
/// again from those. Returns where the file differs, an empty list where it does not.
export function derivedMismatches(study, pilot) {
  const out = [];
  const differs = (where, got, made) => {
    if (!same(got, made)) out.push(where);
  };
  differs('the timeline', study.timeline, studyTimeline(pilot));
  differs('the fleets', study.fleets.map((f) => f.fleet), FLEETS);
  const valuesOf = (set, key) => Object.fromEntries(ARM_NAMES.map((arm) => [arm, set[key][arm].map((value, i) => ({ seed: i + 1, value }))]));
  for (const f of study.fleets) {
    differs(`${f.fleet} drones: the pilot`, f.pilot, pilotOf(pilot, f.fleet));
    // The fleet's cells are the family's on the file's own timeline, the undisturbed one first: if not, no more is asked of them.
    const expected = cells(study.timeline).filter((c) => c.fleet === f.fleet);
    if (!same(f.cells.map((c) => [c.fleet, c.cut_s, c.window_s]), expected.map((c) => [c.fleet, c.cut_s, c.window]))) {
      out.push(`${f.fleet} drones: the cells`);
      continue;
    }
    let calm = null;
    for (const [i, c] of f.cells.entries()) {
      const cell = expected[i];
      const where = cellName(cell);
      const read = readings(cell.window, cell.run_s);
      for (const [key, , , which] of MEASURES) {
        if (!read[key]) {
          differs(`${where}: ${key}`, c.measures[key], null);
          continue;
        }
        const undisturbed = cell.cut_s === 0 ? null : valuesOf(which === 'run' ? calm.by_seed : c.undisturbed_by_seed, key);
        const m = measure(valuesOf(c.by_seed, key), (r) => r.value, undisturbed);
        differs(`${where}: ${key}`, c.measures[key], marked(cell, key, read[key].span ? { window_s: read[key].span, ...m } : m));
      }
      differs(`${where}: seeds`, c.seeds, [1, c.by_seed.over_the_run.decentralized.length]);
      if (cell.cut_s === 0) calm = c;
    }
  }
  for (const q of QUESTIONS) differs(`the reading of ${q.contrast}`, study.readings[q.contrast], questionReading(study.fleets, q));
  return out;
}

/// A sample of runs against the readings: `runs` is a cell's runs in each arm on seeds 1 to n (`runFigures`), and each
/// run's value by each measure must be the file's `by_seed` value. With `undisturbed`, the same fleet's runs with no
/// cut on the same seeds, the file's `undisturbed_by_seed` likewise. Returns a line for each value that differs.
export function sampleMismatches(study, cell, runs, undisturbed = null) {
  const c = study.fleets.flatMap((f) => f.cells).find((x) => x.fleet === cell.fleet && x.cut_s === cell.cut_s) ?? fail(`the readings have no cell of ${cellName(cell)}`);
  const out = [];
  const against = (name, file, made) => {
    for (const [key, arms] of Object.entries(made)) {
      for (const arm of ARM_NAMES) {
        arms[arm].forEach((value, i) => {
          if (value !== file?.[key]?.[arm]?.[i]) out.push(`${cellName(cell)}, ${arm}, seed ${runs[arm][i].seed}: ${name} ${key} ${value}, and the readings have ${file?.[key]?.[arm]?.[i]}`);
        });
      }
    }
  };
  against('by_seed', c.by_seed, bySeed(cell, runs));
  if (undisturbed) against('undisturbed_by_seed', c.undisturbed_by_seed, bySeed(cell, undisturbed, 'windowed'));
  return out;
}

/// The charts, each with the name of its file in `DIR`. For now the pilot's alone: the study's own charts are drawn
/// from its readings and join this list with them.
export function chartFiles({ pilot }) {
  return [['pilot.svg', pilotChart(pilot)]];
}
