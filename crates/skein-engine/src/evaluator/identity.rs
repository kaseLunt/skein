//! Duplicate-custody, unattended-vehicle, track-name divergence, and claim-resolution counters.
//! Serialized structs here live inside `Evaluator` and keep their exact field layout for snapshot parity.

use super::LONG_EPISODE_TICKS;
use serde::{Deserialize, Serialize};
use skein_model::msg::TrackId;

/// Episodes of one condition, vehicle by vehicle (M2 spec §13): an episode is a maximal run of consecutive ticks on
/// which the condition holds of one vehicle, and one still open when the run ends ends there. Integer counts only, so
/// a snapshot taken inside an episode resumes it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(super) struct Episodes {
    /// Per vehicle, the ticks its open episode has lasted; 0 while none is open.
    pub(super) open: Vec<u64>,
    /// Over the episodes that have ended: how many and their ticks, those of more than `LONG_EPISODE_TICKS` and their
    /// ticks, and the longest.
    pub(super) ended: u64,
    pub(super) ticks: u64,
    pub(super) long: u64,
    pub(super) long_ticks: u64,
    pub(super) longest: u64,
}

impl Episodes {
    /// Account one tick of vehicle `v`, on which the condition `holds` or does not.
    pub(super) fn tick(&mut self, v: usize, holds: bool) {
        if holds {
            self.open[v] += 1;
        } else {
            let run = std::mem::take(&mut self.open[v]);
            self.end(run);
        }
    }

    /// Account an episode of `run` ticks as ended; none when `run` is 0.
    pub(super) fn end(&mut self, run: u64) {
        if run == 0 {
            return;
        }
        self.ended += 1;
        self.ticks += run;
        if run > LONG_EPISODE_TICKS {
            self.long += 1;
            self.long_ticks += run;
        }
        self.longest = self.longest.max(run);
    }

    /// The episodes so far, each one still open ended here (the state is not changed).
    pub(super) fn summary(&self, dt: f64) -> EpisodeSummary {
        let mut all = self.clone();
        for run in std::mem::take(&mut all.open) {
            all.end(run);
        }
        EpisodeSummary {
            episodes: all.ended,
            vehicle_ticks: all.ticks,
            over_30s: all.long,
            over_30s_vehicle_ticks: all.long_ticks,
            longest_s: all.longest as f64 / (1.0 / dt),
        }
    }
}

/// Duplicate custody's episodes with short gaps bridged (`BridgedSummary`): an episode runs from a vehicle's first
/// duplicated tick to its last, and a gap of fewer than `under` ticks with no duplicate does not end it. Integer
/// counts only, as `Episodes`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(super) struct Bridged {
    /// A gap of fewer than this many ticks is bridged: one allocation round, as the latest tick gave it.
    pub(super) under: u64,
    /// Per vehicle, its open episode: the ticks from its first duplicated tick to its latest one, both counted, and
    /// the ticks since that latest one; `(0, 0)` while none is open.
    pub(super) open: Vec<(u64, u64)>,
    /// Over the episodes that have ended: how many, those of more than `LONG_EPISODE_TICKS` from first to last, and
    /// the longest.
    pub(super) ended: u64,
    pub(super) long: u64,
    pub(super) longest: u64,
}

impl Bridged {
    /// Account one tick of vehicle `v`, duplicated on it or not.
    pub(super) fn tick(&mut self, v: usize, duplicated: bool) {
        let (span, gap) = self.open[v];
        if duplicated {
            // The gap before it, if any, was short enough to be bridged: it lies inside the episode.
            self.open[v] = (span + gap + 1, 0);
        } else if span > 0 {
            if gap + 1 < self.under {
                self.open[v] = (span, gap + 1);
            } else {
                // The gap has reached a round: the episode ended on its last duplicated tick.
                self.open[v] = (0, 0);
                self.end(span);
            }
        }
    }

    /// Account an episode of `span` ticks from first to last as ended; none when `span` is 0.
    pub(super) fn end(&mut self, span: u64) {
        if span == 0 {
            return;
        }
        self.ended += 1;
        self.long += u64::from(span > LONG_EPISODE_TICKS);
        self.longest = self.longest.max(span);
    }

    /// The episodes so far, each one still open ended on its latest duplicated tick (the state is not changed).
    pub(super) fn summary(&self, dt: f64) -> BridgedSummary {
        let mut all = self.clone();
        for (span, _) in std::mem::take(&mut all.open) {
            all.end(span);
        }
        BridgedSummary {
            gaps_under_ticks: self.under,
            episodes: all.ended,
            over_30s: all.long,
            longest_s: all.longest as f64 / (1.0 / dt),
        }
    }
}

/// The identity count's state (`Evaluator::identity`, `Evaluator::names`; `IdentitySummary` defines what is counted).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(super) struct Identity {
    /// The ticks `identity` has accounted.
    pub(super) ticks: u64,
    pub(super) duplicated: Episodes,
    pub(super) bridged: Bridged,
    pub(super) unattended: Episodes,
    /// Of `unattended`'s ended episodes, those that began on the first tick, before their vehicle was first attended:
    /// their ticks, and how many of them lasted more than `LONG_EPISODE_TICKS`.
    pub(super) sought: u64,
    pub(super) sought_long: u64,
    /// Custodian-ticks beyond their vehicle's slots, and those of them on a vehicle its custodians hold under two or
    /// more identities.
    pub(super) surplus: u64,
    pub(super) surplus_two_names: u64,
    /// Drone-ticks on duty, custodian or handing over, beyond their vehicle's slots.
    pub(super) on_duty_surplus: u64,
    /// The samples `names` has taken. Then, summed over them: the identities that stood for two or more vehicles, and
    /// the samples with at least one; the vehicles that stood under two or more identities, and the samples with at
    /// least one.
    pub(super) samples: u64,
    pub(super) shared_names: u64,
    pub(super) samples_sharing: u64,
    pub(super) split_vehicles: u64,
    pub(super) samples_split: u64,
    /// By drone id, its claims on a slot that a teammate may still read: the tick each was made on and the vehicle
    /// its position stood for on that tick, oldest first (`Evaluator::claims`).
    pub(super) claimed: Vec<Vec<(u64, Option<u32>)>>,
    /// The claims the drones' rounds read, and how each stands against the truth (`Evaluator::resolutions`).
    pub(super) resolutions: ResolutionSummary,
}

impl Identity {
    /// Make room for `vehicles` vehicles, each with no episode open: an evaluator holds none until its first tick.
    pub(super) fn size(&mut self, vehicles: usize) {
        if self.unattended.open.len() < vehicles {
            self.duplicated.open.resize(vehicles, 0);
            self.bridged.open.resize(vehicles, (0, 0));
            self.unattended.open.resize(vehicles, 0);
        }
    }

    pub(super) fn summary(&self, dt: f64) -> IdentitySummary {
        let per = |total: u64, n: u64| if n == 0 { 0.0 } else { total as f64 / n as f64 };
        let unattended = self.unattended.summary(dt);
        // Not yet attended: unattended from the first tick to the latest, so its one episode is as long as the run.
        let never = (self.unattended.open.iter()).filter(|&&run| run > 0 && run == self.ticks);
        // Before a vehicle is first attended: the episodes that ended when one was, and those still open since tick 1.
        let sought = self.sought + never.clone().sum::<u64>();
        let sought_long = self.sought_long
            + never
                .clone()
                .filter(|&&run| run > LONG_EPISODE_TICKS)
                .count() as u64;
        IdentitySummary {
            ticks: self.ticks,
            duplicate_custody: self.duplicated.summary(dt),
            duplicate_custody_bridged: self.bridged.summary(dt),
            surplus_custodians: SurplusSummary {
                mean: per(self.surplus, self.ticks),
                custodian_ticks: self.surplus,
                mean_under_two_names: per(self.surplus_two_names, self.ticks),
                custodian_ticks_under_two_names: self.surplus_two_names,
            },
            on_duty_beyond_slots: OnDutySummary {
                mean: per(self.on_duty_surplus, self.ticks),
                drone_ticks: self.on_duty_surplus,
            },
            unattended_vehicles: UnattendedSummary {
                mean: per(unattended.vehicle_ticks, self.ticks),
                never_attended: never.count() as u64,
                from_first_attended: FromFirstAttended {
                    mean: per(unattended.vehicle_ticks - sought, self.ticks),
                    vehicle_ticks: unattended.vehicle_ticks - sought,
                    over_30s: unattended.over_30s - sought_long,
                },
                episodes: unattended,
            },
            names: NamesSummary {
                samples: self.samples,
                names_on_two_vehicles: NameCount {
                    mean: per(self.shared_names, self.samples),
                    total: self.shared_names,
                    samples_with_any: self.samples_sharing,
                },
                vehicles_under_two_names: NameCount {
                    mean: per(self.split_vehicles, self.samples),
                    total: self.split_vehicles,
                    samples_with_any: self.samples_split,
                },
            },
            resolutions: self.resolutions.clone(),
        }
    }
}

/// The buffers `Evaluator::identity` and `Evaluator::names` fill on each call, kept by the caller so that neither
/// allocates on a tick: the engine holds them beside its other scratch, outside the state and its digest. Nothing is
/// read from what a call before left in them.
#[derive(Clone, Debug, Default)]
pub struct IdentityScratch {
    /// Per vehicle, the drones on duty on it.
    pub(super) on_duty: Vec<u32>,
    /// Each custodian as (its vehicle, its slot's index, its slot's identity).
    pub(super) custodians: Vec<(usize, u8, TrackId)>,
    /// Each (identity, vehicle) that some drone's confirmed track joins.
    pub(super) pairs: Vec<(TrackId, usize)>,
    /// Per vehicle, the identities it stands under.
    pub(super) names: Vec<u32>,
    /// One drone's confirmed tracks, in identity order, each with the vehicle it stands for.
    pub(super) stands: Vec<(TrackId, Option<usize>)>,
}

/// Episodes as a run reports them (M2 spec §13): how many and their vehicle-ticks, those over 30 s (more than
/// `LONG_EPISODE_TICKS`) and their vehicle-ticks, and the longest, s. An episode open at the run's end ends there.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EpisodeSummary {
    pub episodes: u64,
    pub vehicle_ticks: u64,
    pub over_30s: u64,
    pub over_30s_vehicle_ticks: u64,
    pub longest_s: f64,
}

/// Duplicate custody's episodes with every gap of fewer than `gaps_under_ticks` bridged: how many, those of more than
/// `LONG_EPISODE_TICKS` from the first duplicated tick to the last, and the longest so measured, s. A bridged gap's
/// ticks lie inside the episode's length and are not duplicated ticks: the vehicle-ticks are `duplicate_custody`'s.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BridgedSummary {
    pub gaps_under_ticks: u64,
    pub episodes: u64,
    pub over_30s: u64,
    pub longest_s: f64,
}

/// Custodians beyond their vehicle's slots: per tick the mean number of them, and the custodian-ticks behind it; then
/// the part of both on a vehicle whose custodians hold it under two or more identities.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SurplusSummary {
    pub mean: f64,
    pub custodian_ticks: u64,
    pub mean_under_two_names: f64,
    pub custodian_ticks_under_two_names: u64,
}

/// Drones on duty beyond their vehicle's slots, a drone handing over among them: per tick the mean number of them, and
/// the drone-ticks behind it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OnDutySummary {
    pub mean: f64,
    pub drone_ticks: u64,
}

/// The part of the unattended vehicle-ticks that falls after a vehicle was first attended: those vehicle-ticks, their
/// mean per tick over the run's ticks (the denominator of `UnattendedSummary::mean`, which is this and the part
/// before), and the episodes of them that last over 30 s.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct FromFirstAttended {
    pub mean: f64,
    pub vehicle_ticks: u64,
    pub over_30s: u64,
}

/// Vehicles with no drone on duty: per tick the mean number of them, the vehicles with none on any tick of the run,
/// the part of both after a vehicle was first attended, and the episodes, whose vehicle-ticks are the mean's.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct UnattendedSummary {
    pub mean: f64,
    pub never_attended: u64,
    pub from_first_attended: FromFirstAttended,
    pub episodes: EpisodeSummary,
}

/// One count of `names`: per sample its mean, its total over the samples, and the samples on which it was not zero.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NameCount {
    pub mean: f64,
    pub total: u64,
    pub samples_with_any: u64,
}

/// The names the drones' tracks stand under, against the truth, one sample a tick. Every tick, where the team's watch
/// is sampled once a second: a sample is one pass over the drones' tracks with no association to solve, and the
/// whole identity count, this the most of it, adds about 0.03 ms to a browser's tick of 2.0 ms
/// (`docs/perf/identity/wasm-tick.json` beside `wasm-tick-before.json`, measured in one session).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NamesSummary {
    pub samples: u64,
    pub names_on_two_vehicles: NameCount,
    pub vehicles_under_two_names: NameCount,
}

/// One reading of the claims the drones' rounds read, each set against the truth. The claimant's vehicle is the one
/// its claim's position stood for on the tick the claim was made. A claim is
/// - *right* when it is read as on a track of the reader's that stands for that vehicle now: `right_same_name` where
///   that track bears the claim's own identity, `right_other_name` where it bears another;
/// - *wrong* when it is read as on a track of the reader's that stands for another vehicle, split likewise;
/// - *missed* when it is read as on no track of the reader's while the reader holds a confirmed track that stands
///   for that vehicle;
/// - *unresolved*, rightly, when it is read as on none and the reader holds no such track.
///
/// Counted apart, and in none of those: `claimant_on_no_vehicle`, a claim whose position stood for no vehicle when
/// it was made; and `track_on_no_vehicle`, a claim read as on a track of the reader's that stands for none now.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ResolutionCounts {
    pub right_same_name: u64,
    pub right_other_name: u64,
    pub wrong_same_name: u64,
    pub wrong_other_name: u64,
    pub missed: u64,
    pub unresolved: u64,
    pub claimant_on_no_vehicle: u64,
    pub track_on_no_vehicle: u64,
}

/// How one claim stands in one reading (`ResolutionCounts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Standing {
    Right { same_name: bool },
    Wrong { same_name: bool },
    Missed,
    Unresolved,
    ClaimantOnNoVehicle,
    TrackOnNoVehicle,
}

impl ResolutionCounts {
    /// These counts and `other`'s, added figure by figure.
    pub fn plus(&self, other: &Self) -> Self {
        Self {
            right_same_name: self.right_same_name + other.right_same_name,
            right_other_name: self.right_other_name + other.right_other_name,
            wrong_same_name: self.wrong_same_name + other.wrong_same_name,
            wrong_other_name: self.wrong_other_name + other.wrong_other_name,
            missed: self.missed + other.missed,
            unresolved: self.unresolved + other.unresolved,
            claimant_on_no_vehicle: self.claimant_on_no_vehicle + other.claimant_on_no_vehicle,
            track_on_no_vehicle: self.track_on_no_vehicle + other.track_on_no_vehicle,
        }
    }

    pub(super) fn count(&mut self, standing: Standing) {
        *match standing {
            Standing::Right { same_name: true } => &mut self.right_same_name,
            Standing::Right { same_name: false } => &mut self.right_other_name,
            Standing::Wrong { same_name: true } => &mut self.wrong_same_name,
            Standing::Wrong { same_name: false } => &mut self.wrong_other_name,
            Standing::Missed => &mut self.missed,
            Standing::Unresolved => &mut self.unresolved,
            Standing::ClaimantOnNoVehicle => &mut self.claimant_on_no_vehicle,
            Standing::TrackOnNoVehicle => &mut self.track_on_no_vehicle,
        } += 1;
    }
}

/// The claims the drones' allocation rounds read, against the truth (M2 spec §5.2's misresolutions; design note
/// `2026-11-24-identity-under-scarcity`, its addendum's rule for the constants). `read` counts each claim of another
/// drone's on a slot that a drone's round resolved, once for each round that read it.
/// - `by_rule`: the claim as the round read it, resolved by position and name to one of the reader's confirmed
///   tracks, or to none.
/// - `by_name`: the same claim as it was read before claims carried position, in the same run: on the reader's
///   confirmed track of the claim's own identity, if it holds one, and on none otherwise. It moves no decision.
/// - `set_against_none_missed` and `set_against_none_unresolved`: of `by_rule`'s missed and unresolved claims, those
///   set against none of the reader's slots because the reader holds a track of the claim's name and the claim fell
///   outside its gate. The rest of the two stand under their own name.
/// - `claims_not_kept`: claims read whose claimant's vehicle was not kept, which are in neither reading. None in a
///   run from its first tick: a claim is kept while a round may read it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ResolutionSummary {
    pub read: u64,
    pub by_rule: ResolutionCounts,
    pub by_name: ResolutionCounts,
    pub set_against_none_missed: u64,
    pub set_against_none_unresolved: u64,
    pub claims_not_kept: u64,
}

impl ResolutionSummary {
    /// This summary and `other`'s, added figure by figure: several runs' claims as one count.
    pub fn plus(&self, other: &Self) -> Self {
        Self {
            read: self.read + other.read,
            by_rule: self.by_rule.plus(&other.by_rule),
            by_name: self.by_name.plus(&other.by_name),
            set_against_none_missed: self.set_against_none_missed + other.set_against_none_missed,
            set_against_none_unresolved: self.set_against_none_unresolved
                + other.set_against_none_unresolved,
            claims_not_kept: self.claims_not_kept + other.claims_not_kept,
        }
    }
}

/// Duplicate custody and the counts beside it, against the truth, on the state at the end of each tick. Every one
/// reads a drone's own state and the true vehicles' positions, and nothing reads them back. Every one runs from the
/// first tick, so a run's figures hold its opening search with the rest.
///
/// **Standing for a vehicle.** An estimate stands for vehicle v when v is the true vehicle nearest its position
/// (horizontal distance, ties to the lower vehicle id) and at most `ON_VEHICLE_M` (50 m) from it. An estimate farther
/// than that from every vehicle stands for none. The vehicle is found afresh on every tick, with no memory of the
/// tick before: while two vehicles pass each other an estimate can stand for one and then the other, and two
/// vehicles dwelling at one road node stand at one point, where every estimate stands for the lower id.
///
/// **On duty** (M2 spec §13). A drone is on duty on v when its duty is custody or hand-over of a slot of a track, it
/// holds an estimate of that track under the slot's identity, and that estimate stands for v. It is a *custodian* of v
/// on the slot's index when the duty is custody: a drone handing over is on duty and is no custodian.
///
/// **A vehicle's slots.** Two where the operator's intent as the station holds it gives the vehicle's true position
/// an area of at least `custody.high_priority`, and one otherwise (`Sim` hands them in). A track the operator sets to
/// high priority has a second slot by its identity, which the truth cannot give to a vehicle: while such an order
/// stands, the drone on that slot counts as one beyond the vehicle's slots.
///
/// - `duplicate_custody`: v is duplicated on a tick when two or more of its custodians share a slot index, under one
///   identity or under several. Its episodes are the spec's, and `over_30s` is the spec's gate figure. Two custodians
///   on slots 0 and 1 of one vehicle are not a duplicate, and neither is a custodian beside a drone handing over.
/// - `duplicate_custody_bridged`: the same duplicated ticks, as episodes that a gap of less than one allocation round
///   (`custody.round_period_s`, in ticks) does not end. One duplicate that a tick of hand-over cuts in two is one
///   episode here. A gap of a round or more ends the episode here as it does in `duplicate_custody`: a slot let go
///   and taken again comes back a round or more later, and a pass can hold the mapping on the other vehicle for
///   seconds. Neither of those lowers the duplicated vehicle-ticks or `on_duty_beyond_slots`.
/// - `surplus_custodians`: per tick, the sum over vehicles of its custodians less its slots, where that is positive:
///   the custodians, and no drone handing over. `under_two_names` is the part on a vehicle whose custodians' slots
///   name two or more identities, which the auction, reading a claim by its identity, takes for two vehicles. It is
///   an upper bound on what the names cost: it takes all the surplus of such a vehicle, a second custodian under one
///   of the names with it.
/// - `on_duty_beyond_slots`: per tick, the sum over vehicles of the drones on duty on it less its slots, where that
///   is positive: the drones on a vehicle whose slots are already filled, a drone handing over among them. Two
///   drones that take turns on one vehicle, each handing over to the other, are in this figure and in neither above.
/// - `unattended_vehicles`: v is unattended on a tick when no drone is on duty on it, custodian or handing over.
///   `never_attended` counts the vehicles unattended on every tick so far. Most of the figure is the search: a
///   vehicle not yet found is unattended. `from_first_attended` is the part after a vehicle's first attended tick,
///   which is what rises when drones leave the vehicles they hold.
/// - `names`, over every drone's confirmed tracks that stand for a vehicle, each (identity, vehicle) pair once:
///   `names_on_two_vehicles` counts the identities that stand for two or more vehicles, which is always at two
///   drones, a drone holding one track under one identity; `vehicles_under_two_names` counts the vehicles that stand
///   under two or more identities.
/// - `resolutions`: each claim a drone's round read, by what it was resolved to and by what its name alone gives
///   (`ResolutionSummary`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct IdentitySummary {
    /// The ticks counted: the denominator of each per-tick mean.
    pub ticks: u64,
    pub duplicate_custody: EpisodeSummary,
    pub duplicate_custody_bridged: BridgedSummary,
    pub surplus_custodians: SurplusSummary,
    pub on_duty_beyond_slots: OnDutySummary,
    pub unattended_vehicles: UnattendedSummary,
    pub names: NamesSummary,
    pub resolutions: ResolutionSummary,
}
