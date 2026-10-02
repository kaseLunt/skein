//! The ground station's bookkeeping for the operator view (M1.5 build notes §2.1): a number for
//! each operator-picture track, where each was last measured, and its last 60 s at 1 Hz. No
//! decision reads it (`the_ledger_is_bookkeeping_only`). In the station brain, the crate boundary
//! keeps it station knowledge; in `SimState`, the digest and snapshots cover it.

use crate::track::Track;
use serde::{Deserialize, Serialize};
use skein_model::msg::TrackId;
use std::collections::BTreeMap;

/// Trail samples kept per track: 60 s at 1 Hz.
pub const TRAIL_SAMPLES: usize = 60;
/// A trail sample is taken at the end of every tick that is a multiple of this: each whole second.
pub const TRAIL_PERIOD_TICKS: u64 = 10;

/// Where a track stood at the end of the latest step in which its measurement tick advanced: what
/// a drop reports, not the coasted estimate.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct LastMeasured {
    pub e: f64,
    pub n: f64,
    /// That step's tick.
    pub tick: u64,
}

/// A number the latest step retired because its track left the picture.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Dropped {
    pub id: TrackId,
    pub number: u32,
    pub last: LastMeasured,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Record {
    last: LastMeasured,
    /// The track's measurement tick when `last` was taken.
    meas_tick: u64,
    /// Estimated positions (e, n), newest first, the newest at the ledger's `trail_tick`.
    trail: Vec<[f32; 2]>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PictureLedger {
    /// The last number given; 0 before the first. Numbers are never reused.
    last_number: u32,
    /// Each picture track's number: after `update`, exactly the picture's identities.
    numbers: BTreeMap<TrackId, u32>,
    /// Each live number's records.
    records: BTreeMap<u32, Record>,
    /// The tick of the newest trail sample; 0 before the first.
    trail_tick: u64,
    /// For each of the latest step's renames, in order: the number it retired by merging two
    /// numbered tracks.
    retired: Vec<Option<u32>>,
    /// The latest step's drops, in identity order.
    dropped: Vec<Dropped>,
}

impl PictureLedger {
    /// Follow one station step at `tick`: its identity changes in order (`Perception::renames`),
    /// then the operator picture after it, in identity order.
    pub fn update(&mut self, tick: u64, picture: &[Track], renames: &[(TrackId, TrackId)]) {
        self.retired.clear();
        self.dropped.clear();
        // A rename carries its number. A merge keeps the smaller (older) number, with its own
        // trail, and the more recent of the two last measurements; it retires the other.
        for &(old, new) in renames {
            let mut retired = None;
            if let Some(from) = self.numbers.remove(&old) {
                match self.numbers.get(&new).copied() {
                    None => {
                        self.numbers.insert(new, from);
                    }
                    Some(to) => {
                        let (keep, gone) = (from.min(to), from.max(to));
                        self.numbers.insert(new, keep);
                        let lost = self.records.remove(&gone);
                        if let (Some(g), Some(k)) = (lost, self.records.get_mut(&keep))
                            && g.meas_tick > k.meas_tick
                        {
                            k.last = g.last;
                            k.meas_tick = g.meas_tick;
                        }
                        retired = Some(gone);
                    }
                }
            }
            self.retired.push(retired);
        }
        // A track that left the picture retires its number and its records.
        let (records, dropped) = (&mut self.records, &mut self.dropped);
        self.numbers.retain(|id, number| {
            let kept = picture.binary_search_by(|t| t.id.cmp(id)).is_ok();
            if !kept && let Some(r) = records.remove(number) {
                dropped.push(Dropped {
                    id: *id,
                    number: *number,
                    last: r.last,
                });
            }
            kept
        });
        let sample = tick.is_multiple_of(TRAIL_PERIOD_TICKS);
        let last_number = &mut self.last_number;
        for t in picture {
            // Tracks entering the picture in one step take numbers in identity order.
            let number = *self.numbers.entry(t.id).or_insert_with(|| {
                *last_number += 1;
                *last_number
            });
            let p = t.est.pos();
            let here = LastMeasured {
                e: p.e,
                n: p.n,
                tick,
            };
            let r = self.records.entry(number).or_insert(Record {
                last: here,
                meas_tick: t.meas_tick,
                trail: Vec::new(),
            });
            if t.meas_tick > r.meas_tick {
                r.last = here;
                r.meas_tick = t.meas_tick;
            }
            if sample {
                r.trail.insert(0, [p.e as f32, p.n as f32]);
                r.trail.truncate(TRAIL_SAMPLES);
            }
        }
        if sample {
            self.trail_tick = tick;
        }
    }

    /// Track `id`'s number, while the picture holds it.
    pub fn number(&self, id: TrackId) -> Option<u32> {
        self.numbers.get(&id).copied()
    }

    /// Where number `number`'s track was last measured.
    pub fn last_measured(&self, number: u32) -> Option<LastMeasured> {
        self.records.get(&number).map(|r| r.last)
    }

    /// Number `number`'s trail, newest first, the newest at `trail_tick`; empty for none.
    pub fn trail(&self, number: u32) -> &[[f32; 2]] {
        self.records
            .get(&number)
            .map_or(&[][..], |r| r.trail.as_slice())
    }

    /// The tick of the newest trail sample; 0 before the first.
    pub fn trail_tick(&self) -> u64 {
        self.trail_tick
    }

    /// For each of the latest step's renames, in order: the number a merge retired, if any.
    pub fn retired(&self) -> &[Option<u32>] {
        &self.retired
    }

    /// The latest step's drops, in identity order, each with its last measured position.
    pub fn dropped(&self) -> &[Dropped] {
        &self.dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::track::kf::Estimate;
    use proptest::prelude::*;
    use skein_model::linalg;
    use std::collections::BTreeSet;

    fn id(origin: u32, seq: u32) -> TrackId {
        TrackId { origin, seq }
    }

    /// A confirmed track at (e, n), last measured at `meas`.
    fn at(id: TrackId, e: f64, n: f64, meas: u64) -> Track {
        let est = Estimate {
            x: [e, n, 0.0, 0.0],
            p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
        };
        Track::confirmed(id, est, meas)
    }

    #[test]
    fn numbers_start_at_one_follow_renames_and_are_never_reused() {
        let mut l = PictureLedger::default();
        l.update(
            1,
            &[at(id(3, 1), 0.0, 0.0, 1), at(id(5, 2), 0.0, 0.0, 1)],
            &[],
        );
        assert_eq!(
            (l.number(id(3, 1)), l.number(id(5, 2))),
            (Some(1), Some(2)),
            "identity order"
        );
        // A rename carries the number.
        l.update(
            2,
            &[at(id(2, 9), 0.0, 0.0, 2), at(id(5, 2), 0.0, 0.0, 1)],
            &[(id(3, 1), id(2, 9))],
        );
        assert_eq!((l.number(id(2, 9)), l.number(id(3, 1))), (Some(1), None));
        assert_eq!(l.retired(), &[None]);
        // A drop retires it, and reports it.
        l.update(3, &[at(id(2, 9), 0.0, 0.0, 2)], &[]);
        assert_eq!(
            l.dropped()
                .iter()
                .map(|d| (d.id, d.number))
                .collect::<Vec<_>>(),
            [(id(5, 2), 2)]
        );
        assert!(
            l.trail(2).is_empty() && l.last_measured(2).is_none(),
            "a drop discards the records"
        );
        // The same identity adopted again is a new track, with a new number.
        l.update(
            4,
            &[at(id(2, 9), 0.0, 0.0, 2), at(id(5, 2), 0.0, 0.0, 4)],
            &[],
        );
        assert_eq!(l.number(id(5, 2)), Some(3));
        assert!(l.dropped().is_empty() && l.retired().is_empty());
    }

    #[test]
    fn a_merge_keeps_the_smaller_number_its_own_trail_and_the_later_measurement() {
        let (a, b) = (id(4, 0), id(9, 1));
        let mut l = PictureLedger::default();
        // a (number 1) is last measured at tick 15; b (number 2) until tick 20.
        for t in 1..=20 {
            l.update(
                t,
                &[at(a, t as f64, 0.0, t.min(15)), at(b, 0.0, t as f64, t)],
                &[],
            );
        }
        let own = l.trail(1).to_vec();
        assert_eq!(own, [[20.0, 0.0], [10.0, 0.0]]);
        // Tick 21: a merges into b's identity, with no new measurement in that step.
        l.update(21, &[at(b, 1.0, 1.0, 20)], &[(a, b)]);
        assert_eq!((l.number(b), l.retired()), (Some(1), &[Some(2)][..]));
        assert_eq!(
            l.trail(1),
            &own[..],
            "the kept number keeps its own history"
        );
        assert!(
            l.trail(2).is_empty() && l.last_measured(2).is_none(),
            "the retired number's records go"
        );
        assert_eq!(
            l.last_measured(1),
            Some(LastMeasured {
                e: 0.0,
                n: 20.0,
                tick: 20
            }),
            "the later of the two"
        );
    }

    #[test]
    fn the_trail_keeps_sixty_whole_seconds_newest_first() {
        let mut l = PictureLedger::default();
        for t in 1..=705 {
            l.update(t, &[at(id(1, 1), t as f64, 0.0, t)], &[]);
        }
        let trail = l.trail(1);
        assert_eq!((l.trail_tick(), trail.len()), (700, TRAIL_SAMPLES));
        assert_eq!(
            (trail[0], trail[TRAIL_SAMPLES - 1]),
            ([700.0, 0.0], [110.0, 0.0])
        );
    }

    #[test]
    fn the_last_measured_position_moves_only_with_a_measurement() {
        let mut l = PictureLedger::default();
        l.update(5, &[at(id(1, 1), 100.0, 0.0, 5)], &[]);
        // Coasting: the estimate moves on, the measurement tick does not.
        l.update(6, &[at(id(1, 1), 110.0, 0.0, 5)], &[]);
        assert_eq!(
            l.last_measured(1),
            Some(LastMeasured {
                e: 100.0,
                n: 0.0,
                tick: 5
            })
        );
        l.update(7, &[at(id(1, 1), 120.0, 0.0, 7)], &[]);
        assert_eq!(
            l.last_measured(1),
            Some(LastMeasured {
                e: 120.0,
                n: 0.0,
                tick: 7
            })
        );
        l.update(8, &[], &[]);
        assert_eq!(
            l.dropped()[0].last,
            LastMeasured {
                e: 120.0,
                n: 0.0,
                tick: 7
            }
        );
    }

    proptest! {
        #[test]
        fn numbers_name_the_picture_one_to_one_and_never_return(
            steps in prop::collection::vec(prop::collection::btree_set(0u32..12, 0..6), 1..40),
        ) {
            let mut l = PictureLedger::default();
            let mut retired = BTreeSet::new();
            for (t, seqs) in steps.iter().enumerate() {
                let picture: Vec<Track> = seqs.iter().map(|&s| at(id(1, s), 0.0, 0.0, t as u64)).collect();
                l.update(t as u64 + 1, &picture, &[]);
                let live: Vec<u32> = picture.iter().map(|p| l.number(p.id).unwrap()).collect();
                prop_assert_eq!(live.iter().collect::<BTreeSet<_>>().len(), live.len());
                prop_assert!(live.iter().all(|n| !retired.contains(n)));
                retired.extend(l.dropped().iter().map(|d| d.number));
            }
        }

        /// Pre-flight L2: renames and merges drawn from each step's own identities, as the
        /// station's perception makes them (renames first, then drops, then new tracks). A rename
        /// carries its number, a merge keeps the smaller one and retires the other, a track no
        /// rename reaches takes a fresh number, and no retired number comes back.
        #[test]
        fn renames_carry_numbers_and_a_merge_keeps_the_smaller(
            steps in prop::collection::vec(
                (
                    prop::collection::vec((any::<prop::sample::Index>(), 0u32..12), 0..4),
                    prop::collection::btree_set(0u32..12, 0..3),
                    prop::collection::btree_set(0u32..12, 0..4),
                ),
                1..40,
            ),
        ) {
            let mut l = PictureLedger::default();
            let (mut held, mut gone_for_good, mut highest) = (BTreeSet::new(), BTreeSet::new(), 0u32);
            for (t, (moves, drops, births)) in steps.iter().enumerate() {
                let before: Vec<(u32, u32)> = held.iter().map(|&s| (s, l.number(id(1, s)).unwrap())).collect();
                let (mut renames, mut merges) = (Vec::new(), 0);
                for (pick, to) in moves {
                    if held.is_empty() {
                        break;
                    }
                    let from = *held.iter().nth(pick.index(held.len())).unwrap();
                    if from == *to {
                        continue;
                    }
                    held.remove(&from);
                    merges += usize::from(!held.insert(*to));
                    renames.push((id(1, from), id(1, *to)));
                }
                held.retain(|s| !drops.contains(s));
                held.extend(births);
                let picture: Vec<Track> = held.iter().map(|&s| at(id(1, s), 0.0, 0.0, t as u64)).collect();
                l.update(t as u64 + 1, &picture, &renames);

                let live: Vec<u32> = picture.iter().map(|p| l.number(p.id).unwrap()).collect();
                prop_assert_eq!(live.iter().collect::<BTreeSet<_>>().len(), live.len());
                prop_assert!(live.iter().all(|n| !gone_for_good.contains(n)));
                prop_assert_eq!(l.retired().len(), renames.len());
                prop_assert_eq!(l.retired().iter().flatten().count(), merges);
                for track in &picture {
                    // The numbers held before the step that this track's identity was reached from.
                    let from: Vec<u32> = before
                        .iter()
                        .filter(|&&(s, _)| renames.iter().fold(id(1, s), |at, &(o, n)| if o == at { n } else { at }) == track.id)
                        .map(|&(_, n)| n)
                        .collect();
                    let number = l.number(track.id).unwrap();
                    match from.iter().min() {
                        Some(&kept) => prop_assert_eq!(number, kept, "{:?} keeps the smallest", track.id),
                        None => prop_assert!(number > highest, "{:?} takes a fresh number", track.id),
                    }
                }
                let held_before: BTreeSet<u32> = before.iter().map(|&(_, n)| n).collect();
                let ended: Vec<u32> =
                    l.retired().iter().flatten().copied().chain(l.dropped().iter().map(|d| d.number)).collect();
                for n in &ended {
                    prop_assert!(held_before.contains(n) && !live.contains(n), "number {} ended", n);
                }
                gone_for_good.extend(ended);
                highest = highest.max(live.iter().copied().max().unwrap_or(0));
            }
        }
    }
}
