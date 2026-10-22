//! The stranded side (M2 spec §7.4; this plan's R13). A drone that has not heard the station for 10 s ranks itself and the
//! teammates it heard in the last 5 s: those holding no slot before those holding one, so custodians climb last, then by
//! heartbeat `value`, ties to the lower id. If it ranks lowest among those not climbed, it climbs to the top of the band and
//! carries on with its task. Every further 20 s without the station, the next-lowest climbs too, up to half the drones it
//! hears. A drone that hears no teammate ranks lowest of its own count, custodian or not: §7.4's exception. It descends only
//! when the station releases it, and never within 30 s of climbing. It reads its own inbox only.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{GROUND_STATION, Message, NodeId, Payload};
use skein_model::params::Helpers;
use std::collections::BTreeMap;

/// Ticks without the station before the first climb (10 s).
pub const CLIMB_AFTER_TICKS: u64 = 100;
/// Each further climb waits this many more ticks without the station (20 s).
pub const CLIMB_EVERY_TICKS: u64 = 200;
/// A climbed drone never descends within this many ticks of climbing (30 s).
pub const CLIMB_MIN_TICKS: u64 = 300;
/// A teammate counts as heard while its newest heartbeat is at most this many ticks old (5 s, `radio.contact_s`).
pub const HEARD_TICKS: u64 = 50;
/// A relay plan releases only while it is at most this many ticks old (15 s).
pub const PLAN_LIVE_TICKS: u64 = 150;

/// A teammate as this drone last heard it: its heartbeat's position, sent tick, value and climbed flag, and whether it
/// reported a slot it holds or hands over (`held`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Teammate {
    pub pos: Vec3,
    pub sent_tick: u64,
    pub value: f64,
    pub climbed: bool,
    pub holding: bool,
}

/// When this drone climbed, its rank among those not yet climbed (the climbers before it), and the drones it heard
/// (itself included). Both counts saturate at 255.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Climb {
    pub tick: u64,
    pub rank: u8,
    pub heard: u8,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Stranded {
    teammates: BTreeMap<NodeId, Teammate>,
    climb: Option<Climb>,
    /// The newest plan heard from the station: its seq, sent tick, and whether its release list names this drone.
    plan: Option<(u32, u64, bool)>,
}

impl Stranded {
    pub fn climb(&self) -> Option<Climb> {
        self.climb
    }

    /// The teammates heard within `HEARD_TICKS`, as of the latest `step`.
    pub fn teammates(&self) -> &BTreeMap<NodeId, Teammate> {
        &self.teammates
    }

    /// Note the teammates' heartbeats and the station's newest relay plan in this drone's own inbox.
    pub fn hear(&mut self, inbox: &[Message], me: NodeId) {
        for m in inbox {
            match &m.payload {
                Payload::RelayPlan(p)
                    if m.from == GROUND_STATION && self.plan.is_none_or(|(s, _, _)| p.seq >= s) =>
                {
                    self.plan = Some((p.seq, m.sent_tick, p.release.contains(&me)));
                }
                _ if m.from != GROUND_STATION && m.from != me => {
                    if let Some(hb) = m.payload.heartbeat()
                        && self
                            .teammates
                            .get(&m.from)
                            .is_none_or(|t| m.sent_tick >= t.sent_tick)
                    {
                        self.teammates.insert(
                            m.from,
                            Teammate {
                                pos: hb.pos,
                                sent_tick: m.sent_tick,
                                value: hb.value,
                                climbed: hb.climbed,
                                holding: hb.held.is_some(),
                            },
                        );
                    }
                }
                _ => {}
            }
        }
    }

    /// Climb or descend at `now` (R13, with holders ranked after every drone holding no slot): `holding` is whether this
    /// drone holds or hands over a slot, `own_value` its heartbeat value. Returns whether this drone is climbed after it.
    pub fn step(
        &mut self,
        now: u64,
        me: NodeId,
        holding: bool,
        own_value: f64,
        heard_station: Option<u64>,
        helpers: Helpers,
    ) -> bool {
        self.teammates
            .retain(|_, t| now.saturating_sub(t.sent_tick) <= HEARD_TICKS);
        if let Some(c) = self.climb {
            let released = self.plan.is_some_and(|(_, sent, named)| {
                named && now.saturating_sub(sent) <= PLAN_LIVE_TICKS
            });
            if released && now >= c.tick + CLIMB_MIN_TICKS {
                self.climb = None;
            }
            return self.climb.is_some();
        }
        let quiet = now.saturating_sub(heard_station.unwrap_or(0));
        if helpers != Helpers::Climb || quiet < CLIMB_AFTER_TICKS {
            return false;
        }
        let allowed = 1 + (quiet - CLIMB_AFTER_TICKS) / CLIMB_EVERY_TICKS;
        let group = self.teammates.len() as u64 + 1;
        let climbed = self.teammates.values().filter(|t| t.climbed).count() as u64;
        if climbed >= allowed.min((group / 2).max(1)) {
            return false;
        }
        // Lowest by (holding a slot, value, id) among those not climbed.
        let below = self.teammates.iter().any(|(&id, t)| {
            !t.climbed
                && t.holding
                    .cmp(&holding)
                    .then(t.value.total_cmp(&own_value))
                    .then(id.cmp(&me))
                    .is_lt()
        });
        if !below {
            let count = |n: u64| u8::try_from(n).unwrap_or(u8::MAX);
            self.climb = Some(Climb {
                tick: now,
                rank: count(climbed),
                heard: count(group),
            });
        }
        self.climb.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::geom::Vec2;
    use skein_model::msg::{Dest, Heartbeat, Held, RelayPlan, SlotId, TrackId};
    use skein_model::view::Activity;

    fn beat(from: NodeId, sent_tick: u64, value: f64, climbed: bool) -> Message {
        Message {
            from,
            seq: 0,
            to: Dest::Broadcast,
            sent_tick,
            payload: Payload::Heartbeat(Heartbeat {
                pos: Vec3::new(0.0, 0.0, 500.0),
                vel: Vec3::ZERO,
                activity: Activity::Search,
                held: None,
                heard_station: Some(0),
                intent_version: 0,
                climbed,
                value,
                guarded: false,
            }),
        }
    }
    fn plan(sent_tick: u64, seq: u32, release: Vec<NodeId>) -> Message {
        Message {
            from: GROUND_STATION,
            seq: 0,
            to: Dest::Broadcast,
            sent_tick,
            payload: Payload::RelayPlan(RelayPlan { seq, release }),
        }
    }
    /// `beat`, from a drone that holds a slot.
    fn holding(mut m: Message) -> Message {
        if let Payload::Heartbeat(hb) = &mut m.payload {
            hb.held = Some(Held {
                slot: SlotId {
                    track: TrackId {
                        origin: m.from,
                        seq: 0,
                    },
                    index: 0,
                },
                pos: Vec2::ZERO,
                handover: false,
            });
        }
        m
    }
    /// Drone `me` with value `mine`, hearing teammates `(id, value, climbed)` every tick, the station last heard at tick 0.
    fn at(me: NodeId, mine: f64, mates: &[(NodeId, f64, bool)], now: u64) -> Option<Climb> {
        let mates: Vec<_> = mates.iter().map(|&(id, v, c)| (id, false, v, c)).collect();
        ranked(me, false, mine, &mates, now)
    }
    /// As `at`, with whether each holds a slot: `me` when `held`, each teammate `(id, holding, value, climbed)`.
    fn ranked(
        me: NodeId,
        held: bool,
        mine: f64,
        mates: &[(NodeId, bool, f64, bool)],
        now: u64,
    ) -> Option<Climb> {
        let mut s = Stranded::default();
        let inbox: Vec<Message> = mates
            .iter()
            .map(|&(id, h, v, c)| {
                let m = beat(id, now - 1, v, c);
                if h { holding(m) } else { m }
            })
            .collect();
        s.hear(&inbox, me);
        s.step(now, me, held, mine, Some(0), Helpers::Climb);
        s.climb()
    }

    #[test]
    fn the_lowest_value_climbs_10_s_after_the_station_was_last_heard_ties_to_the_lower_id() {
        let mates = [(2, 0.4, false), (3, 0.2, false)];
        assert_eq!(at(1, 0.2, &mates, 99), None, "9.9 s");
        assert!(
            at(1, 0.2, &mates, 100).is_some(),
            "lowest, tying 3 by the lower id"
        );
        assert_eq!(at(3, 0.2, &[(1, 0.2, false), (2, 0.4, false)], 100), None);
        assert_eq!(at(2, 0.4, &[(1, 0.2, false), (3, 0.2, false)], 100), None);
    }

    #[test]
    fn the_next_lowest_climbs_every_20_s_up_to_half_the_drones_it_hears() {
        // Five drones: the cap is ⌊5/2⌋ = 2 climbers. Drone 1 is climbed.
        let mates = [
            (1, 0.1, true),
            (3, 0.5, false),
            (4, 0.6, false),
            (5, 0.7, false),
        ];
        assert_eq!(at(2, 0.3, &mates, 299), None, "one allowed before 30 s");
        assert!(at(2, 0.3, &mates, 300).is_some(), "the next-lowest at 30 s");
        let two = [
            (1, 0.1, true),
            (2, 0.3, true),
            (4, 0.6, false),
            (5, 0.7, false),
        ];
        assert_eq!(at(3, 0.5, &two, 900), None, "never past half");
    }

    #[test]
    fn a_drone_holding_a_slot_climbs_after_every_searcher_whatever_its_value() {
        // §7.4 orders the climb so custodians climb last: drone 1 holds a slot at a value below searcher 2's.
        assert_eq!(
            ranked(1, true, 0.1, &[(2, false, 0.9, false)], 100),
            None,
            "the custodian ranks after the searcher"
        );
        assert!(
            ranked(2, false, 0.9, &[(1, true, 0.1, false)], 100).is_some(),
            "the searcher climbs first"
        );
        // Among holders, the lower value climbs, then the lower id.
        assert!(ranked(3, true, 0.1, &[(1, true, 0.4, false)], 100).is_some());
        assert_eq!(ranked(3, true, 0.1, &[(1, true, 0.1, false)], 100), None);
    }

    #[test]
    fn a_drone_that_hears_no_teammate_climbs_at_10_s_whatever_its_value() {
        assert!(
            ranked(4, true, 50.0, &[], 100).is_some(),
            "a deaf custodian: §7.4's exception"
        );
    }

    #[test]
    fn the_station_and_the_drone_itself_are_no_teammates() {
        let mut s = Stranded::default();
        s.hear(
            &[
                beat(GROUND_STATION, 99, 0.0, false),
                beat(1, 99, 0.0, false),
            ],
            1,
        );
        assert!(s.teammates().is_empty());
        s.hear(&[holding(beat(2, 99, 0.5, false))], 1);
        assert!(s.teammates()[&2].holding);
    }

    #[test]
    fn a_climbed_drone_descends_only_on_a_live_release_and_never_within_30_s() {
        let mut s = Stranded::default();
        s.step(100, 1, false, 0.1, Some(0), Helpers::Climb);
        assert!(s.climb().is_some());
        s.hear(&[plan(150, 1, vec![1])], 1);
        assert!(
            s.step(399, 1, false, 0.1, Some(390), Helpers::Climb),
            "29.9 s after climbing, on a plan 24.9 s old"
        );
        assert!(
            s.step(300 + 150, 1, false, 0.1, Some(440), Helpers::Climb),
            "the plan from 150 is 30 s old: not live"
        );
        s.hear(&[plan(455, 2, vec![1])], 1);
        assert!(
            !s.step(460, 1, false, 0.1, Some(450), Helpers::Climb),
            "released, live and 36 s after climbing"
        );
        s.hear(&[plan(470, 3, vec![2])], 1);
        assert!(!s.step(480, 1, false, 0.1, Some(470), Helpers::Climb));
    }

    #[test]
    fn a_live_release_waits_for_30_s_after_the_climb() {
        let mut s = Stranded::default();
        assert!(s.step(100, 1, false, 0.1, Some(0), Helpers::Climb));
        // A plan releasing drone 1, live from tick 390 to 540: only the 30 s minimum keeps it climbed until tick 400.
        s.hear(&[plan(390, 1, vec![1])], 1);
        assert!(
            s.step(391, 1, false, 0.1, Some(390), Helpers::Climb),
            "released and live, 29.1 s"
        );
        assert!(
            s.step(399, 1, false, 0.1, Some(390), Helpers::Climb),
            "released and live, 29.9 s"
        );
        assert!(
            !s.step(400, 1, false, 0.1, Some(390), Helpers::Climb),
            "30 s"
        );
        assert_eq!(s.climb(), None);
    }

    #[test]
    fn without_helpers_no_drone_climbs() {
        let mut s = Stranded::default();
        assert!(!s.step(10_000, 1, false, 0.0, Some(0), Helpers::None));
    }
}
