//! The stranded side (M2 spec §7.4; this plan's R13). A drone that has not heard the station for 10 s ranks itself and the
//! teammates it heard in the last 5 s: those holding no slot before those holding one, so custodians climb last, then by
//! heartbeat `value`, ties to the lower id. If it ranks lowest among those not climbed, it climbs to the top of the band and
//! carries on with its task. Every further 20 s without the station, the next-lowest climbs too, up to half the drones it
//! hears. A drone that hears no teammate ranks lowest of its own count, custodian or not: §7.4's exception. It descends only
//! when the station releases it, and never within 30 s of climbing. It reads its own inbox only.
//!
//! **Without the station** (§7.4 as amended 2026-11-20) is wider than "has not heard the station", its first text. The
//! station's transmit budget is 6 dB over a drone's (§6.3), so a drone can hear the station that cannot hear it: silent to
//! the station, cut off (§7.2), and by its own inbox still in contact. A team in that band never climbed, and one such
//! drone at the lowest value kept the teammates that had lost the station waiting on it (219 s and 175 s on the stranded
//! drafts). The station's heartbeat lists the transmitters the station hears. While it names neither this drone nor a
//! teammate this drone hears, the station hears none of them, whatever this drone hears: it is without the station from
//! the first such heartbeat.
//!
//! **The relay** (§7.4). A climbed drone that hears a teammate and that the station's heartbeat names, itself and not
//! merely a teammate, is the team's only path to the operator. It is the relay: it holds its horizontal position,
//! makes no custody bid and gives up any slot it holds (`custody.rs`). It stays the relay until it starts down on a
//! release, or until the station has not named it for `RELAY_LAPSE_TICKS`; through that time it holds. Before the
//! station names it, and with no teammate in hearing (§7.4's deaf drone), it carries on with its task. In the first
//! `CLIMB_MIN_TICKS` of a climb made with a teammate in hearing it makes no new bid either, so it does not take a slot
//! it would hand back within seconds. On the adopted Stranded site, without this, a lone climber on custody followed
//! its vehicle out of its link in 22 of 100 seeds.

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
/// A relay the station has not named for this many ticks is one no longer (10 s): the time after which a drone counts
/// itself without the station (`CLIMB_AFTER_TICKS`), and 20 s before the next drone would climb.
pub const RELAY_LAPSE_TICKS: u64 = 100;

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
    /// While the station's heartbeats list neither this drone nor a teammate it hears: the sent tick of the first of them.
    unheard_since: Option<u64>,
    /// While climbed: the sent tick of the newest station heartbeat whose neighbor table names this drone itself.
    named: Option<u64>,
}

impl Stranded {
    pub fn climb(&self) -> Option<Climb> {
        self.climb
    }

    /// Whether this drone is the team's relay at `now` (§7.4): climbed, hearing a teammate to relay for, and named by the
    /// station's heartbeat within `RELAY_LAPSE_TICKS`. Before the station names it, once it has not for that long, with
    /// no teammate heard, and from the tick it starts down, it is not.
    pub fn relay(&self, now: u64) -> bool {
        // `named` is held only while climbed: set by a heartbeat heard climbed, cleared on the way down.
        !self.teammates.is_empty()
            && self
                .named
                .is_some_and(|t| now.saturating_sub(t) <= RELAY_LAPSE_TICKS)
    }

    /// Whether this drone may make a new custody bid at `now`: not while it is the relay, and not in the first
    /// `CLIMB_MIN_TICKS` of a climb made with a teammate in hearing, the time the climb is given to make it one.
    pub fn may_bid(&self, now: u64) -> bool {
        match self.climb {
            Some(c) if !self.teammates.is_empty() => {
                !self.relay(now) && now >= c.tick + CLIMB_MIN_TICKS
            }
            _ => true,
        }
    }

    /// The teammates heard within `HEARD_TICKS`, as of the latest `step`.
    pub fn teammates(&self) -> &BTreeMap<NodeId, Teammate> {
        &self.teammates
    }

    /// Since when the station's heartbeats have shown that it hears neither this drone nor a teammate this drone hears;
    /// `None` while its newest heartbeat lists one of them, or carries no radio report.
    pub fn unheard_since(&self) -> Option<u64> {
        self.unheard_since
    }

    /// Note the teammates' heartbeats, the station's newest relay plan and whom the station's heartbeats list, in this
    /// drone's own inbox.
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
        // After the teammates, the station's heartbeats in the order sent: each lists the transmitters the station hears. A
        // heartbeat without a radio report (the ideal channel) is contact, as any message from the station was.
        for m in inbox
            .iter()
            .filter(|m| m.from == GROUND_STATION && m.payload.heartbeat().is_some())
        {
            let hears_us = m.payload.radio_report().is_none_or(|r| {
                r.neighbors
                    .iter()
                    .any(|n| n.node == me || self.teammates.contains_key(&n.node))
            });
            if hears_us {
                self.unheard_since = None;
            } else if self.unheard_since.is_none() {
                self.unheard_since = Some(m.sent_tick);
            }
            // The station hearing this drone itself is what makes a climbed drone the relay.
            let names_me = m
                .payload
                .radio_report()
                .is_some_and(|r| r.neighbors.iter().any(|n| n.node == me));
            if names_me && self.climb.is_some() {
                // The engine delivers an inbox in the order sent, so the heartbeat read last is the newest and the `max`
                // changes nothing there: it holds the field to its meaning for an inbox in any order. No test tells the
                // two apart (the review's mutant Y1, equivalent under that order).
                self.named = Some(self.named.map_or(m.sent_tick, |t| t.max(m.sent_tick)));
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
                self.named = None;
            }
            return self.climb.is_some();
        }
        // Without the station since it was last heard, or since its heartbeats began to list none of this drone's side.
        let heard = heard_station.unwrap_or(0);
        let quiet = now.saturating_sub(self.unheard_since.map_or(heard, |u| u.min(heard)));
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
    use skein_model::radio_observation::{RadioNeighbor, RadioReport};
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

    /// The station's heartbeat sent at `sent_tick`, its radio listing `hears` as the transmitters it hears; with `None`, a
    /// heartbeat without a radio report, as on the ideal channel.
    fn station(sent_tick: u64, hears: Option<&[NodeId]>) -> Message {
        let mut m = beat(GROUND_STATION, sent_tick, 0.0, false);
        if let (Payload::Heartbeat(heartbeat), Some(hears)) = (m.payload.clone(), hears) {
            m.payload = Payload::RadioHeartbeat {
                heartbeat,
                radio: RadioReport {
                    neighbors: hears
                        .iter()
                        .map(|&node| RadioNeighbor {
                            node,
                            received_dbm: -80.0,
                            heard_tick: sent_tick,
                        })
                        .collect(),
                    ..RadioReport::default()
                },
            };
        }
        m
    }

    /// Drone 1, at the lowest value, hears teammates 2 and 3 every tick. It also hears every heartbeat of the station, sent at
    /// ticks ≡ 0 mod 10 and heard a tick later, each listing `hears(sent_tick)`; `extra(now)` is whatever else it hears from
    /// the station. It has heard the station as of each message. Returns the tick it climbs at, if by `until`.
    fn hearing(
        until: u64,
        hears: impl Fn(u64) -> Option<Vec<NodeId>>,
        extra: impl Fn(u64) -> Option<Message>,
    ) -> Option<u64> {
        let mut s = Stranded::default();
        let mut heard = None;
        for now in 1..=until {
            let mut inbox = vec![beat(2, now - 1, 0.5, false), beat(3, now - 1, 0.6, false)];
            if (now - 1).is_multiple_of(10) {
                inbox.push(station(now - 1, hears(now - 1).as_deref()));
            }
            inbox.extend(extra(now));
            if let Some(newest) = inbox
                .iter()
                .filter(|m| m.from == GROUND_STATION)
                .map(|m| m.sent_tick)
                .max()
            {
                heard = Some(newest);
            }
            s.hear(&inbox, 1);
            if s.step(now, 1, false, 0.1, heard, Helpers::Climb) {
                return Some(now);
            }
        }
        None
    }

    /// The late climb on the stranded drafts (800 x 500 m, seed 99: 219 s; 800 x 600 m, seed 71: 175 s). The station's
    /// transmit budget is 6 dB over a drone's, so a drone can hear the station that cannot hear it, and it kept counting
    /// itself in contact. The station's heartbeat lists the transmitters the station hears: once it names neither the drone
    /// nor a teammate the drone hears, the station hears none of them.
    #[test]
    fn a_drone_the_station_does_not_hear_is_without_it_10_s_on_though_it_hears_the_station() {
        // The station lists teammate 2 through its heartbeat of tick 200, and nobody from 210.
        let quiet_from_210 = |sent: u64| Some(if sent <= 200 { vec![2] } else { vec![] });
        assert_eq!(hearing(309, quiet_from_210, |_| None), None, "9.9 s");
        assert_eq!(hearing(310, quiet_from_210, |_| None), Some(310), "10 s");
        // A drone it lists that this drone does not hear is no path either.
        let a_stranger = |sent: u64| Some(if sent <= 200 { vec![2] } else { vec![7] });
        assert_eq!(hearing(310, a_stranger, |_| None), Some(310));
    }

    #[test]
    fn a_drone_is_in_contact_while_the_station_lists_it_or_a_teammate_it_hears() {
        assert_eq!(hearing(2000, |_| Some(vec![1]), |_| None), None, "itself");
        assert_eq!(
            hearing(2000, |_| Some(vec![3, 7]), |_| None),
            None,
            "teammate 3, the relay"
        );
        // The ideal channel's heartbeat has no radio report: hearing the station is contact, as before.
        assert_eq!(hearing(2000, |_| None, |_| None), None);
    }

    #[test]
    fn one_heartbeat_listing_a_teammate_ends_the_count_and_the_next_without_starts_it_again() {
        // Nobody listed from 210, teammate 3 at 250, nobody again from 260: 10 s after 260, not after 210.
        let hears = |sent: u64| {
            Some(if sent <= 200 || sent == 250 {
                vec![3]
            } else {
                vec![]
            })
        };
        assert_eq!(hearing(359, hears, |_| None), None);
        assert_eq!(hearing(360, hears, |_| None), Some(360));
    }

    /// Only the station's heartbeat says whom it hears. Its other messages, here a relay plan every 5 s, neither count as
    /// contact while its heartbeats list nobody, nor end the count.
    #[test]
    fn other_station_messages_do_not_stand_in_for_a_heartbeat_that_lists_the_drone() {
        let nobody = |sent: u64| Some(if sent <= 200 { vec![2] } else { vec![] });
        let plans = |now: u64| (now % 50 == 3).then(|| plan(now - 1, 1, vec![]));
        assert_eq!(hearing(309, nobody, plans), None);
        assert_eq!(hearing(310, nobody, plans), Some(310));
    }

    /// Drone 1, climbed at tick 100 at the lowest value; `mate`: hearing teammate 2 then.
    fn climbed(mate: bool) -> Stranded {
        let mut s = Stranded::default();
        if mate {
            s.hear(&[beat(2, 99, 0.5, false)], 1);
        }
        assert!(s.step(100, 1, false, 0.1, Some(0), Helpers::Climb));
        s
    }

    /// One more tick for drone 1: it hears teammate 2's heartbeat of the tick before (if `mate`) and `more`, then steps.
    /// Returns whether it is climbed after it.
    fn tick(s: &mut Stranded, now: u64, mate: bool, more: &[Message]) -> bool {
        let mut inbox = more.to_vec();
        if mate {
            inbox.push(beat(2, now - 1, 0.5, false));
        }
        s.hear(&inbox, 1);
        s.step(now, 1, false, 0.1, Some(now - 1), Helpers::Climb)
    }

    /// §7.4's relay: a climbed drone the station's heartbeat names. On the adopted Stranded site a lone climber on custody
    /// followed its vehicle out of its link in 22 of 100 seeds, and the team was cut off for about 50 s each time.
    #[test]
    fn a_climbed_drone_the_station_names_is_the_relay_until_10_s_without_being_named() {
        let mut s = climbed(true);
        for now in 101..=120 {
            tick(&mut s, now, true, &[]);
            assert!(!s.relay(now), "not named yet, tick {now}");
        }
        // The station's heartbeat of tick 120 lists teammate 2: the team is heard, but not through this drone.
        tick(&mut s, 121, true, &[station(120, Some(&[2]))]);
        assert!(!s.relay(121), "a teammate named is not this drone named");
        tick(&mut s, 131, true, &[station(130, Some(&[1, 2]))]);
        assert!(s.relay(131), "named by the heartbeat of tick 130");
        for now in 132..=230 {
            tick(&mut s, now, true, &[]);
            assert!(s.relay(now), "tick {now}");
        }
        tick(&mut s, 231, true, &[]);
        assert!(!s.relay(231), "10.1 s since the heartbeat that named it");
        tick(&mut s, 232, true, &[station(231, Some(&[1]))]);
        assert!(s.relay(232), "named again");
    }

    #[test]
    fn only_a_climbed_drone_that_hears_a_teammate_is_a_relay() {
        // Named while not climbed, then climbing: the naming from before the climb does not count.
        let mut s = Stranded::default();
        s.hear(&[beat(2, 99, 0.5, false), station(99, Some(&[1]))], 1);
        assert!(!s.step(100, 1, false, 0.1, Some(99), Helpers::Climb));
        assert!(!s.relay(100), "not climbed");
        s.hear(&[beat(2, 198, 0.5, false)], 1);
        assert!(s.step(199, 1, false, 0.1, Some(99), Helpers::Climb));
        assert!(
            !s.relay(199),
            "climbed 10 s after tick 99, and not named since"
        );
        // §7.4's deaf drone hears no teammate: named or not, it has nobody to relay for.
        let mut s = climbed(false);
        tick(&mut s, 101, false, &[station(100, Some(&[1]))]);
        assert!(!s.relay(101), "no teammate heard");
        // A teammate last heard 5.1 s ago is not heard.
        let mut s = climbed(true);
        tick(&mut s, 101, false, &[station(100, Some(&[1]))]);
        assert!(s.relay(101), "teammate 2 heard 0.2 s ago");
        for now in 102..=150 {
            tick(&mut s, now, false, &[station(now - 1, Some(&[1]))]);
        }
        assert!(!s.relay(150), "teammate 2's last heartbeat is 5.1 s old");
    }

    #[test]
    fn a_released_drone_that_starts_down_is_no_relay() {
        let mut s = climbed(true);
        tick(&mut s, 101, true, &[station(100, Some(&[1]))]);
        assert!(s.relay(101));
        // Released by a live plan, it starts down at its 30 s; the station still names it.
        for now in 102..=399 {
            let named = station(now - 1, Some(&[1]));
            assert!(tick(&mut s, now, true, &[named, plan(now - 1, 1, vec![1])]));
            assert!(s.relay(now), "tick {now}");
        }
        assert!(!tick(&mut s, 400, true, &[station(399, Some(&[1]))]));
        assert!(!s.relay(400), "on its way down");
        assert!(s.may_bid(400), "and free to bid");
    }

    /// A drone that climbs with a teammate in hearing makes no new custody bid while it is the relay, nor in the 30 s the
    /// climb is given to make it one: on the adopted site half the climbers took a slot before their link came up.
    #[test]
    fn a_climbed_drone_with_a_teammate_makes_no_new_bid_for_30_s_or_while_it_is_the_relay() {
        assert!(Stranded::default().may_bid(50), "not climbed");
        let mut s = climbed(true);
        for now in 101..=399 {
            tick(&mut s, now, true, &[]);
            assert!(!s.may_bid(now), "tick {now}");
        }
        tick(&mut s, 400, true, &[]);
        assert!(
            s.may_bid(400),
            "30 s, never named: the climb did not make it the relay"
        );
        tick(&mut s, 401, true, &[station(400, Some(&[1]))]);
        assert!(!s.may_bid(401), "the relay");
        assert!(
            climbed(false).may_bid(100),
            "no teammate heard: nobody to relay for"
        );
    }

    /// The 30 s without a new bid ask who is in hearing now, not who was at the climb (§7.4 as amended on 2026-11-20). A
    /// drone that climbed alone and hears a teammate 5 s on has a team to relay for, and is barred. One that climbed
    /// beside a teammate and last heard it 5.1 s ago has none, and may bid at once.
    #[test]
    fn the_30_s_without_a_new_bid_ask_who_is_in_hearing_now_not_at_the_climb() {
        let mut s = climbed(false);
        assert_eq!(s.climb().map(|c| c.heard), Some(1), "it climbed alone");
        assert!(s.may_bid(149));
        tick(&mut s, 150, true, &[]);
        assert!(!s.may_bid(150), "a teammate in hearing since");
        let mut s = climbed(true);
        assert_eq!(s.climb().map(|c| c.heard), Some(2), "beside teammate 2");
        // Teammate 2 was last heard at tick 99.
        for now in 101..=99 + HEARD_TICKS {
            tick(&mut s, now, false, &[]);
            assert!(!s.may_bid(now), "tick {now}");
        }
        tick(&mut s, 100 + HEARD_TICKS, false, &[]);
        assert!(
            s.may_bid(100 + HEARD_TICKS),
            "5.1 s since its last heartbeat"
        );
    }

    /// A station heartbeat is judged against the teammates heard as of the same inbox, whatever its place in it: a
    /// teammate first heard beside the heartbeat that lists it is one of this drone's side.
    #[test]
    fn a_teammate_first_heard_beside_the_stations_heartbeat_counts_for_that_heartbeat() {
        let mut s = Stranded::default();
        s.hear(&[station(100, Some(&[2])), beat(2, 100, 0.5, false)], 1);
        assert_eq!(s.unheard_since(), None, "the station hears teammate 2");
        let mut s = Stranded::default();
        s.hear(&[station(100, Some(&[2]))], 1);
        assert_eq!(
            s.unheard_since(),
            Some(100),
            "not vacuous: with no teammate 2 in hearing, the station hears none of this drone's side"
        );
    }

    #[test]
    fn without_helpers_no_drone_climbs() {
        let mut s = Stranded::default();
        assert!(!s.step(10_000, 1, false, 0.0, Some(0), Helpers::None));
    }
}
