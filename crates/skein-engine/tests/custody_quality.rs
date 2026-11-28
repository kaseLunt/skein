//! Custody quality on Valley Watch (M1), seeds 1–3 at full length: reported, not gated. The
//! release and study notes' honest limits cite what it prints:
//!
//! - (a) duplicate custody: stretches in which two drones hold slot 0 of tracks on the same true
//!   vehicle. Each custodian's held track is mapped to the nearest true vehicle within
//!   `DUPLICATE_MATCH_M`; drones handing over are left out, since make-before-break overlaps on
//!   purpose. Every duplicate vehicle-tick is classified by how the custodians' identities
//!   relate: one identity (two holders of one slot); or distinct identities where another
//!   custodian's track under the first custodian's identity lies more than `DUPLICATE_MATCH_M`
//!   from the vehicle (a cross-node identity collision: one identity names different tracks at
//!   different nodes), or where that custodian has no track under it, or where its track under
//!   it is on this vehicle too. This is M1b's measure, and it reads slot 0 alone. The M2 spec's (§13) takes every slot
//!   index, a vehicle being duplicated when two of its custodians share one, and is the evaluator's
//!   (`Evaluation::identity`): this test makes that count again beside its own and holds the evaluator to it.
//! - (b) what decision records hold: the number of `alternatives` at each drone's allocation round,
//!   by activity, and how many searcher rounds include a `Hold` option.
//! - (c) custody links, the station's (M2 §9; departure 5 retired). Wrong links: link-ticks whose
//!   drone's last-heard held slot does not name the linked operator track (no slot, or the track,
//!   moved back to the report's tick by its own velocity as the station matches it, lies more than
//!   `LINK_MATCH_M` from the slot the drone's last heartbeat reported); the only gated figure, it
//!   must be 0. It re-implements `held_track_at`'s own gate (the track moved back by its velocity,
//!   within `LINK_MATCH_M`), so it is 0 by construction unless that copy drifts from the code: a
//!   consistency check of the match, not evidence that a link names the right vehicle (Step 6
//!   autonomy review m-3). Links to drones the station does not hear: counted on their own,
//!   reported (0 by construction). Neighbouring-vehicle links, the figure measured against truth:
//!   link-ticks whose operator track's nearest true vehicle now is not the true vehicle nearest the
//!   slot the drone's last heartbeat reported, at that report's tick, so the link joins a
//!   neighbouring vehicle, and how many of them fall while the two vehicles lie within
//!   `CLOSE_PAIR_M` of each other; reported, not gated.
//!
//! Like the evaluator, it reads truth and feeds nothing back. Three full Valley Watch runs take
//! about 40 s in release and far longer in the default debug build, so it is ignored by default.
//! Run it with:
//!
//! ```text
//! cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture
//! ```

use skein_autonomy::Duty;
use skein_autonomy::station::Contact;
use skein_engine::evaluator::EpisodeSummary;
use skein_engine::frame::{LINK_MATCH_M, LINK_STRIDE};
use skein_engine::scenario::{Scenario, ScenarioBundle};
use skein_engine::sim::Sim;
use skein_engine::{DT, vehicles};
use skein_model::geom::Vec2;
use skein_model::msg::{NodeId, TrackId};
use skein_model::params::TrackingParams;
use skein_model::terrain::TerrainHeader;
use skein_model::view::{Activity, Alternative};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

/// A custodian's held track counts as on a vehicle when it lies within this distance of it, m.
const DUPLICATE_MATCH_M: f64 = 50.0;
/// Two true vehicles count as close when they lie within this distance of each other, m.
const CLOSE_PAIR_M: f64 = 50.0;
/// Duplicate custody episodes longer than this many ticks (30 s) are reported on their own.
const LONG_EPISODE_TICKS: u64 = 300;
/// How a duplicate vehicle-tick's custodians' identities relate, in order of precedence.
const CLASSES: [&str; 4] = [
    "one identity",
    "identity elsewhere at another custodian",
    "identity unknown to another custodian",
    "identity on this vehicle at both",
];

fn valley_watch() -> ScenarioBundle {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios");
    let read =
        |p: &Path| std::fs::read_to_string(p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
    let scenario_json = read(&dir.join("valley-watch.json"));
    let scenario = Scenario::from_json(&scenario_json).expect("valley-watch.json parses");
    let header_path = dir.join(&scenario.terrain);
    let header_json = read(&header_path);
    let header: TerrainHeader = serde_json::from_str(&header_json).expect("terrain header parses");
    let heights_path = header_path
        .parent()
        .expect("a tile directory")
        .join(&header.heights);
    let heights =
        std::fs::read(&heights_path).unwrap_or_else(|e| panic!("{}: {e}", heights_path.display()));
    let roads_json = read(&dir.join(&scenario.roads));
    ScenarioBundle::from_parts(&scenario_json, &header_json, &heights, &roads_json)
        .expect("Valley Watch loads")
}

/// One duplicate custody episode: its length and its vehicle-ticks by class.
#[derive(Clone, Copy, Default)]
struct Episode {
    ticks: u64,
    by_class: [u64; 4],
}

#[derive(Default)]
struct Quality {
    ticks: u64,
    /// (a) Every duplicate custody episode, per vehicle, in end order.
    episodes: Vec<Episode>,
    /// (a) The same over every slot index (M2 spec §13): the length of each episode in which two custodians of one
    /// vehicle share a slot index.
    every_index: Vec<u64>,
    /// (b) Allocation rounds by activity (0 custody, 1 handover, 2 search) and number of
    /// alternatives.
    alternatives: [BTreeMap<usize, u64>; 3],
    searcher_rounds_with_hold: u64,
    /// (c) Custody links drawn, those whose drone's last-heard held slot does not name the linked
    /// track, those to drones the station does not hear, and those whose operator track's nearest
    /// true vehicle differs from the reported slot's, in all and while the two vehicles are close.
    link_ticks: u64,
    wrong_links: u64,
    silent_links: u64,
    neighbour_links: u64,
    close_neighbour_links: u64,
}

/// The true vehicle nearest `p` and its distance, ties to the lower index.
fn nearest_vehicle(truth: &[Vec2], p: Vec2) -> Option<(usize, f64)> {
    truth
        .iter()
        .enumerate()
        .map(|(k, g)| (k, (*g - p).norm()))
        .min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)))
}

/// The class of a vehicle-tick at `vehicle` held by `holders` (drone, identity), two or more.
fn classify(sim: &Sim, vehicle: Vec2, holders: &[(NodeId, TrackId)]) -> usize {
    let mut class = CLASSES.len() - 1;
    for &(a, id) in holders {
        for &(b, other) in holders {
            if a == b {
                continue;
            }
            let c = if id == other {
                0
            } else {
                let brain = sim.drone(b).and_then(|d| d.brain.custody());
                match brain.and_then(|x| x.perception().track(id)) {
                    Some(t) if (t.est.pos() - vehicle).norm() > DUPLICATE_MATCH_M => 1,
                    Some(_) => 3,
                    None => 2,
                }
            };
            class = class.min(c);
        }
    }
    class
}

/// `seed`'s run, measured, and the evaluator's own count of its duplicate custody.
fn measure(bundle: &Arc<ScenarioBundle>, seed: u64) -> (Quality, EpisodeSummary) {
    let b = bundle.as_ref();
    let mut sim = Sim::new(Arc::clone(bundle), seed);
    let round = TrackingParams::ticks(b.scenario.custody.round_period_s, DT);
    let mut q = Quality::default();
    let mut open = vec![Episode::default(); sim.vehicles().len()];
    let mut open_every_index = vec![0u64; sim.vehicles().len()];
    let mut links = Vec::new();
    // Each tick's true vehicle positions, by tick (index 0 before the first step): a heartbeat's slot is compared with
    // truth at its report's tick (review m-1).
    let mut truth_at: Vec<Vec<Vec2>> = vec![Vec::new()];
    for _ in 0..sim.duration_ticks() {
        sim.step();
        let t = sim.tick();
        q.ticks += 1;

        // (a) Slot-0 custodians per true vehicle.
        let truth: Vec<Vec2> = sim
            .vehicles()
            .iter()
            .map(|v| vehicles::pose(v, &b.roads, &b.terrain).0.horiz())
            .collect();
        let mut holders: Vec<Vec<(NodeId, TrackId)>> = vec![Vec::new(); truth.len()];
        // Every custodian's slot index, per true vehicle.
        let mut indices: Vec<Vec<u8>> = vec![Vec::new(); truth.len()];
        for d in sim.drones() {
            let Some(brain) = d.brain.custody() else {
                continue;
            };
            let Duty::Custody { slot, .. } = brain.duty() else {
                continue;
            };
            let Some(track) = brain.perception().track(slot.track) else {
                continue;
            };
            if let Some((k, gap)) = nearest_vehicle(&truth, track.est.pos())
                && gap <= DUPLICATE_MATCH_M
            {
                indices[k].push(slot.index);
                if slot.index == 0 {
                    holders[k].push((d.id, slot.track));
                }
            }
        }
        for (k, on) in indices.iter().enumerate() {
            if (0..on.len()).any(|i| on[..i].contains(&on[i])) {
                open_every_index[k] += 1;
            } else if open_every_index[k] > 0 {
                q.every_index.push(std::mem::take(&mut open_every_index[k]));
            }
        }
        for (k, h) in holders.iter().enumerate() {
            if h.len() > 1 {
                open[k].ticks += 1;
                open[k].by_class[classify(&sim, truth[k], h)] += 1;
            } else if open[k].ticks > 0 {
                q.episodes.push(open[k]);
                open[k] = Episode::default();
            }
        }

        // (b) Each custody drone's record at its allocation round.
        for d in sim.drones() {
            if d.brain.custody().is_none() || !(t + u64::from(d.id)).is_multiple_of(round) {
                continue;
            }
            let r = &d.record;
            let activity = match r.activity {
                Activity::Custody => 0,
                Activity::Handover => 1,
                Activity::Search => 2,
                Activity::Idle | Activity::Patrol => continue,
            };
            *q.alternatives[activity]
                .entry(r.alternatives.len())
                .or_default() += 1;
            if activity == 2
                && r.alternatives
                    .iter()
                    .any(|a| matches!(a, Alternative::Hold { .. }))
            {
                q.searcher_rounds_with_hold += 1;
            }
        }

        // (c) Custody links against the slot each linked drone's last heartbeat reported (the station's knowledge, M2 §9;
        // departure 5 retired), and against truth.
        truth_at.push(truth.clone());
        sim.write_custody_links(&mut links);
        for l in links.chunks(LINK_STRIDE) {
            let e = sim
                .station_fleet()
                .get(&(l[0] as NodeId))
                .expect("links name drones the station has heard");
            if e.contact(sim.tick(), sim.contact_ticks()) == Contact::Silent {
                q.silent_links += 1;
            }
            let id = TrackId {
                origin: l[1] as u32,
                seq: l[2] as u32,
            };
            let op = sim
                .operator_picture()
                .iter()
                .find(|t| t.id == id)
                .expect("links name operator tracks");
            q.link_ticks += 1;
            // Wrong: the linked track is not the one the drone's last-heard slot names (no slot, or beyond the match at the
            // report's tick, where the station matches it). This copies `held_track_at`'s gate, so it checks that copy against
            // the code (self-consistency); the truth-measured figure is the neighbouring-vehicle count below, reported.
            let age_s = t.saturating_sub(e.reported_tick) as f64 * DT;
            let at_report = op.est.pos() - op.est.vel() * age_s;
            let Some(held) = e
                .held
                .filter(|h| (at_report - h.pos).norm() <= LINK_MATCH_M)
            else {
                q.wrong_links += 1;
                continue;
            };
            // The vehicle the reported slot stood on, at its report's tick; the one the linked track stands on, now.
            let on =
                |truth: &[Vec2], p: Vec2| nearest_vehicle(truth, p).expect("links need vehicles").0;
            let reported = on(&truth_at[e.reported_tick as usize], held.pos);
            let linked = on(&truth, op.est.pos());
            if linked != reported {
                q.neighbour_links += 1;
                if (truth[linked] - truth[reported]).norm() <= CLOSE_PAIR_M {
                    q.close_neighbour_links += 1;
                }
            }
        }
    }
    q.episodes.extend(open.into_iter().filter(|e| e.ticks > 0));
    (q.every_index).extend(open_every_index.into_iter().filter(|&ticks| ticks > 0));
    assert_eq!(q.ticks, sim.duration_ticks(), "seed {seed} ran to the end");
    (q, sim.evaluation().identity.duplicate_custody)
}

fn rounds(counts: &BTreeMap<usize, u64>) -> String {
    let total: u64 = counts.values().sum();
    let parts: Vec<String> = counts
        .iter()
        .map(|(len, n)| format!("{len}: {n}"))
        .collect();
    format!("{total} rounds {{{}}}", parts.join(", "))
}

fn classes(episodes: &[Episode]) -> String {
    let parts: Vec<String> = CLASSES
        .iter()
        .enumerate()
        .map(|(c, name)| {
            let n: u64 = episodes.iter().map(|e| e.by_class[c]).sum();
            format!("{name} {n}")
        })
        .collect();
    parts.join(", ")
}

#[test]
#[ignore = "three full Valley Watch runs; run with --release -- --ignored --nocapture"]
fn custody_quality_on_valley_watch_is_reported() {
    let bundle = Arc::new(valley_watch());
    let (mut link_ticks, mut wrong_links, mut silent_links, mut neighbour_links, mut close) =
        (0, 0, 0, 0, 0);
    for seed in 1..=3 {
        let (q, evaluator) = measure(&bundle, seed);
        link_ticks += q.link_ticks;
        wrong_links += q.wrong_links;
        silent_links += q.silent_links;
        neighbour_links += q.neighbour_links;
        close += q.close_neighbour_links;
        let long: Vec<Episode> = q
            .episodes
            .iter()
            .copied()
            .filter(|e| e.ticks > LONG_EPISODE_TICKS)
            .collect();
        let longest = q.episodes.iter().map(|e| e.ticks).max().unwrap_or(0);
        println!(
            "Valley Watch (M1), seed {seed}, {} ticks × {} vehicles:",
            q.ticks, bundle.scenario.vehicles.count
        );
        println!(
            "  (a) duplicate slot-0 custody: {} episodes, {} vehicle-ticks; {} over 30 s covering \
             {} vehicle-ticks; longest {longest} ticks ({:.1} s)",
            q.episodes.len(),
            q.episodes.iter().map(|e| e.ticks).sum::<u64>(),
            long.len(),
            long.iter().map(|e| e.ticks).sum::<u64>(),
            longest as f64 * DT
        );
        println!("      over-30 s vehicle-ticks by class: {}", classes(&long));
        // The same over every slot index, which is the evaluator's count: made again here, and held to it.
        let long_every: Vec<u64> = (q.every_index.iter().copied())
            .filter(|&ticks| ticks > LONG_EPISODE_TICKS)
            .collect();
        let longest_every = q.every_index.iter().copied().max().unwrap_or(0);
        println!(
            "      over every slot index, as the evaluator counts it: {} episodes, {} vehicle-ticks; {} over 30 s \
             covering {} vehicle-ticks; longest {longest_every} ticks ({:.1} s)",
            q.every_index.len(),
            q.every_index.iter().sum::<u64>(),
            long_every.len(),
            long_every.iter().sum::<u64>(),
            longest_every as f64 * DT
        );
        assert_eq!(
            (
                evaluator.episodes,
                evaluator.vehicle_ticks,
                evaluator.over_30s,
                evaluator.over_30s_vehicle_ticks,
                (evaluator.longest_s / DT).round() as u64
            ),
            (
                q.every_index.len() as u64,
                q.every_index.iter().sum::<u64>(),
                long_every.len() as u64,
                long_every.iter().sum::<u64>(),
                longest_every
            ),
            "seed {seed}: the evaluator's duplicate custody is this count over every slot index"
        );
        println!(
            "  (b) alternatives per allocation round (count: rounds): custody {}; handover {}; \
             search {}, {} of them with a Hold option",
            rounds(&q.alternatives[0]),
            rounds(&q.alternatives[1]),
            rounds(&q.alternatives[2]),
            q.searcher_rounds_with_hold
        );
        println!(
            "  (c) custody links: {} link-ticks, {} more than {LINK_MATCH_M} m from the slot the \
             drone's last heartbeat reported, at its tick; {} on a neighbouring vehicle (the operator \
             track's nearest true vehicle is not the reported slot's at its report), {} of them with \
             the two vehicles within {CLOSE_PAIR_M} m of each other",
            q.link_ticks, q.wrong_links, q.neighbour_links, q.close_neighbour_links
        );
        println!(
            "      links to drones the station does not hear: {}",
            q.silent_links
        );
        // Structural facts only; (a), (b) and neighbouring-vehicle links are reported, not gated.
        assert!(q.link_ticks > 0, "seed {seed}: custodians draw links");
        assert!(
            q.alternatives.iter().all(|a| !a.is_empty()),
            "seed {seed}: every activity is sampled"
        );
        assert_eq!(
            q.wrong_links, 0,
            "seed {seed}: every link lies within {LINK_MATCH_M} m of the slot the drone's last \
             heartbeat reported"
        );
    }
    println!(
        "Seeds 1–3, custody links: {link_ticks} link-ticks, {wrong_links} more than {LINK_MATCH_M} \
         m from the slot the drone's last heartbeat reported, {neighbour_links} on a neighbouring \
         vehicle, {close} of them with the two vehicles within {CLOSE_PAIR_M} m of each other; \
         links to drones the station does not hear: {silent_links}"
    );
}
