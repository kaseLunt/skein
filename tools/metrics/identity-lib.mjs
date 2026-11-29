// The pure parts of tools/metrics/identity.mjs: what a reading of the identity count holds, how its means are made
// again from its rows, and the gate that pairs an "after" with the "before" (design note
// docs/specs/2026-11-24-identity-under-scarcity.md, its addendum's table). Tested by tools/metrics/identity.test.mjs
// (node --test). Nothing here runs the engine.

export const fail = (why) => {
  throw new Error(`identity: ${why}`);
};

/// Why a tool does not write over a committed reading: the file is a reading of the commit it names, and once the code
/// has changed since, a run would put another code's reading in its place, which nothing in the file could then tell
/// from the first.
export const writtenOn = (path, commit) =>
  `${path} is a reading of ${commit}, and the code has changed since: a run would write another code's reading over it. ` +
  'It is held to itself with no run (the --verify modes and the tests). To read the code as it stands, write to another ' +
  'file, or remove this one first and say in the design note why';

export const IDEAL = 'scenarios/valley-watch.json';
export const RADIO = 'scenarios/valley-watch-radio.json';
export const SEEDS = 20;

/// The cells of a reading, in the file's order. `role` is what a cell is for: the gate's own cell; a cell reported
/// beside it with no rule; a cell the rule is tuned on, where anything may be read before the gate's seeds are.
/// `custody` marks the two cells that carry skein check-custody's reading beside the count. No cell of sixteen or
/// twelve drones carries one, and none of them is the central arm's.
export const CELLS = [
  { role: 'gate', scenario: IDEAL, arm: 'decentralized', drones: 50, first: 1, custody: true },
  { role: 'reported', scenario: IDEAL, arm: 'central', drones: 50, first: 1 },
  { role: 'reported', scenario: IDEAL, arm: 'decentralized', drones: 16, first: 101 },
  { role: 'reported', scenario: IDEAL, arm: 'decentralized', drones: 12, first: 101 },
  { role: 'reported', scenario: RADIO, arm: 'decentralized', drones: 50, first: 1 },
  { role: 'tuning', scenario: IDEAL, arm: 'decentralized', drones: 50, first: 21, custody: true },
  { role: 'tuning', scenario: IDEAL, arm: 'decentralized', drones: 12, first: 201 },
];

/// skein check-identity's arguments for a cell, and the arm as that command names it (null for a scenario as
/// written). Fifty drones is every scenario's own fleet, so only a smaller one takes --drones.
export function cellCommand(cell) {
  const central = cell.arm === 'central';
  const smaller = cell.drones !== 50;
  return {
    args: [
      '--scenario', cell.scenario, '--seeds', String(SEEDS), '--first', String(cell.first),
      ...(central ? ['--allocation', 'central'] : []),
      ...(smaller ? ['--drones', String(cell.drones)] : []),
    ],
    armFlags: [central ? 'allocation central' : null, smaller ? `drones ${cell.drones}` : null].filter(Boolean).join(', ') || null,
  };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
/// The mean in the rows' order, as skein sums it: one addition a row, then one division.
export const mean = (xs) => sum(xs) / xs.length;

/// Each entry of a cell's `mean` as skein check-identity makes it (`IdentityMeans`): the per-seed figure it is the mean
/// of, or, marked `longest`, the largest of.
export const MEANS = {
  duplicate_episodes: { of: (i) => i.duplicate_custody.episodes },
  duplicate_vehicle_ticks: { of: (i) => i.duplicate_custody.vehicle_ticks },
  duplicate_over_30s: { of: (i) => i.duplicate_custody.over_30s },
  duplicate_over_30s_vehicle_ticks: { of: (i) => i.duplicate_custody.over_30s_vehicle_ticks },
  duplicate_longest_s: { of: (i) => i.duplicate_custody.longest_s, longest: true },
  duplicate_bridged_episodes: { of: (i) => i.duplicate_custody_bridged.episodes },
  duplicate_bridged_over_30s: { of: (i) => i.duplicate_custody_bridged.over_30s },
  duplicate_bridged_longest_s: { of: (i) => i.duplicate_custody_bridged.longest_s, longest: true },
  surplus_custodians: { of: (i) => i.surplus_custodians.mean },
  surplus_custodians_under_two_names: { of: (i) => i.surplus_custodians.mean_under_two_names },
  on_duty_beyond_slots: { of: (i) => i.on_duty_beyond_slots.mean },
  unattended_vehicles: { of: (i) => i.unattended_vehicles.mean },
  never_attended: { of: (i) => i.unattended_vehicles.never_attended },
  unattended_over_30s: { of: (i) => i.unattended_vehicles.episodes.over_30s },
  unattended_longest_s: { of: (i) => i.unattended_vehicles.episodes.longest_s, longest: true },
  unattended_from_first_attended: { of: (i) => i.unattended_vehicles.from_first_attended.mean },
  unattended_from_first_attended_over_30s: { of: (i) => i.unattended_vehicles.from_first_attended.over_30s },
  names_on_two_vehicles: { of: (i) => i.names.names_on_two_vehicles.mean },
  vehicles_under_two_names: { of: (i) => i.names.vehicles_under_two_names.mean },
};

/// A cell's means made again from its rows.
export function meansOf(rows) {
  return Object.fromEntries(
    Object.entries(MEANS).map(([name, { of, longest }]) => {
      const figures = rows.map((r) => of(r.identity));
      return [name, longest ? figures.reduce((a, b) => Math.max(a, b), 0) : mean(figures)];
    }),
  );
}

const sameCell = (cell, spec) => cell.role === spec.role && cell.scenario === spec.scenario && cell.arm === spec.arm && cell.drones === spec.drones;

/// Everything wrong with a reading that needs no run to find: an empty list for a sound one.
/// - The cells are `CELLS`, in order, each on its own twenty seeds, a row a seed, under the command that makes it.
/// - Each cell's means are its rows' (`meansOf`), exactly, and a custody block's mean is its rows'.
/// - Custody stands beside the two cells that carry it and beside no other.
/// - The reading names the commit of the code it was read on.
export function problems(reading) {
  const found = [];
  if (!/^[0-9a-f]{40}$/.test(reading.code_commit ?? '')) found.push('code_commit is not a commit hash');
  if (reading.reading !== 'before' && reading.reading !== 'after') found.push(`reading is ${reading.reading}, neither before nor after`);
  const cells = reading.cells ?? [];
  if (cells.length !== CELLS.length) found.push(`${cells.length} cells, not ${CELLS.length}`);
  CELLS.forEach((spec, k) => {
    const cell = cells[k];
    const name = `cell ${k} (${spec.role}, ${spec.arm}, ${spec.drones} drones)`;
    if (!cell) return;
    if (!sameCell(cell, spec)) return void found.push(`${name} is ${cell.role}, ${cell.scenario}, ${cell.arm}, ${cell.drones} drones`);
    const { args, armFlags } = cellCommand(spec);
    if (cell.skein_check_identity !== args.join(' ') || cell.arm_flags !== armFlags) found.push(`${name} names another command`);
    const last = spec.first + SEEDS - 1;
    if (cell.seeds?.[0] !== spec.first || cell.seeds?.[1] !== last) found.push(`${name} is not seeds ${spec.first} to ${last}`);
    const rows = cell.by_seed ?? [];
    if (rows.length !== SEEDS || !rows.every((r, i) => r.seed === spec.first + i)) found.push(`${name} has not one row for each of seeds ${spec.first} to ${last}, in order`);
    else {
      if (!rows.every((r) => r.identity.ticks === cell.ticks)) found.push(`${name} has a row that did not run ${cell.ticks} ticks`);
      // Each mean the count has now. A later count may list more, of figures it has added, and they are not read here.
      const again = meansOf(rows);
      for (const key of Object.keys(MEANS)) if (cell.mean?.[key] !== again[key]) found.push(`${name}: mean.${key} is ${cell.mean?.[key]}, and its rows give ${again[key]}`);
    }
    if (Boolean(cell.custody) !== Boolean(spec.custody)) found.push(`${name} ${spec.custody ? 'has no custody block' : 'has a custody block it should not'}`);
    else if (spec.custody) {
      const seeds = cell.custody.seeds ?? [];
      if (seeds.length !== SEEDS || !seeds.every((s, i) => s.seed === spec.first + i)) found.push(`${name}: custody has not one row for each of its seeds, in order`);
      else if (cell.custody.mean !== mean(seeds.map((s) => s.custody_fraction))) found.push(`${name}: custody.mean is not its rows' mean`);
    }
  });
  return found;
}

/// The gate's cell of a reading, or the reason it has none that can be paired: Valley Watch, ideal, fifty drones,
/// decentralized, seeds 1 to 20, one row a seed, with its custody block.
export function gateCell(reading, which) {
  const wrong = problems(reading).filter((p) => p.startsWith('cell 0 ') || p.includes('cells, not'));
  if (wrong.length) fail(`the ${which} has no gate cell to pair: ${wrong[0]}`);
  return reading.cells[0];
}

/// The standard error the note defines for a paired figure: the sample standard deviation of the seeds' differences
/// (n − 1 below the line) over the square root of their number.
export function standardError(d) {
  const m = mean(d);
  return Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / (d.length - 1) / d.length);
}

const identity = (of) => (cell, k) => of(cell.by_seed[k].identity);
const custody = (of) => (cell, k) => of(cell.custody.seeds[k]);

/// The gate's eight rows, as the note's table has them. `d` is before less after on a seed.
/// - `falls`: the row holds if mean d − 2 SE > 0.
/// - `does_not_rise`: it fails if the mean rise (after less before) − 2 SE > 0.
/// - `does_not_fall`: it fails if the mean fall (before less after) − 2 SE > 0.
/// - `within_a_tenth`: it fails if the after's mean is more than 10 % above the before's. The figure is a whole count,
///   so the rule is read on the sums in whole numbers: ten times the after's above eleven times the before's.
/// - `within_one_a_seed`: it fails if the after's mean is more than one above the before's: its sum more than the
///   before's and one for each seed.
export const GATE = [
  { row: 1, figure: 'duplicate-custody episodes over 30 s, by the spec\'s mapping', rule: 'falls', of: identity((i) => i.duplicate_custody.over_30s) },
  { row: 2, figure: 'the same with gaps under one allocation round bridged', rule: 'falls', of: identity((i) => i.duplicate_custody_bridged.over_30s) },
  { row: 3, figure: 'duplicated vehicle-ticks', rule: 'falls', of: identity((i) => i.duplicate_custody.vehicle_ticks) },
  { row: 4, figure: 'drones on duty beyond a vehicle\'s slots, hand-over included, per tick', rule: 'falls', of: identity((i) => i.on_duty_beyond_slots.mean) },
  { row: 5, figure: 'vehicles with no drone on duty, from first attended, per tick', rule: 'does_not_rise', of: identity((i) => i.unattended_vehicles.from_first_attended.mean) },
  { row: 6, figure: 'custody in the operator\'s picture', rule: 'does_not_fall', of: custody((s) => s.custody_fraction) },
  { row: 7, figure: 'custody transfers', rule: 'within_a_tenth', of: custody((s) => s.churn.transfers) },
  { row: 8, figure: 'flips', rule: 'within_one_a_seed', of: custody((s) => s.churn.flips) },
];

/// What a reading made before a count existed says of it.
export const NOT_COUNTABLE = 'not countable';

/// Beside row 7, reported and with no rule: of a cell's custody transfers, summed over its seeds, those that displaced
/// a claim under another name than the taker's own for the slot (skein check-custody's
/// `churn.transfers_from_another_name`). Taking a vehicle that a teammate held under another name was a plain win
/// before claims carried position, since the taker read no claim on its slot, and is a transfer since: so part of an
/// "after"'s transfers is the repair itself, and this is how many. `custody` is a cell's custody block. A reading
/// made before the count existed has it on no seed, and is `NOT_COUNTABLE`.
export function transfersFromAnotherName(custody) {
  const [all, counted] = ['transfers', 'transfers_from_another_name'].map((key) => custody.seeds.map((s) => s.churn[key]));
  const transfers = sum(all);
  if (counted.every((n) => n === undefined)) return { transfers, from_another_name: NOT_COUNTABLE };
  if (!counted.every(Number.isInteger)) fail('the transfers from another name are counted on some seeds and not on others');
  if (counted.some((n, k) => n > all[k])) fail('a seed has more transfers from another name than transfers');
  return { transfers, from_another_name: sum(counted) };
}

const RULES = {
  falls: ({ meanD, se }) => meanD - 2 * se > 0,
  does_not_rise: ({ meanD, se }) => !(-meanD - 2 * se > 0),
  does_not_fall: ({ meanD, se }) => !(meanD - 2 * se > 0),
  within_a_tenth: ({ before, after }) => !(10 * sum(after) > 11 * sum(before)),
  within_one_a_seed: ({ before, after }) => !(sum(after) > sum(before) + before.length),
};

/// One row of the gate over the two gate cells: each seed's pair, the means, the mean of d and its standard error, and
/// whether the row holds.
export function gateRow(spec, beforeCell, afterCell) {
  const seeds = beforeCell.by_seed.map((r) => r.seed);
  const before = seeds.map((_, k) => spec.of(beforeCell, k));
  const after = seeds.map((_, k) => spec.of(afterCell, k));
  if (![...before, ...after].every(Number.isFinite)) fail(`row ${spec.row} has a figure that is not a number`);
  if (spec.rule.startsWith('within') && ![...before, ...after].every(Number.isInteger)) fail(`row ${spec.row} counts whole events`);
  const d = before.map((b, k) => b - after[k]);
  const [meanD, se] = [mean(d), standardError(d)];
  return {
    row: spec.row,
    figure: spec.figure,
    rule: spec.rule,
    holds: RULES[spec.rule]({ meanD, se, before, after }),
    before_mean: mean(before),
    after_mean: mean(after),
    mean_before_less_after: meanD,
    standard_error: se,
    pairs: seeds.map((seed, k) => ({ seed, before: before[k], after: after[k] })),
  };
}

/// The gate: the eight rows over a "before" and an "after" of the same shape, and whether all eight hold. It refuses
/// two readings whose gate cells are not the same twenty runs' worth, or that are not a before and an after. Beside
/// row 7 it reports each reading's transfers from a claim under another name, which no row reads.
export function gate(before, after) {
  if (before.reading !== 'before' || after.reading !== 'after') fail(`the gate pairs a before with an after, and was given a ${before.reading} and a ${after.reading}`);
  const [b, a] = [gateCell(before, 'before'), gateCell(after, 'after')];
  if (b.ticks !== a.ticks || b.vehicles !== a.vehicles) fail('the two gate cells are not runs of one length over the same vehicles');
  const rows = GATE.map((spec) => gateRow(spec, b, a));
  return {
    cell: { scenario: b.scenario, arm: b.arm, drones: b.drones, seeds: b.seeds },
    before_code_commit: before.code_commit,
    after_code_commit: after.code_commit,
    passed: rows.every((r) => r.holds),
    rows,
    // Reported, and no part of `passed`.
    beside_row_7: { figure: 'of the custody transfers, those from a claim under another name', before: transfersFromAnotherName(b.custody), after: transfersFromAnotherName(a.custody) },
  };
}

/// The line that says `beside_row_7` of a gate's result.
export function besideRow7(result) {
  const say = (t) => `${t.from_another_name} of ${t.transfers}`;
  const { figure, before, after } = result.beside_row_7;
  return `beside row 7, with no rule: ${figure}: ${say(before)} before, ${say(after)} after`;
}
