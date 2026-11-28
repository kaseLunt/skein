import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { holdersOf } from './scene/holders';
import { type CustodyClass, custodyClass, isStale } from './scene/trackState';
import { LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from './transport/frame';
import type { SimEvent, SimEventKind } from './transport/types';
import { type AlertCause, type AlertLevel, type AlertLog, type Episode, TOAST_GROUP_S, alertLog, alertsAt, annunciations } from './ui/alerts';
import { commsEntries } from './ui/commsAlerts';
import { formatClock } from './ui/format';
import { localText } from './ui/mgrs';
import { numberName } from './ui/trackNames';

/*
 * The alert count (notes §3.3; standards ruling 6; C17). The opt-in run steps the WASM Node build over seeds 1 to 20 of
 * every committed world at full length, as the perf and readability suites are run on request:
 *   bash tools/parity/parity.sh && cd web && ALERTS=1 npx vitest run src/alertCount.test.ts
 * It reads each run's log through the web's own derivation (`alertLog`, `annunciations`), and the queue's comms rows (M2a's
 * contact rows and M2b's degraded-custodian Attention / first-measured-interference Info) from each tick's events and
 * CONTACT and FLEET layers through the queue's own (`commsEntries`, `alertsAt`), so it counts
 * what the queue counts (`queueNow`: the log's entries and `commsExtra`'s rows; the controller's ruling STOP 2 of 11 October,
 * 23:05). It measures ISA-18.2's figures:
 * annunciated entries (Attention and Alert; Info is a log) per 10 minutes, the busiest 10-minute window, the tier split,
 * reopens, how long an entry holds, the red toasts and their busiest two minutes, and how many drops the likely-duplicate
 * rule downgraded that were real losses. ISA's lines GATE the custody worlds, whose fleets take custody as tasked; the
 * patrol worlds are measured and reported apart, a known limit (the controller's ruling of 2 October, 22:40), and so are
 * the contested worlds, whose communication disruption is their design (`CONTESTED_REASONS`: Far Valleys by the controller's ruling of
 * 4 October, 22:00; Cut Off by the owner's of 15 October, once the silence rows were counted; Valley Watch contested
 * by the owner's of 16 October, for observed degradation and a measured region; Stranded, M2c's team cut off by terrain,
 * as Far Valleys is). On every tick
 * it checks that the transition events and the frame's layers agree, read as every view reads them (`trackState.ts`;
 * Review Focus 2). At T+05:10 of Valley Watch seed 1, the five-second test's scene, it records the queue as the operator
 * would find it, nothing acknowledged: the figure the North-star check and the release note quote (OD26; M22). It writes
 * `docs/perf/m1-5/c-alerts.json`, which the measures' tests below check on every `npm test`. About 22 minutes on a loaded
 * desktop (`--reporter=verbose` prints each world's table); `ALERTS_SEEDS=n` runs seeds 1 to n and writes nothing.
 */
const ALERTS = process.env.ALERTS === '1';
const SEEDS = Number(process.env.ALERTS_SEEDS ?? 20);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const REPORT = join(ROOT, 'docs/perf/m1-5/c-alerts.json');
const HZ = 10;
/** T+05:10, the five-second test's scene (OD26): where the queue is measured (M22). */
const T0510 = 3100;
/**
 * ISA-18.2's lines (standards ruling 6), over annunciated entries: at most 2 per 10 minutes on average (the maximum
 * manageable), and a flood past 10 in any 10-minute window.
 */
const ISA = { windowS: 600, manageable: 2, flood: 10 } as const;
/** A likely duplicate's true vehicles are watched this long, s: a real loss when no track holds one again by then. */
const DUPLICATE_WATCH_S = 30;
/** Red toasts twice inside this long, s, ask for the revisit (C17). */
const TOAST_WATCH_S = 120;

/** The worlds whose fleets take custody as tasked (`fleet.policy` custody): the gate holds them to ISA-18.2's lines. */
const CUSTODY_WORLDS = ['valley-watch', 'valley-watch-radio', 'ridge-handoff', 'crossing'] as const;
/** The patrol worlds (`fleet.policy` patrol, its default): measured and reported apart, never gated. */
const PATROL_WORLDS = ['valley-watch-m0', 'test-ridges', 'straight-road'] as const;
/**
 * The contested worlds (`fleet.policy` custody, built to disrupt communications): measured and reported apart, never gated, each
 * for its reason (`CONTESTED_REASONS`).
 */
const CONTESTED_WORLDS = ['cut-off', 'far-valleys', 'valley-watch-contested', 'stranded'] as const;
type World = (typeof CUSTODY_WORLDS)[number] | (typeof PATROL_WORLDS)[number] | (typeof CONTESTED_WORLDS)[number];
/** A world's fleet policy, as its scenario states it: the custody and contested worlds take custody, the patrol worlds patrol. */
const policyOf = (w: string): 'custody' | 'patrol' => ((PATROL_WORLDS as readonly string[]).includes(w) ? 'patrol' : 'custody');

/** Why the patrol worlds are reported, not gated (the controller's ruling of 2 October, 22:40). */
const PATROL_LIMIT =
  'A known limit. A patrol fleet takes no custody, yet the engine asks custody of every track it confirms, so each track ' +
  'enters unheld and opens an Unheld entry 10 s later, held until its number ends. The queue reports that demand ' +
  "truthfully, and it is most of these worlds' rate: past ISA-18.2's manageable mean in all three, and past its flood " +
  'line in Valley Watch (M0) and Test Ridges. The fix, custody demand from tasking (an untasked fleet asks none), is ' +
  "M3's, in the owner-decision batch. The app opens Valley Watch, a custody world; the patrol worlds open by URL only.";

/** Why each contested world is reported, not gated, in the report's `contested.reasons`. */
const CONTESTED_REASONS: Readonly<Record<(typeof CONTESTED_WORLDS)[number], string>> = {
  'valley-watch-contested':
    "Reported, not gated (the owner's ruling of 16 October). The scripted source is active from 300 s to 900 s, " +
    'demonstrating jammed/deaf drones and a measured region. It does not promise a group losing station contact: ' +
    'one-way reports can keep drones heard while the two-way routing graph splits. The complete queue and repeated ' +
    'custody-dependent alarm episodes are reported; the quiet Valley Watch radio arm remains gated.',
  'cut-off':
    "Reported, not gated (the owner's ruling of 15 October). Cut Off's silence is a scripted contingency: its 15 drones, " +
    'D36-D50, are cut off from the team and the station from 300 s to 420 s. Counted as the queue counts, with its comms ' +
    'rows, the cut raises one designed silence alarm a run (silent:42:3298 on every seed), not a nuisance alarm, and ' +
    "counting it takes the world past ISA-18.2's manageable mean. It stands where Far Valleys' mast outage stands. " +
    "Designed suppression, a silent group's alarm suppressing its members' consequential per-track entries, could bring " +
    "it back under the gate: M2c's.",
  'far-valleys':
    "Reported, not gated (the controller's ruling of 4 October, 22:00). Far Valleys' fleet takes custody, but its team " +
    "falls silent for about 460 s before the mast is raised: that silence is the scenario's design, not the steady-state " +
    "operation ISA-18.2's rate lines describe.",
  stranded:
    "Reported, not gated. Stranded's team is cut off from its station by terrain, by design (M2c): 21 to 62 s into the " +
    'run it flies out of the reach of the station, which hears none of it until a drone climbs and the team is heard ' +
    "through it, 8 to 29 s later over 100 seeds (docs/perf/m2c/check-reconnect.json). Those are the station's " +
    'readings: it counts a drone heard for 5 s after its last heartbeat, so the team is out of contact about 5 s ' +
    "longer than they say. No jammer is involved. That silence is the scenario, not the steady-state operation " +
    "ISA-18.2's rate lines describe.",
};

/**
 * Every tick an Attention or Alert entry annunciated by `end`, in order: each entry's `annunciations`, the queue's own rule.
 * Info is a log, never annunciated; a spell over inside its on-delay was never an entry (`void`); one still inside it at
 * `end` is no entry yet.
 */
function annunciatedBy(log: AlertLog, end: number): number[] {
  return log.episodes
    .filter((ep) => !ep.void && ep.level !== 'info')
    .flatMap((ep) => annunciations(ep).filter((t) => t <= end))
    .sort((a, b) => a - b);
}

/** One comms row the queue annunciated: its tier and the tick it annunciated (its onset). */
interface CommsRow {
  level: AlertLevel;
  annunciated: number;
}

/**
 * An empty log, for the queue read with the comms rows alone: made at each reading, never kept, since `alertLog` grows one
 * shared log in place as the log it is given grows (`grow`), and a kept empty one would fill with the next run's.
 */
const noLog = () => alertLog([], HZ);

/**
 * The comms rows' annunciations (contact and degraded-custodian Attention, plus contact-regained and measured-region Info),
 * fed one tick at a time as the run steps. The tick's rows are the queue's own (`commsEntries` over the events and frame's
 * CONTACT and FLEET at the tick, as `commsExtra` reads
 * the landed frame), read through the queue (`alertsAt`), which annunciates an entry from outside the log once, at its
 * onset, and names that annunciation `key@onset` (`ackKey`). Each new `ackKey` is kept in `seen` with its tier and tick. So
 * a row that holds is one annunciation however long it holds; one cleared and raised again under a new onset is annunciated
 * anew, and counted again; one back under the same `ackKey` is the queue's same annunciation (an acknowledgment of it
 * still holds), counted once.
 */
function commsStep(seen: Map<string, CommsRow>, events: SimEvent[], contact: Float32Array, fleet: Float32Array, tick: number, duration: number): void {
  const extra = commsEntries(events, contact, fleet, tick, HZ);
  if (extra.length === 0) return;
  const v = alertsAt({ log: noLog(), tick, duration, acks: new Map(), place: localText, extra });
  for (const e of [...v.active, ...v.earlier]) if (e.cause === 'external' && !seen.has(e.ackKey)) seen.set(e.ackKey, { level: e.level, annunciated: e.annunciated });
}

/** The most of `ticks` inside any window `span` ticks long, [t, t + span), taken in time order: the busiest 10 minutes. */
function busiest(ticks: readonly number[], span: number): number {
  const t = [...ticks].sort((a, b) => a - b);
  let best = 0;
  for (let hi = 0, lo = 0; hi < t.length; hi++) {
    while (t[hi] - t[lo] >= span) lo++;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}

/** `n` annunciations over a run of `ticks` ticks, per 10 minutes: ISA-18.2's rate. */
function per10Min(n: number, ticks: number): number {
  return (n * ISA.windowS * HZ) / ticks;
}

const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

/**
 * The ticks a red toast is raised by `end`, played at 1x with nothing acknowledged (`watchAlertToasts`): a loss more than
 * `TOAST_GROUP_S` after the first loss its toast shows raises a new one, and a nearer one joins it (notes §3.2). A toast
 * shows 8 s at 1x, longer than the grouping, so the toast a loss meets is always the latest raised.
 */
function toastRaises(log: AlertLog, end: number): number[] {
  const group = Math.round(TOAST_GROUP_S * HZ);
  const raised: number[] = [];
  for (const ep of log.lost) if (ep.onset <= end && (raised.length === 0 || ep.onset - raised[raised.length - 1] > group)) raised.push(ep.onset);
  return raised;
}

/** A number's custody and age as the transition events told them (`CustodyShort`, `CustodyMet`, `TrackStale`, `TrackFresh`). */
interface Told {
  cls: CustodyClass;
  stale: boolean;
}

/** A number no transition event has named: held as it asks, and fresh (the engine tells changes only). */
const UNTOLD: Told = { cls: 'met', stale: false };

/** Follow one event into `told`, number by number. */
function follow(told: Map<number, Told>, kind: SimEventKind): void {
  const was = (number: number) => told.get(number) ?? UNTOLD;
  if ('CustodyShort' in kind) told.set(kind.CustodyShort.number, { ...was(kind.CustodyShort.number), cls: kind.CustodyShort.held === 0 ? 'unheld' : 'short' });
  else if ('CustodyMet' in kind) told.set(kind.CustodyMet.number, { ...was(kind.CustodyMet.number), cls: 'met' });
  else if ('TrackStale' in kind) told.set(kind.TrackStale.number, { ...was(kind.TrackStale.number), stale: true });
  else if ('TrackFresh' in kind) told.set(kind.TrackFresh.number, { ...was(kind.TrackFresh.number), stale: false });
}

const toldWords = ({ cls, stale }: Told) => `${cls}, ${stale ? 'stale' : 'fresh'}`;

/**
 * Each operator track whose custody or age, read from the frame as every view reads them (`holdersOf`, `custodyClass`,
 * `isStale`), differs from what the events told: `T009: events short, fresh; frame short, stale` (Review Focus 2).
 */
function disagreements(told: ReadonlyMap<number, Told>, tracks: Float32Array, links: Float32Array): string[] {
  const out: string[] = [];
  for (let o = 0; o + TRACK_STRIDE <= tracks.length; o += TRACK_STRIDE) {
    const number = tracks[o + TRACK.number];
    const frame: Told = { cls: custodyClass(holdersOf(links, tracks[o + TRACK.origin], tracks[o + TRACK.seq]), tracks[o + TRACK.slots]), stale: isStale(tracks[o + TRACK.age]) };
    const said = told.get(number) ?? UNTOLD;
    if (said.cls !== frame.cls || said.stale !== frame.stale) out.push(`${numberName(number)}: events ${toldWords(said)}; frame ${toldWords(frame)}`);
  }
  return out;
}

/**
 * A drop the likely-duplicate rule downgraded to Info (a neighbor within link range, so no red toast): the true vehicles
 * its track last held, and those some track holds again by `DUPLICATE_WATCH_S` after the drop. A real loss when one of them
 * is not: the rule quieted a vehicle the picture no longer had. A track that never held a vehicle lost none. (A dropped
 * track has gone 30 s unmeasured, and the evaluator lets a track hold a vehicle only while fresh, so the frame before the
 * drop names none: the vehicles are the ones it held last.)
 */
interface Downgrade {
  tick: number;
  vehicles: number[];
  reheld: Set<number>;
}

const realLoss = (d: Downgrade) => d.vehicles.some((v) => !d.reheld.has(v));

/**
 * The downgraded-drop watch (C17's fourth flag), fed one tick at a time as the run steps (review m-2). First the likely
 * duplicates dropped at the tick, each by its track (`origin.seq`), take the true vehicles that track last held. Then the
 * tick's holders, each vehicle's track (`vehicleHolders`; null for none), mark the drops' vehicles held again within
 * `DUPLICATE_WATCH_S` of the drop, its own tick included, and become each track's vehicles last held; a track holding
 * nothing keeps the ones it held before.
 */
function downgradeWatch(): { downgrades: Downgrade[]; step(tick: number, dropped: readonly string[], holders: readonly (string | null)[]): void } {
  const lastHeld = new Map<string, number[]>();
  const downgrades: Downgrade[] = [];
  return {
    downgrades,
    step(tick, dropped, holders) {
      for (const track of dropped) downgrades.push({ tick, vehicles: lastHeld.get(track) ?? [], reheld: new Set() });
      const holding = new Map<string, number[]>();
      holders.forEach((key, v) => {
        if (key === null) return;
        holding.set(key, [...(holding.get(key) ?? []), v]);
        for (const d of downgrades) if (tick - d.tick <= DUPLICATE_WATCH_S * HZ && d.vehicles.includes(v)) d.reheld.add(v);
      });
      for (const [key, held] of holding) lastHeld.set(key, held);
    },
  };
}

/** Each true vehicle's holding track in a frame's vehicle layer (`VEHICLE.holderOrigin`, `holderSeq`): `origin.seq`, or null. */
function vehicleHolders(vehicles: Float32Array): (string | null)[] {
  const out: (string | null)[] = [];
  for (let v = 0; (v + 1) * VEHICLE_STRIDE <= vehicles.length; v++) {
    const o = v * VEHICLE_STRIDE;
    out.push(vehicles[o + VEHICLE.holderOrigin] < 0 ? null : `${vehicles[o + VEHICLE.holderOrigin]}.${vehicles[o + VEHICLE.holderSeq]}`);
  }
  return out;
}

/** One run's figures (the report's fields, `LEGEND`). */
interface SeedFigures {
  seed: number;
  annunciated: number;
  per10Min: number;
  busiest10Min: number;
  fromCustody: number;
  fromStale: number;
  fromLost: number;
  fromGuard: number;
  fromComms: number;
  alerts: number;
  attentions: number;
  infos: number;
  reopens: number;
  meanHeldS: number;
  redToasts: number;
  busiestToasts2Min: number;
  downgraded: number;
  downgradedRealLosses: number;
}

/** What the report's fields mean. */
const LEGEND = {
  annunciated:
    "Attention and Alert annunciations: each log entry opening, reopening within 30 s, or falling from short to unheld, and each comms row's onset (a silent group or degraded sole custodian's Attention, once per key@onset)",
  per10Min: 'annunciated per 10 minutes of the run',
  busiest10Min: 'the most annunciated in any 10-minute window [t, t + 10 min)',
  'fromCustody, fromStale, fromLost, fromGuard, fromComms':
    'the annunciations by cause: custody (short or unheld past the on-delay), staleness, losses, guards, comms (a group out of contact 30 s or more, or a degraded sole custodian)',
  'alerts, attentions, infos': "entries by tier, the comms rows among them (a voided spell, over inside the 10 s on-delay, is none; back-in-contact and first-measured-interference rows are Info)",
  reopens: 'annunciations after a log entry first opened: reopens and falls to unheld (a comms row annunciates once)',
  meanHeldS: 'custody and staleness entries: mean seconds from opening to the end of the last span, or the run',
  redToasts: 'red toasts raised at 1x with nothing acknowledged (losses within 5 s of a toast\'s first share it)',
  busiestToasts2Min: 'the most red toasts in any two minutes',
  'downgraded, downgradedRealLosses': 'drops beside a neighbor (likely duplicates, Info), and those whose last-held true vehicles no track held again within 30 s',
  mismatches: 'operator-track ticks where the frame\'s custody or age (as every view reads it) differed from the transition events',
};

/** One world's figures over its seeds. */
interface WorldFigures {
  world: World;
  policy: 'custody' | 'patrol';
  ticks: number;
  annunciated: number;
  meanPer10Min: number;
  busiest10Min: number;
  seedsOverFlood: number;
  downgraded: number;
  downgradedRealLosses: number;
  mismatches: number;
  firstMismatches: string[];
  seeds: SeedFigures[];
}

/**
 * One run's figures from its log, its length, its downgraded drops and the comms rows the queue annunciated (`commsStep`):
 * an Attention or Alert comms row is one annunciation at its onset and one entry of its tier, never reopened.
 */
function seedFigures(seed: number, log: AlertLog, ticks: number, downgrades: readonly Downgrade[], comms: readonly CommsRow[] = []): SeedFigures {
  const entries = log.episodes.filter((ep) => !ep.void && ep.onset <= ticks);
  const loud = entries.filter((ep) => ep.level !== 'info');
  const rows = comms.filter((r) => r.annunciated <= ticks);
  const commsTold = rows.filter((r) => r.level !== 'info').map((r) => r.annunciated);
  const told = [...annunciatedBy(log, ticks), ...commsTold].sort((a, b) => a - b);
  const lasting = loud.filter((ep) => ep.cause === 'custody' || ep.cause === 'stale');
  const heldS = (ep: Episode) => ((ep.spans[ep.spans.length - 1][1] ?? ticks) - ep.onset) / HZ;
  const toasts = toastRaises(log, ticks);
  const tier = (level: AlertLevel) => entries.filter((ep) => ep.level === level).length + rows.filter((r) => r.level === level).length;
  const from = (cause: AlertCause) => annunciatedBy({ ...log, episodes: log.episodes.filter((ep) => ep.cause === cause) }, ticks).length;
  return {
    seed,
    annunciated: told.length,
    per10Min: round(per10Min(told.length, ticks), 3),
    busiest10Min: busiest(told, ISA.windowS * HZ),
    fromCustody: from('custody'),
    fromStale: from('stale'),
    fromLost: from('lost'),
    fromGuard: from('guard'),
    fromComms: commsTold.length,
    alerts: tier('alert'),
    attentions: tier('attention'),
    infos: tier('info'),
    reopens: told.length - loud.length - commsTold.length,
    meanHeldS: lasting.length === 0 ? 0 : round(lasting.reduce((s, ep) => s + heldS(ep), 0) / lasting.length, 1),
    redToasts: toasts.length,
    busiestToasts2Min: busiest(toasts, TOAST_WATCH_S * HZ),
    downgraded: downgrades.length,
    downgradedRealLosses: downgrades.filter(realLoss).length,
  };
}

/** A world's figures from its runs' and the frame disagreements found (their count, and the first few named). */
function worldFigures(name: World, ticks: number, seeds: SeedFigures[], found: { count: number; first: string[] }): WorldFigures {
  const annunciated = seeds.reduce((n, s) => n + s.annunciated, 0);
  return {
    world: name,
    policy: policyOf(name),
    ticks,
    annunciated,
    meanPer10Min: round(per10Min(annunciated, ticks * seeds.length), 3),
    busiest10Min: Math.max(0, ...seeds.map((s) => s.busiest10Min)),
    seedsOverFlood: seeds.filter((s) => s.busiest10Min > ISA.flood).length,
    downgraded: seeds.reduce((n, s) => n + s.downgraded, 0),
    downgradedRealLosses: seeds.reduce((n, s) => n + s.downgradedRealLosses, 0),
    mismatches: found.count,
    firstMismatches: found.first,
    seeds,
  };
}

/**
 * What fails ISA-18.2's lines, over the custody worlds alone (each must be measured): a mean past 2 annunciated per 10
 * minutes over its runs, or more than 10 in any 10-minute window of any run. The patrol and contested worlds are never
 * read here.
 */
function gateFailures(worlds: readonly WorldFigures[]): string[] {
  const out: string[] = [];
  for (const name of CUSTODY_WORLDS) {
    const w = worlds.find((x) => x.world === name);
    if (w === undefined) {
      out.push(`${name}: not measured`);
      continue;
    }
    // In whole annunciations and ticks, so the report's rounded mean never decides a line.
    const runTicks = w.ticks * w.seeds.length;
    if (w.annunciated * ISA.windowS * HZ > ISA.manageable * runTicks) out.push(`${name}: ${per10Min(w.annunciated, runTicks)} annunciated per 10 min on average, past ISA-18.2's manageable ${ISA.manageable}`);
    if (w.busiest10Min > ISA.flood) out.push(`${name}: ${w.busiest10Min} annunciated in one 10-minute window, a flood (more than ${ISA.flood})`);
  }
  return out;
}

/**
 * The queue at `tick` as the operator would find it, nothing acknowledged (`alertsAt`, as the panel reads it): the counted
 * entries (the bell's number), the worst level among them (its ink) and each active entry. "Nothing flagged" holds only
 * when nothing is counted and nothing is listed under Active.
 */
function queueAt(log: AlertLog, tick: number, duration: number) {
  const v = alertsAt({ log, tick, duration, acks: new Map(), place: localText });
  return {
    tick,
    clock: formatClock(tick, HZ),
    counted: v.count,
    worst: v.worst,
    nothingFlagged: v.count === 0 && v.active.length === 0,
    active: v.active.map((e) => ({ name: e.name, cause: e.cause as string, level: e.level, state: e.state as string, message: e.message })),
  };
}
type Queue = ReturnType<typeof queueAt>;

/** The C17 revisit (F25, F26), for the controller and never gated: Valley Watch seed 1's rate, flood and toasts, and its downgrades. */
function revisitOf(vw: WorldFigures) {
  const s1 = vw.seeds[0];
  return {
    isaRate: s1.per10Min > ISA.manageable,
    isaFlood: s1.busiest10Min > ISA.flood,
    toasts: s1.busiestToasts2Min > 1,
    downgrades: vw.downgraded > 0 && vw.downgradedRealLosses / vw.downgraded > 0.2,
  };
}

/**
 * The report: the custody worlds gated, the patrol worlds apart with their known limit, the contested worlds apart with
 * their reason, the revisit and the queue.
 */
function reportOf(worlds: readonly WorldFigures[], queue: (Queue & { world: World; seed: number }) | null) {
  const pick = (names: readonly World[]) => names.flatMap((n) => worlds.filter((w) => w.world === n));
  const vw = worlds.find((w) => w.world === 'valley-watch');
  return {
    standard:
      "ISA-18.2 over annunciated entries (Attention and Alert; Info is a log): each custody world's mean at most 2 per 10 minutes (the maximum manageable) and no 10-minute window of any run past 10 (a flood)",
    seeds: SEEDS,
    legend: LEGEND,
    gated: { worlds: pick(CUSTODY_WORLDS) },
    reported: { knownLimit: PATROL_LIMIT, worlds: pick(PATROL_WORLDS) },
    contested: { reasons: CONTESTED_REASONS, worlds: pick(CONTESTED_WORLDS) },
    revisit: vw === undefined ? null : revisitOf(vw),
    queueAt0510: queue,
    generated: 'bash tools/parity/parity.sh && cd web && ALERTS=1 npx vitest run src/alertCount.test.ts',
  };
}

/** The report as committed: two-space JSON, each run's figures on one line. */
const reportText = (report: ReturnType<typeof reportOf>) =>
  `${JSON.stringify(report, null, 2).replace(/\{\n\s+"seed": [^{}]*?\n\s+\}/g, (m) => m.replace(/\s*\n\s*/g, ' '))}\n`;

/** The Node build's simulation as the run reads it (`crates/skein-wasm/pkg-node`, which `tools/parity/parity.sh` builds). */
interface NodeSim {
  step(): void;
  durationTicks(): bigint;
  drainEventsJson(): string;
  vehicles(): Float32Array;
  operatorTracks(): Float32Array;
  custodyLinks(): Float32Array;
  /** The CONTACT layer, as the worker posts it in each frame (`Frame.contact`). */
  contact(): Float32Array;
  /** The FLEET layer, as the worker posts it in each frame (`Frame.fleet`). */
  fleetPicture(): Float32Array;
  free(): void;
}
type NodeSimClass = new (scenario: string, header: string, heights: Uint8Array, roads: string, seed: bigint) => NodeSim;
type Files = [scenario: string, header: string, heights: Uint8Array, roads: string];

/** World `name`'s files, loaded as `tools/perf/wasm-tick.mjs` loads them. */
function filesOf(name: World): Files {
  const path = join(ROOT, 'scenarios', `${name}.json`);
  const scenarioJson = readFileSync(path, 'utf8');
  const scenario = JSON.parse(scenarioJson) as { terrain: string; roads: string };
  const headerPath = join(dirname(path), scenario.terrain);
  const headerJson = readFileSync(headerPath, 'utf8');
  const heights = new Uint8Array(readFileSync(join(dirname(headerPath), (JSON.parse(headerJson) as { heights: string }).heights)));
  return [scenarioJson, headerJson, heights, readFileSync(join(dirname(path), scenario.roads), 'utf8')];
}

/**
 * One run of world `name` at `seed` to its end: its figures, and at T+05:10 of Valley Watch seed 1 the queue. On every tick
 * the frame's operator tracks are checked against the events (`disagreements`, counted into `found`), and the queue's comms
 * rows are read from the frame (`commsStep`).
 */
function run(Sim: NodeSimClass, files: Files, name: World, seed: number, found: { count: number; first: string[] }): { figures: SeedFigures; queue: Queue | null; ticks: number } {
  const sim = new Sim(...files, BigInt(seed));
  const ticks = Number(sim.durationTicks());
  const events: SimEvent[] = [];
  const told = new Map<number, Told>();
  const watch = downgradeWatch();
  const comms = new Map<string, CommsRow>();
  let queue: Queue | null = null;
  for (let t = 1; t <= ticks; t++) {
    sim.step();
    const fresh = JSON.parse(sim.drainEventsJson()) as SimEvent[];
    const dropped: string[] = [];
    for (const e of fresh) {
      events.push(e);
      follow(told, e.kind);
      if ('TrackDropped' in e.kind && e.kind.TrackDropped.neighbor !== null) dropped.push(`${e.kind.TrackDropped.track.origin}.${e.kind.TrackDropped.track.seq}`);
    }
    watch.step(t, dropped, vehicleHolders(sim.vehicles()));
    commsStep(comms, events, sim.contact(), sim.fleetPicture(), t, ticks);
    if (name === 'valley-watch' && seed === 1 && t === T0510) queue = queueAt(alertLog(events, HZ), T0510, ticks);
    for (const d of disagreements(told, sim.operatorTracks(), sim.custodyLinks())) {
      found.count++;
      if (found.first.length < 10) found.first.push(`seed ${seed} tick ${t} ${d}`);
    }
  }
  const figures = seedFigures(seed, alertLog(events, HZ), ticks, watch.downgrades, [...comms.values()]);
  sim.free();
  return { figures, queue, ticks };
}

// ---------------------------------------------------------------------------------------------------------------------

const ev = (tick: number, kind: SimEventKind): SimEvent => ({ tick, kind });
const id = (seq: number) => ({ origin: 1, seq });
const short = (tick: number, number: number, held: number, slots = 2) => ev(tick, { CustodyShort: { track: id(number), number, held, slots } });
const met = (tick: number, number: number) => ev(tick, { CustodyMet: { track: id(number), number } });
const drop = (tick: number, number: number, neighbor: { number: number; distance_m: number } | null = null) =>
  ev(tick, { TrackDropped: { track: id(number), number, last_measured: { e: 0, n: 0, tick: tick - 300 }, neighbor } });
const regained = (tick: number, drone: number, last: number) => ev(tick, { ContactRegained: { drone, last } });

/**
 * A frame's CONTACT and FLEET layers (`CONTACT_STRIDE`, `FLEET_STRIDE`) from rows `[id, group, age]`, ascending by id as the
 * engine writes them: group 0 is a drone the station hears, any other its display group's label; `age` is the seconds since
 * its newest heartbeat; each drone at (100·id, 100·id).
 */
function commsFrame(rows: [id: number, group: number, age: number][]): { contact: Float32Array; fleet: Float32Array } {
  return {
    contact: new Float32Array(rows.flatMap(([id, group]) => [id, group === 0 ? 0 : 1, 2, -1, -1, 0, group, 0])),
    fleet: new Float32Array(rows.flatMap(([id, , age]) => [id, 100 * id, 100 * id, 300, age])),
  };
}

/** The real event logs `tools/fixtures/alert-logs.mjs` writes from the engine (`--check` says whether they are current). */
const LOGS = JSON.parse(readFileSync(new URL('./ui/fixtures/alert-logs.json', import.meta.url), 'utf8')) as Record<'custody' | 'reopens' | 'onDelay' | 'patrol', { events: SimEvent[] }>;

/** A world's figures as a test needs them: only the fields the gate reads are given. */
const world = (name: World, annunciated: number, busiest10Min: number, ticks = 12_000, seeds = 20): WorldFigures => ({
  world: name,
  policy: policyOf(name),
  ticks,
  annunciated,
  meanPer10Min: per10Min(annunciated, ticks * seeds),
  busiest10Min,
  seedsOverFlood: busiest10Min > ISA.flood ? 1 : 0,
  downgraded: 0,
  downgradedRealLosses: 0,
  mismatches: 0,
  firstMismatches: [],
  seeds: Array.from({ length: seeds }, (_, i) => ({ seed: i + 1 }) as SeedFigures),
});
const allCustody = () => CUSTODY_WORLDS.map((w) => world(w, 0, 0));

describe("the alert count's measures (notes §3.3; ISA-18.2)", () => {
  test('the busiest window counts annunciations in [t, t + 10 min), in any order they come', () => {
    const span = ISA.windowS * HZ;
    expect(busiest([], span)).toBe(0);
    // Half-open: one at 0 and one 10 minutes later lie in two windows; one a tick sooner shares the first.
    expect([busiest([0, 5999], span), busiest([0, 6000], span)]).toEqual([2, 1]);
    // Out of order, as annunciations of different entries interleave: read in time order.
    expect(busiest([5999, 0, 6000], span)).toBe(2);
    expect(busiest([...Array(11).keys()].map((i) => 100 + i * 500), span)).toBe(11);
  });

  test('the rate is annunciations per 10 minutes of the run, whatever its length', () => {
    expect([per10Min(3, 12_000), per10Min(2, 4000), per10Min(0, 6000)]).toEqual([1.5, 3, 0]);
  });

  test('an annunciation is an entry opening, reopening or falling to unheld; never Info, a voided spell or one still inside its on-delay', () => {
    const log = alertLog(
      [
        // T001 short from 0: an entry at 100 (the on-delay), unheld at 150 (re-annunciated), met at 200, short again at
        // 250 (reopened within 30 s), met at 400.
        short(0, 1, 1),
        short(150, 1, 0),
        met(200, 1),
        short(250, 1, 1),
        met(400, 1),
        // T002 short for 5 s: voided, never an entry.
        short(300, 2, 1),
        met(350, 2),
        // A guard (Attention), a loss (Alert) and a likely duplicate (Info, a log).
        ev(500, { ClearanceGuard: { drone: 4 } }),
        drop(600, 3),
        drop(700, 5, { number: 6, distance_m: 40 }),
        // T007 unheld 10 s before the run's end opens at it; T008, 5 s before, is still inside its on-delay.
        short(900, 7, 0),
        short(950, 8, 0),
      ],
      HZ,
    );
    expect(annunciatedBy(log, 1000)).toEqual([100, 150, 250, 500, 600, 1000]);
    expect(annunciatedBy(log, 999)).toEqual([100, 150, 250, 500, 600]);
    // The queue counts by the same rule: T001's entry opened three times by 400 (`×3`).
    const view = alertsAt({ log, tick: 400, duration: 1000, acks: new Map(), place: localText });
    expect([...view.active, ...view.earlier].find((e) => e.key === 'custody:1:0')?.count).toBe(3);
  });

  test("on the engine's own logs: a custody world's none, a chattering staleness's one and a custody spell's beside it, a patrol world's flood", () => {
    // Valley Watch seed 1, T013, T014 and T016 from 2,200 to 3,315: every spell voided, short of custody or stale.
    expect(annunciatedBy(alertLog(LOGS.custody.events, HZ), 3315)).toEqual([]);
    // Valley Watch seed 5, T009 from 1,779 to 2,348: two stale spells voided, the third annunciated 10 s on, at 2,292. Its
    // custody, unheld from 2,247 to 2,348 under the station's links, lasts one tick longer than the on-delay and is
    // annunciated on that tick, 2,347; its shorter spells are voided.
    expect(annunciatedBy(alertLog(LOGS.reopens.events, HZ), 2348)).toEqual([2292, 2347]);
    // Valley Watch seed 3, T012 from 4,023 to 4,360: its staleness annunciated at 4,299, alone. Its custody, unheld from
    // 4,260 to 4,360, lasts exactly the on-delay and is voided, as its shorter spells are: one cleared on its onset was
    // never an entry, since a span is half-open, [on, off), so a condition gone on the onset tick never held there
    // (`clear`).
    expect(annunciatedBy(alertLog(LOGS.onDelay.events, HZ), 4360)).toEqual([4299]);
    // Test Ridges seed 1, a patrol world's whole run: 12 in its one 10 minutes, past the flood line (13 in Task 6's n-3,
    // before T002's staleness of exactly 10 s fell inside the on-delay).
    const patrol = annunciatedBy(alertLog(LOGS.patrol.events, HZ), 6000);
    expect([patrol.length, busiest(patrol, ISA.windowS * HZ), per10Min(patrol.length, 6000)]).toEqual([12, 12, 12]);
  });

  test('a red toast is raised for a loss more than 5 s after the first loss its toast shows', () => {
    const log = alertLog(
      [drop(10, 1), drop(50, 2), drop(60, 3), drop(100, 4), drop(160, 9, { number: 4, distance_m: 30 }), drop(200, 5), drop(240, 6), drop(280, 7), ev(300, { ClearanceGuard: { drone: 2 } })],
      HZ,
    );
    // 10 opens a toast that 50 and 60 join; 100 is 9 s after 10, so a new one; 200 a new one that 240 joins, and 280, 8 s
    // after 200 though 4 s after 240, a new one. A likely duplicate (160) or a guard raises none.
    expect(toastRaises(log, 1000)).toEqual([10, 100, 200, 280]);
    expect(toastRaises(log, 199)).toEqual([10, 100]);
    expect(TOAST_GROUP_S).toBe(5);
  });

  test('a likely duplicate is a real loss when a vehicle its track last held is held by no track within 30 s of the drop (C17; review m-2)', () => {
    /** Track 1.7, after holding `before` at ticks 1, 2, …, drops beside a neighbor at 10; then `after`'s holders at their ticks. */
    const watched = (before: (string | null)[][], after: [number, (string | null)[]][]) => {
      const w = downgradeWatch();
      before.forEach((holders, i) => w.step(1 + i, [], holders));
      w.step(10, ['1.7'], [null, null]);
      for (const [tick, holders] of after) w.step(tick, [], holders);
      return w.downgrades.map((d) => [d.tick, d.vehicles, [...d.reheld], realLoss(d)]);
    };
    // Its vehicle held again by no track: a real loss.
    expect(watched([['1.7', null]], [[200, [null, null]]])).toEqual([[10, [0], [], true]]);
    // Held again by track 2.3 exactly 30 s after the drop: none; 30.1 s after: a real loss.
    expect(watched([['1.7', null]], [[310, ['2.3', null]]])).toEqual([[10, [0], [0], false]]);
    expect(watched([['1.7', null]], [[311, ['2.3', null]]])).toEqual([[10, [0], [], true]]);
    // A track that held nothing lost nothing.
    expect(watched([[null, null]], [[20, ['2.3', null]]])).toEqual([[10, [], [], false]]);
    // The vehicles it held last (0 and 1; holding nothing at tick 3 forgets neither): one held again, one not, a real loss.
    expect(watched([['1.7', null], ['1.7', '1.7'], [null, null]], [[20, [null, '2.3']]])).toEqual([[10, [0, 1], [1], true]]);
    // The frame's vehicle layer read as holders: vehicle 0 held by track 1.7, vehicle 1 by none.
    const vehicles = new Float32Array(2 * VEHICLE_STRIDE);
    [vehicles[VEHICLE.holderOrigin], vehicles[VEHICLE.holderSeq], vehicles[VEHICLE_STRIDE + VEHICLE.holderOrigin]] = [1, 7, -1];
    expect(vehicleHolders(vehicles)).toEqual(['1.7', null]);
  });

  test("a run's figures: annunciations by cause and tier, reopens, how long entries hold, toasts and downgrades (review m-3)", () => {
    // T001 short from 0 (an entry at 100), unheld at 150, met at 200, short again at 250 (reopened), met at 400; a likely
    // duplicate, Info.
    const custody = alertLog([short(0, 1, 1), short(150, 1, 0), met(200, 1), short(250, 1, 1), met(400, 1), drop(700, 5, { number: 6, distance_m: 40 })], HZ);
    const f = seedFigures(1, custody, 1000, []);
    expect([f.annunciated, f.fromCustody, f.attentions, f.infos, f.reopens]).toEqual([3, 3, 1, 1, 2]);
    // Every cause: that custody entry (held 30 s from its onset), T002 stale from 300 to 500 (an entry from 400, held 10 s),
    // a guard at 600, a loss at 650 and the likely duplicate, whose one true vehicle no track held again.
    const all = alertLog(
      [
        short(0, 1, 1),
        short(150, 1, 0),
        met(200, 1),
        short(250, 1, 1),
        ev(300, { TrackStale: { track: id(2), number: 2 } }),
        met(400, 1),
        ev(500, { TrackFresh: { track: id(2), number: 2 } }),
        ev(600, { ClearanceGuard: { drone: 4 } }),
        drop(650, 3),
        drop(700, 5, { number: 6, distance_m: 40 }),
      ],
      HZ,
    );
    expect(seedFigures(1, all, 1000, [{ tick: 700, vehicles: [3], reheld: new Set() }])).toEqual({
      seed: 1,
      annunciated: 6,
      per10Min: 36,
      busiest10Min: 6,
      fromCustody: 3,
      fromStale: 1,
      fromLost: 1,
      fromGuard: 1,
      fromComms: 0,
      alerts: 1,
      attentions: 3,
      infos: 1,
      reopens: 2,
      meanHeldS: 20,
      redToasts: 1,
      busiestToasts2Min: 1,
      downgraded: 1,
      downgradedRealLosses: 1,
    });
  });

  test("the comms rows are counted as the queue annunciates them: once per key@onset while one holds, again under a new onset, once when the same key@onset is read again (STOP 2)", () => {
    const seen = new Map<string, CommsRow>();
    const step = (tick: number, rows: [id: number, group: number, age: number][], events: SimEvent[] = []) => {
      const f = commsFrame(rows);
      commsStep(seen, events, f.contact, f.fleet, tick, 12_000);
    };
    // Nobody silent: no row.
    step(3400, [[2, 0, 0.1], [3, 0, 0.1]]);
    expect(seen.size).toBe(0);
    // D2 and D3 silent in group 2, the newest heartbeat (D3's) 30 s old at 3,480: one row, annunciated at its onset, however
    // long it holds.
    for (let t = 3480; t <= 3600; t += 10) step(t, [[2, 2, (t - 3080) / 10], [3, 2, (t - 3180) / 10]]);
    expect([...seen]).toEqual([['silent:3:3480@3480', { level: 'attention', annunciated: 3480 }]]);
    // Both heard at 3,610: the row clears, and the back-in-contact row (Info, a log) is kept by its own key.
    const back = [regained(3610, 2, 3300), regained(3610, 3, 3290)];
    step(3610, [[2, 0, 0.1], [3, 0, 0.1]], back);
    // Silent again, 30 s on from new heartbeats at 3,910, under the same anchor, D3: a new onset, which the queue
    // annunciates anew, counted again.
    step(3910, [[2, 2, 30.5], [3, 2, 30]], back);
    // The same key@onset read again after a tick whose frame named no row (both heard at 3,920, silent again by 3,930 with
    // the same heartbeats): the queue's same annunciation, whose acknowledgment would still hold, so not counted again.
    step(3920, [[2, 0, 31.5], [3, 0, 31]], back);
    step(3930, [[2, 2, 32.5], [3, 2, 32]], back);
    expect([...seen]).toEqual([
      ['silent:3:3480@3480', { level: 'attention', annunciated: 3480 }],
      ['regained:2:3610@3610', { level: 'info', annunciated: 3610 }],
      ['silent:3:3910@3910', { level: 'attention', annunciated: 3910 }],
    ]);
    // Counted with the log's: T001's custody entry at 100, and the two Attention rows, one entry each, never a reopen; the
    // Info row an entry of its tier, never annunciated. All three inside one 10-minute window.
    const f = seedFigures(1, alertLog([short(0, 1, 1)], HZ), 12_000, [], [...seen.values()]);
    expect([f.annunciated, f.busiest10Min, f.fromCustody, f.fromComms, f.attentions, f.infos, f.reopens]).toEqual([3, 3, 1, 2, 3, 1, 0]);
    // A row annunciated after the run's end is no annunciation of it.
    expect(seedFigures(1, noLog(), 3900, [], [...seen.values()]).annunciated).toBe(1);
  });

  test("ISA-18.2's lines gate the custody worlds alone, each of them, and the patrol and contested worlds never", () => {
    expect(gateFailures(allCustody())).toEqual([]);
    // At the lines: a mean of 2 per 10 minutes (40 in Crossing's 20 runs of 10 minutes) and 10 in the busiest window pass.
    const at = allCustody().map((w) => (w.world === 'crossing' ? world('crossing', 40, 10, 6000) : w));
    expect([at.find((w) => w.world === 'crossing')!.meanPer10Min, gateFailures(at)]).toEqual([2, []]);
    // Past them: one more annunciation in 20 runs, or 11 in one window.
    expect(gateFailures(allCustody().map((w) => (w.world === 'crossing' ? world('crossing', 41, 10, 6000) : w)))).toEqual([
      "crossing: 2.05 annunciated per 10 min on average, past ISA-18.2's manageable 2",
    ]);
    expect(gateFailures(allCustody().map((w) => (w.world === 'valley-watch-radio' ? world('valley-watch-radio', 0, 11) : w)))).toEqual([
      'valley-watch-radio: 11 annunciated in one 10-minute window, a flood (more than 10)',
    ]);
    // A patrol world's flood is reported, never gated (Valley Watch (M0) annunciates about 20 in each 10 minutes).
    expect(gateFailures([...allCustody(), world('valley-watch-m0', 740, 20), world('test-ridges', 260, 13, 6000)])).toEqual([]);
    // So is a contested world's, whatever its rate: Cut Off's 59 annunciations in 20 runs of 7,200 ticks (2.458 per 10
    // minutes, its silence rows counted) among them, the owner's ruling of 15 October.
    expect(gateFailures([...allCustody(), world('cut-off', 59, 5, 7200), world('far-valleys', 200, 15, 9600)])).toEqual([]);
    expect(CUSTODY_WORLDS as readonly string[]).not.toContain('cut-off');
    // A custody world left unmeasured fails: the gate never passes by omission.
    expect(gateFailures(allCustody().filter((w) => w.world !== 'ridge-handoff'))).toEqual(['ridge-handoff: not measured']);
  });

  test('every committed world is in exactly one list: gated as a custody world, or reported apart as a patrol or contested world', () => {
    const dir = join(ROOT, 'scenarios');
    const policies = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => [f.slice(0, -5), (JSON.parse(readFileSync(join(dir, f), 'utf8')) as { fleet: { policy?: string } }).fleet.policy ?? 'patrol']);
    const lists: [string, readonly string[]][] = [
      ['custody', CUSTODY_WORLDS],
      ['patrol', PATROL_WORLDS],
      ['contested', CONTESTED_WORLDS],
    ];
    // Each world in one list, and that list's policy its fleet's (the custody and contested worlds take custody).
    for (const [w, policy] of policies) {
      expect(lists.filter(([, names]) => names.includes(w)).map(([list]) => list), w).toHaveLength(1);
      expect(policyOf(w), w).toBe(policy);
    }
    // No list names a world that is not committed.
    expect(lists.reduce((n, [, names]) => n + names.length, 0)).toBe(policies.length);
  });

  test('the events told and the frame agree, custody and age read as every view reads them; any difference is named', () => {
    const told = new Map<number, Told>();
    for (const k of [short(1, 7, 0), short(2, 8, 1), met(3, 9), ev(4, { TrackStale: { track: id(9), number: 9 } }), short(5, 9, 1)]) follow(told, k.kind);
    expect([...told]).toEqual([
      [7, { cls: 'unheld', stale: false }],
      [8, { cls: 'short', stale: false }],
      [9, { cls: 'short', stale: true }],
    ]);
    follow(told, ev(6, { TrackFresh: { track: id(9), number: 9 } }).kind);
    follow(told, met(7, 8).kind);
    expect([told.get(8), told.get(9)]).toEqual([
      { cls: 'met', stale: false },
      { cls: 'short', stale: false },
    ]);
    // A frame: T007 (1.7) linked by nobody; T008 (1.8) held by D3, 1 slot; T009 (1.9) held by D4 of 2 slots, 100 ticks
    // since its last measurement (the frame's ages are whole ticks, as f32 seconds).
    const tracks = new Float32Array(3 * TRACK_STRIDE);
    for (const [i, n, slots, age] of [
      [0, 7, 1, 0],
      [1, 8, 1, 9.9],
      [2, 9, 2, 10],
    ]) {
      const o = i * TRACK_STRIDE;
      [tracks[o + TRACK.origin], tracks[o + TRACK.seq], tracks[o + TRACK.number], tracks[o + TRACK.slots], tracks[o + TRACK.age]] = [1, n, n, slots, age];
    }
    const links = new Float32Array(2 * LINK_STRIDE);
    links.set([3, 1, 8, 0, 4, 1, 9, 0]);
    // T009 is stale at 10 s (`isStale`; T008 at 9.9 s is not): the events have not said so.
    expect(disagreements(told, tracks, links)).toEqual(['T009: events short, fresh; frame short, stale']);
    follow(told, ev(8, { TrackStale: { track: id(9), number: 9 } }).kind);
    expect(disagreements(told, tracks, links)).toEqual([]);
    // A number no event named is taken as held and fresh; a custody difference is named too.
    follow(told, short(9, 8, 0, 1).kind);
    expect(disagreements(told, tracks, links)).toEqual(['T008: events unheld, fresh; frame met, fresh']);
    expect(disagreements(new Map(), tracks, links)).toEqual(['T007: events met, fresh; frame unheld, fresh', 'T009: events met, fresh; frame short, stale']);
  });

  test('the queue is read at T+05:10 with nothing acknowledged, and says what it holds', () => {
    expect(formatClock(T0510, HZ)).toBe('T+05:10');
    // On the engine's log of T012 (Valley Watch seed 3) at 4,330: its staleness, open since 4,299, unacknowledged.
    const oneEntry = alertLog(LOGS.onDelay.events, HZ);
    expect(queueAt(oneEntry, 4330, 12_000)).toEqual({
      tick: 4330,
      clock: 'T+07:13',
      counted: 1,
      worst: 'attention',
      nothingFlagged: false,
      active: [{ name: 'T012', cause: 'stale', level: 'attention', state: 'active', message: 'not measured for 0:23' }],
    });
    // At 4,430 its one entry has cleared: nothing counted, the bell at none, yet it is listed under Active, so not
    // "nothing flagged".
    expect(queueAt(oneEntry, 4430, 12_000)).toEqual({
      tick: 4430,
      clock: 'T+07:23',
      counted: 0,
      worst: null,
      nothingFlagged: false,
      active: [{ name: 'T012', cause: 'stale', level: 'attention', state: 'cleared', message: 'not measured for 0:26' }],
    });
    // Inside Valley Watch seed 1's stale spell of T016's (2,609 to 2,630), 1.1 s into it at 2,620 and so inside the
    // on-delay, and before it: nothing flagged.
    for (const tick of [2500, 2620]) expect(queueAt(alertLog(LOGS.custody.events, HZ), tick, 12_000)).toMatchObject({ counted: 0, worst: null, nothingFlagged: true, active: [] });
  });

  test.skipIf(!existsSync(REPORT))("the committed report holds the gate's figures, the patrol and contested worlds apart, and the queue at T+05:10", () => {
    const report = JSON.parse(readFileSync(REPORT, 'utf8')) as {
      seeds: number;
      gated: { worlds: WorldFigures[] };
      reported: { knownLimit: string; worlds: WorldFigures[] };
      contested: { reasons: Record<string, string>; worlds: WorldFigures[] };
      revisit: Record<string, boolean>;
      queueAt0510: { world: string; seed: number } & ReturnType<typeof queueAt>;
    };
    const all = [...report.gated.worlds, ...report.reported.worlds, ...report.contested.worlds];
    const names = (worlds: WorldFigures[]) => worlds.map((w) => w.world);
    expect([report.seeds, names(report.gated.worlds), names(report.reported.worlds), names(report.contested.worlds)]).toEqual([20, [...CUSTODY_WORLDS], [...PATROL_WORLDS], [...CONTESTED_WORLDS]]);
    expect([report.reported.knownLimit, report.contested.reasons]).toEqual([PATROL_LIMIT, CONTESTED_REASONS]);
    // Each world's figures follow from its runs' (a figure edited by hand fails here), and no run's frames disagreed.
    for (const w of all) {
      const seeds = w.seeds;
      expect([w.policy, seeds.map((s) => s.seed), w.mismatches], w.world).toEqual([policyOf(w.world), [...Array(20).keys()].map((i) => i + 1), 0]);
      expect([w.annunciated, w.busiest10Min, w.seedsOverFlood], w.world).toEqual([
        seeds.reduce((n, s) => n + s.annunciated, 0),
        Math.max(...seeds.map((s) => s.busiest10Min)),
        seeds.filter((s) => s.busiest10Min > ISA.flood).length,
      ]);
      // Rounded as the report rounds them: a rate exactly halfway, as Far Valleys' 3.1875, is written 3.188, outside a
      // closeness of 0.0005.
      expect(w.meanPer10Min, w.world).toBe(round(per10Min(w.annunciated, w.ticks * 20), 3));
      for (const s of seeds) {
        expect(s.per10Min, `${w.world} seed ${s.seed}`).toBe(round(per10Min(s.annunciated, w.ticks), 3));
        // Each annunciation has one cause, the comms rows' among them, and each past an entry's first is a reopen or a fall
        // to unheld (review m-3).
        expect([s.fromCustody + s.fromStale + s.fromLost + s.fromGuard + s.fromComms, s.reopens], `${w.world} seed ${s.seed}`).toEqual([s.annunciated, s.annunciated - s.alerts - s.attentions]);
      }
    }
    expect(gateFailures(all)).toEqual([]);
    // The C17 flags read Valley Watch seed 1 and its 20 runs' downgrades.
    const vw = report.gated.worlds[0];
    const s1 = vw.seeds[0];
    expect(report.revisit).toEqual({
      isaRate: s1.per10Min > ISA.manageable,
      isaFlood: s1.busiest10Min > ISA.flood,
      toasts: s1.busiestToasts2Min > 1,
      downgrades: vw.downgraded > 0 && vw.downgradedRealLosses / vw.downgraded > 0.2,
    });
    expect([report.queueAt0510.world, report.queueAt0510.seed, report.queueAt0510.tick, report.queueAt0510.clock]).toEqual(['valley-watch', 1, T0510, 'T+05:10']);
    expect(report.queueAt0510.nothingFlagged).toBe(report.queueAt0510.counted === 0 && report.queueAt0510.active.length === 0);
  });
});

describe.skipIf(!ALERTS)(`the alert count over seeds 1 to ${SEEDS} of every world at full length (notes §3.3; ISA-18.2)`, () => {
  const require = createRequire(import.meta.url);
  const measured: WorldFigures[] = [];
  let queue: (Queue & { world: World; seed: number }) | null = null;

  for (const name of [...CUSTODY_WORLDS, ...PATROL_WORLDS, ...CONTESTED_WORLDS]) {
    test(`${name}: ISA-18.2's figures per seed; the events agree with the frames on every tick`, { timeout: 3_600_000 }, () => {
      const { WasmSim } = require(join(ROOT, 'crates/skein-wasm/pkg-node/skein_wasm.js')) as { WasmSim: NodeSimClass };
      const files = filesOf(name);
      const found = { count: 0, first: [] as string[] };
      const seeds: SeedFigures[] = [];
      let ticks = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const r = run(WasmSim, files, name, seed, found);
        seeds.push(r.figures);
        if (r.queue !== null) queue = { world: name, seed, ...r.queue };
        ticks = r.ticks;
      }
      const w = worldFigures(name, ticks, seeds, found);
      measured.push(w);
      console.log(`${name} (${w.policy}): ${w.meanPer10Min} annunciated per 10 min, busiest window ${w.busiest10Min}, ${w.seedsOverFlood} of ${SEEDS} runs over ${ISA.flood}; frame disagreements ${w.mismatches}`);
      console.table(seeds.map((s) => ({ seed: s.seed, per10Min: s.per10Min, busiest: s.busiest10Min, custody: s.fromCustody, stale: s.fromStale, lost: s.fromLost, guard: s.fromGuard, comms: s.fromComms, alert: s.alerts, attention: s.attentions, info: s.infos, reopens: s.reopens, heldS: s.meanHeldS, toasts: s.redToasts, downgraded: `${s.downgradedRealLosses}/${s.downgraded}` })));
      expect([w.mismatches, w.firstMismatches]).toEqual([0, []]);
    });
  }

  test("the custody worlds within ISA-18.2's lines, the patrol and contested worlds reported apart, the queue at T+05:10; the report written", () => {
    const report = reportOf(measured, queue);
    // A shorter run (`ALERTS_SEEDS`) is printed, never committed.
    if (SEEDS === 20) writeFileSync(REPORT, reportText(report));
    console.log('revisit F25/F26 (C17):', JSON.stringify(report.revisit));
    console.log('the queue at T+05:10, Valley Watch seed 1:', JSON.stringify(queue));
    console.log('the gate:', JSON.stringify(gateFailures(measured)));
    expect(gateFailures(measured)).toEqual([]);
  });
});
