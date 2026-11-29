// The pure parts of tools/metrics/identity-tuning.mjs: the grid the identity rule's constants are tuned on, the figure
// a point is judged by, the rule that chooses a point, and what a tuning file must hold (design note
// docs/specs/2026-11-24-identity-under-scarcity.md, its addendum's "Seeds, and the order of work"), and the two
// probes beside the tuning, on the radio channel and with the jammers on. Tested by
// tools/metrics/identity-tuning.test.mjs (node --test). Nothing here runs the engine.
import { isAbsolute, resolve } from 'node:path';
import { CELLS, GATE, RADIO, SEEDS, cellCommand, fail, gateRow, mean, standardError } from './identity-lib.mjs';

/// The grid, as the note fixes it: the claimant's error σ_c in metres, the cost of another identity in units of d²,
/// and the gate on d². Twenty-seven points, the first constant the slowest to move.
export const GRID = { claim_sigma_m: [10, 20, 30], claim_mismatch: [0, 4, 9], claim_gate: [9.21, 13.82, 18.42] };
export const KEYS = Object.keys(GRID);
/// The M2 spec's proposed point, which the note keeps unless another is plainly better. It is the spec's, whatever
/// the code has as its default: `defaultsOf` reads that.
export const PROPOSED = { claim_sigma_m: 20, claim_mismatch: 4, claim_gate: 18.42 };

/// Where the code declares its default for each constant, and under what name.
export const PARAMS = 'crates/skein-model/src/params.rs';
const DECLARED = { claim_sigma_m: 'CLAIM_SIGMA_M', claim_mismatch: 'CLAIM_MISMATCH', claim_gate: 'CLAIM_GATE' };

/// The code's default point, from the text of `PARAMS`: the value of each constant's one declaration. A scenario
/// that sets none of the three runs at this point, so a copy that sets these values runs as the scenario itself.
export function defaultsOf(text) {
  return Object.fromEntries(
    KEYS.map((key) => {
      const found = [...text.matchAll(new RegExp(`^pub const ${DECLARED[key]}: f64 = (\\S+);$`, 'gm'))];
      if (found.length !== 1) fail(`${PARAMS} declares ${DECLARED[key]} ${found.length} times, not once`);
      const value = Number(found[0][1]);
      if (!Number.isFinite(value)) fail(`${PARAMS} declares ${DECLARED[key]} as ${found[0][1]}, which is no number`);
      return [key, value];
    }),
  );
}

/// A point named on the command line, "SIGMA,MISMATCH,GATE": one of the grid's.
export function pointNamed(text) {
  const values = String(text).split(',').map(Number);
  const point = Object.fromEntries(KEYS.map((key, k) => [key, values[k]]));
  if (values.length !== KEYS.length || !points().some((p) => samePoint(p, point))) fail(`${text} is not a point of the grid, as ${KEYS.join(',')}`);
  return point;
}

/// Where two JSON values differ: each place by its path, with both values. An empty list for equal ones.
export function differences(a, b, path = '') {
  const both = (x) => x !== null && typeof x === 'object';
  if (!both(a) || !both(b) || Array.isArray(a) !== Array.isArray(b)) return a === b ? [] : [`${path || 'the whole'}: ${JSON.stringify(a)} against ${JSON.stringify(b)}`];
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return keys.flatMap((key) => differences(a[key], b[key], path ? `${path}.${key}` : key));
}

/// The two cells a rule is tuned on, as tools/metrics/identity-lib.mjs lists them and docs/perf/identity/before.json
/// holds their "before": Valley Watch on the ideal channel, decentralized, at fifty drones on seeds 21 to 40, with
/// custody beside it, and at twelve on seeds 201 to 220.
export const TUNING = CELLS.map((cell, index) => ({ ...cell, index })).filter((cell) => cell.role === 'tuning');

export const samePoint = (a, b) => KEYS.every((k) => a[k] === b[k]);

/// The grid's points in order.
export function points() {
  const [sigmas, mismatches, gates] = KEYS.map((k) => GRID[k]);
  return sigmas.flatMap((claim_sigma_m) => mismatches.flatMap((claim_mismatch) => gates.map((claim_gate) => ({ claim_sigma_m, claim_mismatch, claim_gate }))));
}

/// A copy of a scenario that differs in the three constants alone: `text` is the scenario file's, `dir` the
/// directory it lies in. The copy is written somewhere else, so the tile and roads it names are named by their full
/// paths. Nothing committed selects a constant: the copy lives in a temporary directory for the length of a run.
export function scenarioFor(text, dir, point) {
  const scenario = JSON.parse(text);
  for (const key of ['terrain', 'roads']) {
    if (typeof scenario[key] !== 'string') fail(`the scenario names no ${key}`);
    if (!isAbsolute(scenario[key])) scenario[key] = resolve(dir, scenario[key]);
  }
  for (const key of KEYS) if (!Number.isFinite(point[key])) fail(`a point needs ${key}`);
  scenario.custody = { ...(scenario.custody ?? {}), ...Object.fromEntries(KEYS.map((k) => [k, point[k]])) };
  return `${JSON.stringify(scenario, null, 2)}\n`;
}

const right = (c) => c.right_same_name + c.right_other_name;
/// The claims resolved to a track that stands for another vehicle than the claimant's.
export const wrong = (c) => c.wrong_same_name + c.wrong_other_name;

/// The figure the note judges a point by, in one cell: of the claims resolved rightly, wrongly or missed, the share
/// that is wrong or missed. `counts` is one reading of skein check-identity's `resolutions`, by_rule or by_name.
export function figure(counts) {
  const judged = right(counts) + wrong(counts) + counts.missed;
  if (!(judged > 0)) fail('a cell with no claim resolved rightly, wrongly or missed has no figure');
  return (wrong(counts) + counts.missed) / judged;
}

/// A cell of the "before" or of a point's run, as the gate's rows read one: a row a seed, and custody where the cell
/// carries it.
const asCell = (identity, custody) => ({ by_seed: identity.seeds, ...(custody ? { custody: { seeds: custody.seeds } } : {}) });

/// The gate's rows on a tuning cell, as a rehearsal: `before` is that cell of the "before", `identity` and `custody`
/// skein check-identity's and check-custody's output on a point's copy of the scenario. The cell with no custody
/// block has rows 1 to 5, and the other all eight. Each row keeps its seeds' figures after, in seed order: the
/// figures before are the "before" file's.
export function rehearsal(before, identity, custody) {
  const after = asCell(identity, custody);
  const seeds = before.by_seed.map((r) => r.seed);
  if (after.by_seed.length !== seeds.length || !after.by_seed.every((r, k) => r.seed === seeds[k])) fail('a point was not run on the seeds of its cell\'s before');
  if (Boolean(before.custody) !== Boolean(custody)) fail('custody stands beside a cell in the before and in a point alike, or in neither');
  if (custody && !custody.seeds.every((r, k) => r.seed === seeds[k])) fail('a point\'s custody was not read on its cell\'s seeds');
  const rows = GATE.filter((spec) => custody || spec.row <= 5).map((spec) => {
    const { pairs, figure: _, ...row } = gateRow(spec, before, after);
    return { ...row, after: pairs.map((p) => p.after) };
  });
  return { holds: rows.filter((r) => r.holds).map((r) => r.row), fails: rows.filter((r) => !r.holds).map((r) => r.row), rows };
}

/// One point's reading of one cell: the claims resolved, summed over its seeds, the figure by the rule and by name,
/// and the rehearsal.
export function cellOf(spec, before, identity, custody) {
  const { args } = cellCommand(spec);
  if (identity.drones !== spec.drones || identity.seeds.length !== SEEDS || identity.seeds[0].seed !== spec.first) fail(`a point's cell is not ${spec.drones} drones on ${SEEDS} seeds from ${spec.first}`);
  return {
    drones: spec.drones,
    seeds: [spec.first, spec.first + SEEDS - 1],
    skein_check_identity: args.slice(2).join(' '),
    resolutions: identity.resolutions,
    figure: figure(identity.resolutions.by_rule),
    figure_by_name: figure(identity.resolutions.by_name),
    wrong: wrong(identity.resolutions.by_rule),
    rehearsal: rehearsal(before, identity, custody),
  };
}

/// A point of the grid from its cells: its figure is the mean of its cells' figures, and its wrong resolutions the
/// sum of theirs.
export function pointOf(point, cells) {
  return {
    ...Object.fromEntries(KEYS.map((k) => [k, point[k]])),
    figure: mean(cells.map((c) => c.figure)),
    figure_by_name: mean(cells.map((c) => c.figure_by_name)),
    wrong: cells.reduce((sum, c) => sum + c.wrong, 0),
    cells,
  };
}

const constants = (p) => Object.fromEntries(KEYS.map((k) => [k, p[k]]));

/// The note's rule of choice, over the grid's points: "The spec's proposed point is kept if its figure is within a
/// twentieth of the lowest. Otherwise the point chosen is, among those within a twentieth of the lowest, the one with
/// the fewest resolved wrongly." A twentieth of the lowest is read as a twentieth of that figure: a point is within
/// it when its figure is at most the lowest and a twentieth of the lowest more. Two points with equally few resolved
/// wrongly are told apart by the lower figure, and then by the grid's order.
///
/// `absolute` is the other reading of the sentence, a twentieth of the whole, 0.05 as a share, given beside it so
/// that a reader who takes it that way sees what it chooses. The choice is `chosen`.
export function choose(all) {
  const proposed = all.find((p) => samePoint(p, PROPOSED));
  if (!proposed) fail('the grid has not the proposed point');
  const lowest = all.reduce((least, p) => (p.figure < least.figure ? p : least));
  const by = (margin) => {
    const within = all.filter((p) => p.figure <= lowest.figure + margin);
    const kept = within.includes(proposed);
    const fewest = within.reduce((best, p) => (p.wrong < best.wrong || (p.wrong === best.wrong && p.figure < best.figure) ? p : best));
    return { margin, within: within.map(constants), proposed_kept: kept, chosen: constants(kept ? proposed : fewest) };
  };
  const relative = by(lowest.figure / 20);
  return {
    lowest: { ...constants(lowest), figure: lowest.figure },
    proposed: { ...constants(proposed), figure: proposed.figure, wrong: proposed.wrong },
    ...relative,
    absolute: by(1 / 20),
  };
}

/// The radio probe's cell: Valley Watch on the radio channel, decentralized, fifty drones, on the seeds of the
/// fifty-drone tuning cell. Both tuning cells are on the ideal channel, where a claim is read within a second of
/// being made: on the radio a claim is read older, and the gate around it is wider. No "before" was read on these
/// seeds, so the probe has no pair and no rule, and no part in the choice of a point.
export const RADIO_PROBE = { scenario: RADIO, arm: 'decentralized', drones: 50, first: 21 };

/// The count's figures that the gate's rows 1 to 5 read, on a cell with no "before": each row's seeds' figures, in
/// seed order, and their mean. `identity` is skein check-identity's output.
export function countRows(identity) {
  const cell = { by_seed: identity.seeds };
  return GATE.filter((spec) => spec.row <= 5).map((spec) => {
    const by_seed = identity.seeds.map((_, k) => spec.of(cell, k));
    if (!by_seed.every(Number.isFinite)) fail(`row ${spec.row} has a figure that is not a number`);
    return { row: spec.row, figure: spec.figure, mean: mean(by_seed), by_seed };
  });
}

/// The same figures of the ideal cell beside the probe's, from a tuning file's point: each row's mean before and
/// after on the fifty-drone tuning cell, and that cell's figures of the claims resolved.
export function idealBeside(tuning, point) {
  const at = (tuning.points ?? []).find((p) => samePoint(p, point));
  if (!at) fail('the tuning file has no point at the constants the probe ran at');
  const cell = at.cells.find((c) => c.drones === RADIO_PROBE.drones && c.seeds[0] === RADIO_PROBE.first);
  if (!cell) fail('the tuning file\'s point has not the fifty-drone cell on the probe\'s seeds');
  return {
    scenario: TUNING[0].scenario,
    figure: cell.figure,
    figure_by_name: cell.figure_by_name,
    wrong: cell.wrong,
    read: cell.resolutions.read,
    rows: cell.rehearsal.rows.filter((r) => r.row <= 5).map((r) => ({ row: r.row, before_mean: r.before_mean, after_mean: r.after_mean })),
  };
}

/// The radio probe from skein check-identity's output on its cell, at the code's default constants.
export function radioProbe(identity, defaults, tuning) {
  const { args } = cellCommand(RADIO_PROBE);
  if (identity.drones !== RADIO_PROBE.drones || identity.seeds.length !== SEEDS || identity.seeds[0].seed !== RADIO_PROBE.first) fail(`the probe's cell is not ${RADIO_PROBE.drones} drones on ${SEEDS} seeds from ${RADIO_PROBE.first}`);
  return {
    constants: defaults,
    cell: { scenario: RADIO_PROBE.scenario, arm: RADIO_PROBE.arm, drones: RADIO_PROBE.drones, seeds: [RADIO_PROBE.first, RADIO_PROBE.first + SEEDS - 1], skein_check_identity: args.join(' ') },
    vehicles: identity.vehicles,
    ticks: identity.ticks,
    resolutions: identity.resolutions,
    figure: figure(identity.resolutions.by_rule),
    figure_by_name: figure(identity.resolutions.by_name),
    wrong: wrong(identity.resolutions.by_rule),
    rows: countRows(identity),
    ideal: idealBeside(tuning, defaults),
  };
}

/// Everything wrong with a radio probe file that needs no run to find: an empty list for a sound one. Its cell is
/// the probe's, its counts add up, its figures are its counts', each row's mean is its seeds', and the ideal cell's
/// figures beside it are the tuning file's at the probe's constants.
export function radioProblems(probe, tuning) {
  const found = [];
  if (!/^[0-9a-f]{40}$/.test(probe.code_commit ?? '')) found.push('code_commit is not a commit hash');
  const { args } = cellCommand(RADIO_PROBE);
  const cell = probe.cell ?? {};
  if (cell.scenario !== RADIO_PROBE.scenario || cell.arm !== RADIO_PROBE.arm || cell.drones !== RADIO_PROBE.drones || cell.seeds?.[0] !== RADIO_PROBE.first || cell.seeds?.[1] !== RADIO_PROBE.first + SEEDS - 1 || cell.skein_check_identity !== args.join(' ')) return [...found, 'the cell is not the radio probe\'s'];
  if (!KEYS.every((k) => Number.isFinite(probe.constants?.[k]))) return [...found, 'the constants are not three numbers'];
  const r = probe.resolutions;
  for (const reading of ['by_rule', 'by_name']) {
    if (sumOf(Object.values(r[reading])) + r.claims_not_kept !== r.read) found.push(`${reading} does not add up to the claims read`);
  }
  if (probe.figure !== figure(r.by_rule) || probe.figure_by_name !== figure(r.by_name) || probe.wrong !== wrong(r.by_rule)) found.push('its figures are not its counts\'');
  const rows = probe.rows ?? [];
  if (rows.length !== 5 || !rows.every((row, k) => row.row === k + 1)) found.push('it has not rows 1 to 5');
  else {
    for (const row of rows) {
      if (row.by_seed?.length !== SEEDS) found.push(`row ${row.row} has not a figure for each of its ${SEEDS} seeds`);
      else if (row.mean !== mean(row.by_seed)) found.push(`row ${row.row}'s mean is not its seeds'`);
    }
  }
  if (found.length === 0 && JSON.stringify(probe.ideal) !== JSON.stringify(idealBeside(tuning, probe.constants))) found.push('the ideal cell beside it is not the tuning file\'s at these constants');
  return found;
}

/// The jammed probe's cell: Valley Watch with its jammers on, decentralized, fifty drones, on the seeds of the
/// fifty-drone tuning cell. The gate is on the ideal channel, where every claim is heard; under jamming custodians may
/// not hear each other's claims, which no way of reading a claim mends. The probe pairs the count before claims
/// carried position with the count after, seed by seed, with no rule and no part in the choice of a point.
export const CONTESTED = 'scenarios/valley-watch-contested.json';
export const CONTESTED_PROBE = { scenario: CONTESTED, arm: 'decentralized', drones: 50, first: 21 };
/// The commit the probe's "before" half is a reading of: the last before the rule was built. The auction has changed
/// since, so that half cannot be made again from the code as it stands. It is kept as it was read, and names this.
export const CONTESTED_BEFORE = 'd6ce1ee2133e06617c83c77f9e548a74d078a5b4';
/// Why `--contested --before` will not put another "before" in place of the one `file` holds: the refusal it ends on,
/// before any run.
export const keptBefore = (file, readOn = CONTESTED_BEFORE) =>
  `${file} holds a "before" already, the reading of ${readOn} kept as it was read, and the one passed with --before ` +
  'differs from it. No code since that commit can make either, and nothing here can tell a reading of that commit ' +
  'from another count, so the tool does not put one in place of the other. node tools/metrics/identity-tuning.mjs ' +
  '--verify-contested is the check that still holds';

/// One half of the jammed probe, from skein check-identity's output on its cell read on `commit`: each seed's final
/// digest, which names its run, and the count's figures that the gate's rows 1 to 5 read. A half read on code that
/// resolves claims has the claims resolved and their figures too; the "before" was read on code that resolved none.
export function contestedHalf(identity, commit) {
  if (identity.drones !== CONTESTED_PROBE.drones || identity.seeds.length !== SEEDS || !identity.seeds.every((s, k) => s.seed === CONTESTED_PROBE.first + k)) {
    fail(`a half of the jammed probe is not ${CONTESTED_PROBE.drones} drones on ${SEEDS} seeds from ${CONTESTED_PROBE.first}`);
  }
  if ((identity.arm ?? null) !== null) fail('check-identity ran an arm, not the scenario as written');
  const r = identity.resolutions;
  return {
    code_commit: commit,
    vehicles: identity.vehicles,
    ticks: identity.ticks,
    final_digest: identity.seeds.map((s) => s.final_digest),
    ...(r ? { resolutions: r, figure: figure(r.by_rule), figure_by_name: figure(r.by_name), wrong: wrong(r.by_rule) } : {}),
    rows: countRows(identity),
  };
}

/// Rows 1 to 5 of the two halves paired by seed, with no rule: the mean before and after, the mean of before less
/// after, and its standard error as the note defines one.
export function contestedPairs(before, after) {
  return before.rows.map((b, k) => {
    const a = after.rows[k];
    if (a?.row !== b.row || a.by_seed.length !== b.by_seed.length) fail(`row ${b.row} is not in both halves on the same seeds`);
    const d = b.by_seed.map((x, i) => x - a.by_seed[i]);
    return { row: b.row, figure: b.figure, before_mean: b.mean, after_mean: a.mean, mean_before_less_after: mean(d), standard_error: standardError(d) };
  });
}

/// The jammed probe from its two halves: `before` as `contestedHalf` made it on `CONTESTED_BEFORE`, `after` likewise on
/// the code as it stands, at that code's default constants.
export function contestedProbe(before, after, defaults) {
  const { args } = cellCommand(CONTESTED_PROBE);
  return {
    constants: defaults,
    cell: { scenario: CONTESTED_PROBE.scenario, arm: CONTESTED_PROBE.arm, drones: CONTESTED_PROBE.drones, seeds: [CONTESTED_PROBE.first, CONTESTED_PROBE.first + SEEDS - 1], skein_check_identity: args.join(' ') },
    before,
    after,
    paired: contestedPairs(before, after),
  };
}

/// Everything wrong with a jammed probe file that needs no run to find: an empty list for a sound one. Its cell is
/// the probe's; its "before" names the commit before the rule and resolves no claim; its "after" names another, and its
/// counts add up and its figures are theirs; each half has rows 1 to 5 on the cell's twenty seeds, each row's mean its
/// seeds'; and the paired rows are the two halves'.
export function contestedProblems(probe) {
  const found = [];
  const { args } = cellCommand(CONTESTED_PROBE);
  const cell = probe.cell ?? {};
  if (cell.scenario !== CONTESTED_PROBE.scenario || cell.arm !== CONTESTED_PROBE.arm || cell.drones !== CONTESTED_PROBE.drones || cell.seeds?.[0] !== CONTESTED_PROBE.first || cell.seeds?.[1] !== CONTESTED_PROBE.first + SEEDS - 1 || cell.skein_check_identity !== args.join(' ')) return ['the cell is not the jammed probe\'s'];
  if (!KEYS.every((k) => Number.isFinite(probe.constants?.[k]))) return ['the constants are not three numbers'];
  const [before, after] = [probe.before ?? {}, probe.after ?? {}];
  if (before.code_commit !== CONTESTED_BEFORE) found.push(`the before is not a reading of ${CONTESTED_BEFORE}`);
  if (!/^[0-9a-f]{40}$/.test(after.code_commit ?? '') || after.code_commit === before.code_commit) found.push('the after\'s code_commit is not a commit hash of its own');
  if ('resolutions' in before) found.push('the before resolves claims, which the code it names could not');
  const r = after.resolutions;
  if (!r) found.push('the after has no claims resolved');
  else {
    for (const reading of ['by_rule', 'by_name']) {
      if (sumOf(Object.values(r[reading])) + r.claims_not_kept !== r.read) found.push(`${reading} does not add up to the claims read`);
    }
    if (after.figure !== figure(r.by_rule) || after.figure_by_name !== figure(r.by_name) || after.wrong !== wrong(r.by_rule)) found.push('the after\'s figures are not its counts\'');
  }
  for (const [name, half] of [['before', before], ['after', after]]) {
    const rows = half.rows ?? [];
    if (half.final_digest?.length !== SEEDS || !half.final_digest.every((d) => /^[0-9a-f]{64}$/.test(d))) found.push(`the ${name} has not a final digest for each of its ${SEEDS} seeds`);
    if (rows.length !== 5 || !rows.every((row, k) => row.row === k + 1 && row.figure === GATE[k].figure)) found.push(`the ${name} has not rows 1 to 5`);
    else {
      for (const row of rows) {
        if (row.by_seed?.length !== SEEDS || !row.by_seed.every(Number.isFinite)) found.push(`the ${name}'s row ${row.row} has not a figure for each of its ${SEEDS} seeds`);
        else if (row.mean !== mean(row.by_seed)) found.push(`the ${name}'s row ${row.row}'s mean is not its seeds'`);
      }
    }
  }
  if (found.length === 0) {
    if (before.final_digest.some((d, k) => d === after.final_digest[k])) found.push('a seed\'s run is the same in both halves: they are not two behaviours');
    if (JSON.stringify(probe.paired) !== JSON.stringify(contestedPairs(before, after))) found.push('the paired rows are not the two halves\'');
  }
  return found;
}

const sumOf = (xs) => xs.reduce((a, b) => a + b, 0);
/// Stands for a point's cell where a rehearsal row is made again from the figures the file keeps.
const AFTER = {};

/// Everything wrong with a tuning file that needs no run to find: an empty list for a sound one.
/// - Its points are the grid's, in order, each with the two tuning cells.
/// - Each cell's figures are its counts', each point's are its cells', and the choice is the rule's over the points.
/// - Each count adds up: the claims read are those of the eight classes and the claims not kept.
/// - Each rehearsal row's means are its seeds', against the "before" given, and it holds or fails by its rule.
export function problems(tuning, before) {
  const found = [];
  if (!/^[0-9a-f]{40}$/.test(tuning.code_commit ?? '')) found.push('code_commit is not a commit hash');
  const grid = points();
  const all = tuning.points ?? [];
  if (all.length !== grid.length || !all.every((p, k) => samePoint(p, grid[k]))) return [...found, 'the points are not the grid\'s twenty-seven, in order'];
  for (const p of all) {
    const name = `point ${KEYS.map((k) => p[k]).join(', ')}`;
    if (p.cells?.length !== TUNING.length) {
      found.push(`${name} has not the two tuning cells`);
      continue;
    }
    p.cells.forEach((cell, c) => {
      const spec = TUNING[c];
      const at = `${name}, ${spec.drones} drones`;
      if (cell.drones !== spec.drones || cell.seeds?.[0] !== spec.first || cell.seeds?.[1] !== spec.first + SEEDS - 1) return void found.push(`${at}: not that cell`);
      const r = cell.resolutions;
      for (const reading of ['by_rule', 'by_name']) {
        if (sumOf(Object.values(r[reading])) + r.claims_not_kept !== r.read) found.push(`${at}: ${reading} does not add up to the claims read`);
      }
      if (cell.figure !== figure(r.by_rule) || cell.figure_by_name !== figure(r.by_name) || cell.wrong !== wrong(r.by_rule)) found.push(`${at}: its figures are not its counts'`);
      const beforeCell = before.cells[spec.index];
      const rows = cell.rehearsal?.rows ?? [];
      const specs = GATE.filter((g) => spec.custody || g.row <= 5);
      if (rows.length !== specs.length) return void found.push(`${at}: the rehearsal has not rows 1 to ${specs.length}`);
      rows.forEach((row, k) => {
        // The row made again: the figures before from the "before", where the gate reads them, and the figures after
        // from the row's own list.
        const again = gateRow({ ...specs[k], of: (cell, i) => (cell === AFTER ? row.after[i] : specs[k].of(cell, i)) }, beforeCell, AFTER);
        for (const key of ['row', 'rule', 'holds', 'before_mean', 'after_mean', 'mean_before_less_after', 'standard_error']) {
          if (row[key] !== again[key]) found.push(`${at}: rehearsal row ${specs[k].row}'s ${key} is ${row[key]}, and its seeds give ${again[key]}`);
        }
      });
      const holds = rows.filter((row) => row.holds).map((row) => row.row);
      if (JSON.stringify(cell.rehearsal.holds) !== JSON.stringify(holds) || cell.rehearsal.holds.length + cell.rehearsal.fails.length !== rows.length) found.push(`${at}: the rehearsal's lists are not its rows'`);
    });
    if (found.length === 0 && (p.figure !== mean(p.cells.map((c) => c.figure)) || p.figure_by_name !== mean(p.cells.map((c) => c.figure_by_name)) || p.wrong !== sumOf(p.cells.map((c) => c.wrong)))) {
      found.push(`${name}: its figures are not its cells'`);
    }
  }
  if (found.length === 0 && JSON.stringify(tuning.choice) !== JSON.stringify(choose(all))) found.push('the choice is not the rule\'s over these points');
  return found;
}
