//! M0 patrol: fly random waypoints inside the current patrol area and report position at 1 Hz.
//! Since M1a the drone also tracks what its sensor sees and reports its tracks at 2 Hz. Since M2c it
//! holds, advertises and relays the operator's intent (`IntentSync`) without acting on it.

use crate::DroneAutonomy;
use crate::contact::{Own, StationContact, heartbeat};
use crate::custody::value_of;
use crate::intent::IntentSync;
use crate::radio::RadioState;
use crate::track::{Perception, Role};
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, GROUND_STATION, PatrolArea, Payload};
use skein_model::view::{
    Activity, DecisionRecord, Intents, LocalView, MotionCommand, Outgoing, Reason,
};

pub const ARRIVAL_RADIUS_M: f64 = 40.0;
pub const HEARTBEAT_PERIOD_TICKS: u64 = 10;
pub const EDGE_MARGIN_M: f64 = 200.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PatrolBrain {
    area: PatrolArea,
    area_seq: Option<u64>,
    waypoint: Option<Vec2>,
    record: DecisionRecord,
    perception: Perception,
    /// What this drone has heard from the ground station, for its heartbeat.
    contact: StationContact,
    radio: Option<RadioState>,
    /// Whether the terrain guard acted since this drone's last heartbeat: set every tick, cleared when one is sent.
    guard_latch: bool,
    /// The operator's intent and its anti-entropy state: a patrol drone holds, advertises and relays the newest
    /// station-authored copy, and never acts on it (this plan's R6).
    sync: IntentSync,
}

impl PatrolBrain {
    pub fn new(area: PatrolArea) -> Self {
        Self {
            area,
            area_seq: None,
            waypoint: None,
            record: DecisionRecord::default(),
            perception: Perception::new(Role::Drone),
            contact: StationContact::default(),
            radio: None,
            guard_latch: false,
            sync: IntentSync::default(),
        }
    }

    /// The operator's intent as this drone holds it, for its heartbeat and its re-sends only.
    pub fn intent(&self) -> &MissionIntent {
        self.sync.intent()
    }

    pub fn area(&self) -> PatrolArea {
        self.area
    }

    pub fn waypoint(&self) -> Option<Vec2> {
        self.waypoint
    }

    /// This drone's tracks and fusion state.
    pub fn perception(&self) -> &Perception {
        &self.perception
    }

    pub fn radio_report(&self) -> Option<&skein_model::radio_observation::RadioReport> {
        self.radio.as_ref().map(RadioState::report)
    }

    pub fn heard_station(&self) -> Option<u64> {
        self.contact.heard()
    }

    fn change(&mut self, tick: u64, reason: Reason) {
        self.record.reason = reason;
        self.record.last_change_tick = tick;
    }
}

impl DroneAutonomy for PatrolBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        self.guard_latch |= view.guarded;
        self.contact.hear(view.inbox);
        self.sync.hear(view.inbox);
        if let Some(observation) = view.radio_observation {
            self.radio.get_or_insert_with(RadioState::default).update(
                view.tick,
                view.dt,
                view.radio.noise_floor_dbm,
                observation,
                view.inbox,
            );
        }
        for msg in view.inbox {
            if msg.from != GROUND_STATION {
                continue;
            }
            if let Payload::PatrolArea { area, seq } = msg.payload
                && self.area_seq.is_none_or(|s| seq > s)
            {
                self.area = area;
                self.area_seq = Some(seq);
                self.waypoint = None;
                self.change(view.tick, Reason::NewPatrolArea);
            }
        }

        let here = view.nav.pos.horiz();
        if let Some(wp) = self.waypoint
            && (wp - here).norm() < ARRIVAL_RADIUS_M
        {
            self.waypoint = None;
            self.change(view.tick, Reason::ReachedWaypoint);
        }

        let waypoint = match self.waypoint {
            Some(wp) => wp,
            None => {
                let mut rng = view.rng();
                let radius = self.area.radius * rng.unit().sqrt();
                let theta = TAU * rng.unit();
                let candidate = self.area.center + Vec2::from_heading(theta) * radius;
                let wp = view.map.terrain.clamp_with_margin(candidate, EDGE_MARGIN_M);
                if self.record.activity == Activity::Idle {
                    self.change(view.tick, Reason::Started);
                }
                self.record.activity = Activity::Patrol;
                self.waypoint = Some(wp);
                wp
            }
        };
        self.record.target = Some(waypoint);
        out.motion = Some(MotionCommand {
            goal: waypoint,
            agl: view.params.search_agl,
            speed: view.params.cruise_speed,
        });

        if (view.tick + u64::from(view.id)).is_multiple_of(HEARTBEAT_PERIOD_TICKS) {
            if let Some(i) = self.sync.resend(view.tick) {
                out.outbox.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::Intent(i),
                });
            }
            out.outbox.push(heartbeat(
                view,
                Own {
                    activity: self.record.activity,
                    held: None,
                    intent_version: self.sync.intent().version,
                    climbed: false,
                    value: value_of(&self.record),
                    guarded: self.guard_latch,
                },
                self.contact,
                self.radio_report(),
            ));
            self.guard_latch = false;
        }
        self.perception.step_drone(view);
        // Without custody allocation (M1b) every drone reports every track it observes.
        self.perception.reports(view, |_| true, &mut out.outbox);
        out.record = self.record.clone();
    }
}
