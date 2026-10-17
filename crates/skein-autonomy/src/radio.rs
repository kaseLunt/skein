//! Classification and the station's measured region, using only own measurements and messages.

use crate::patrol::HEARTBEAT_PERIOD_TICKS;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::mission::CellGrid;
use skein_model::msg::{Message, NodeId};
use skein_model::params::TrackingParams;
use skein_model::radio_observation::{RadioMeasurement, RadioObservation, RadioReport};
use std::collections::{BTreeMap, BTreeSet};

pub const RAISED_DB: f64 = 6.0;
pub const REGION_CELL_M: f64 = 500.0;
pub const REGION_AGE_S: f64 = 60.0;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RadioState {
    measurements: Vec<RadioMeasurement>,
    heartbeats: Vec<HeardHeartbeat>,
    last_heartbeat: Option<u64>,
    report: RadioReport,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct HeardHeartbeat {
    node: NodeId,
    sent_tick: u64,
    received_tick: u64,
}

impl RadioState {
    pub fn report(&self) -> &RadioReport {
        &self.report
    }

    pub fn update(
        &mut self,
        now: u64,
        dt: f64,
        floor_dbm: f64,
        observation: &RadioObservation,
        inbox: &[Message],
    ) {
        self.update_retaining(now, dt, floor_dbm, observation, inbox, 0);
    }

    /// The station also derives contact confirmation from this received-heartbeat history. Keep
    /// its contact horizon when longer than the classifier's two windows; no new timer is stored.
    pub(crate) fn update_retaining(
        &mut self,
        now: u64,
        dt: f64,
        floor_dbm: f64,
        observation: &RadioObservation,
        inbox: &[Message],
        retain_ticks: u64,
    ) {
        if let Some(sample) = observation.measurement
            && sample.noise_dbm.is_finite()
            && sample.tick <= now
            && self
                .measurements
                .last()
                .is_none_or(|old| sample.tick > old.tick)
        {
            if self.measurements.len() == 3 {
                self.measurements.remove(0);
            }
            self.measurements.push(sample);
        }
        let window = TrackingParams::ticks(10.0, dt);
        self.heartbeats
            .retain(|h| now.saturating_sub(h.received_tick) < (2 * window).max(retain_ticks));
        for msg in inbox {
            if msg.payload.heartbeat().is_some()
                && !self.heartbeats.iter().any(|h| {
                    h.node == msg.from
                        && h.sent_tick == msg.sent_tick
                        && now.saturating_sub(h.received_tick) < 2 * window
                })
            {
                self.heartbeats.push(HeardHeartbeat {
                    node: msg.from,
                    sent_tick: msg.sent_tick,
                    received_tick: now,
                });
                self.last_heartbeat = Some(now);
            }
        }
        let robust = (self.measurements.len() == 3).then(|| {
            self.measurements
                .iter()
                .map(|m| m.noise_dbm)
                .fold(f64::INFINITY, f64::min)
        });
        self.report.noise_dbm = robust.map(round_db);
        self.report.measured_tick = self.measurements.last().map(|m| m.tick);
        self.report.window_start_tick =
            robust.and_then(|_| self.measurements.first().map(|m| m.tick));
        self.report.jammed = robust.is_some_and(|n| n - floor_dbm >= RAISED_DB)
            && self.poor_delivery(now, dt, window);
        self.report.neighbors.clone_from(&observation.neighbors);
    }

    /// A heard contact has lasted one heartbeat period, or a heartbeat sent after its return has
    /// arrived. Reconstruct the current episode from received evidence, including after restore.
    /// Delayed or repeated older heartbeats cannot confirm a return.
    pub(crate) fn contact_confirmed(&self, node: NodeId, now: u64, contact_ticks: u64) -> bool {
        let mut latest_sent = None;
        let mut started = None;
        for h in self.heartbeats.iter().filter(|h| h.node == node) {
            if latest_sent.is_some_and(|last| h.sent_tick <= last) {
                continue;
            }
            // Contact transitions compare with the end of the preceding tick. A heartbeat
            // arriving on the tick it would otherwise expire keeps that contact continuous.
            if latest_sent.is_none_or(|last| {
                h.received_tick.saturating_sub(1).saturating_sub(last) > contact_ticks
            }) {
                started = Some(h.received_tick);
            }
            latest_sent = Some(h.sent_tick);
        }
        started.is_some_and(|start| {
            now.saturating_sub(start) >= HEARTBEAT_PERIOD_TICKS
                || latest_sent.is_some_and(|sent| sent > start)
        })
    }

    fn poor_delivery(&self, now: u64, dt: f64, window: u64) -> bool {
        if self
            .last_heartbeat
            .is_some_and(|last| now.saturating_sub(last) >= TrackingParams::ticks(3.0, dt))
        {
            return true;
        }
        let prior: BTreeSet<NodeId> = self
            .heartbeats
            .iter()
            .filter(|h| {
                let age = now.saturating_sub(h.received_tick);
                age >= window && age < 2 * window
            })
            .map(|h| h.node)
            .collect();
        let current = self
            .heartbeats
            .iter()
            .filter(|h| now.saturating_sub(h.received_tick) < window)
            .count();
        !prior.is_empty() && (current as f64) / (10.0 * prior.len() as f64) < 0.5
    }
}

/// Nearest whole dB, halves away from zero; integer conversion avoids platform transcendental math.
fn round_db(level: f64) -> f64 {
    // Every representable f64 beyond 2^52 is already a whole number; preserve it instead of
    // saturating through i64. This also keeps extreme, finite quiet baselines unchanged.
    if level >= 4_503_599_627_370_496.0 || level <= -4_503_599_627_370_496.0 {
        return level;
    }
    (if level < 0.0 {
        level - 0.5
    } else {
        level + 0.5
    }) as i64 as f64
}

/// One station-known cell's strongest unexpired report. Position and altitude remain the reporter's.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct MeasuredCell {
    pub cell: u32,
    pub noise_dbm: f64,
    pub reported_tick: u64,
    /// Oldest measurement supporting the robust report: the 60 s retention clock starts here.
    pub observation_tick: u64,
    pub reporter: NodeId,
    pub pos: Vec3,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MeasuredRegion {
    grid: Option<CellGrid>,
    reports: Vec<MeasuredCell>,
}

impl MeasuredRegion {
    pub fn grid(&self) -> Option<&CellGrid> {
        self.grid.as_ref()
    }

    pub fn prepare(&mut self, grid: CellGrid, now: u64, dt: f64) {
        self.grid = Some(grid);
        let age = TrackingParams::ticks(REGION_AGE_S, dt);
        self.reports
            .retain(|r| now.saturating_sub(r.observation_tick) <= age);
    }

    pub fn hear(&mut self, reporter: NodeId, reported_tick: u64, pos: Vec3, report: &RadioReport) {
        if let Some(noise_dbm) = report.noise_dbm
            && noise_dbm.is_finite()
            && let Some(observation_tick) = report.window_start_tick
            && observation_tick <= reported_tick
            && let Some(cell) = self.grid.and_then(|g| g.cell_at(pos.horiz()))
            && !self
                .reports
                .iter()
                .any(|r| r.reporter == reporter && r.reported_tick == reported_tick)
        {
            self.reports.push(MeasuredCell {
                cell,
                noise_dbm,
                reported_tick,
                observation_tick,
                reporter,
                pos,
            });
        }
    }

    /// First retained raised observation, in stable receipt order. Used by station presentation
    /// to announce a newly observed region without reading sources or allocating a cell map.
    pub fn first_raised(&self, now: u64, dt: f64, noise_floor_dbm: f64) -> Option<&MeasuredCell> {
        let age = TrackingParams::ticks(REGION_AGE_S, dt);
        self.reports.iter().find(|report| {
            now.saturating_sub(report.observation_tick) <= age
                && report.noise_dbm - noise_floor_dbm >= RAISED_DB
        })
    }

    /// Whether any retained raised report's whole measurement window starts at or after `since`.
    /// Check reports before selecting the strongest per cell: an older, stronger report in the
    /// same cell must not hide a newer qualifying observation. This reads reported data only.
    pub fn has_raised_since(&self, now: u64, dt: f64, noise_floor_dbm: f64, since: u64) -> bool {
        let age = TrackingParams::ticks(REGION_AGE_S, dt);
        self.reports.iter().any(|report| {
            report.observation_tick >= since
                && now.saturating_sub(report.observation_tick) <= age
                && report.noise_dbm - noise_floor_dbm >= RAISED_DB
        })
    }

    /// The raised cells only; unsampled and quiet ground remains blank.
    pub fn cells(&self, now: u64, dt: f64, noise_floor_dbm: f64) -> Vec<MeasuredCell> {
        let age = TrackingParams::ticks(REGION_AGE_S, dt);
        let mut cells = BTreeMap::<u32, MeasuredCell>::new();
        for report in &self.reports {
            if now.saturating_sub(report.observation_tick) <= age
                && report.noise_dbm - noise_floor_dbm >= RAISED_DB
                && cells.get(&report.cell).is_none_or(|old| {
                    report.noise_dbm > old.noise_dbm
                        || (report.noise_dbm == old.noise_dbm
                            && report.reported_tick > old.reported_tick)
                })
            {
                cells.insert(report.cell, *report);
            }
        }
        cells.into_values().collect()
    }
}

#[cfg(test)]
mod contact_tests {
    use super::*;

    #[test]
    fn contact_can_expire_between_receipts_but_not_on_the_receipt_tick() {
        let state = |received_tick| RadioState {
            heartbeats: vec![
                HeardHeartbeat {
                    node: 1,
                    sent_tick: 10,
                    received_tick: 11,
                },
                HeardHeartbeat {
                    node: 1,
                    sent_tick: 60,
                    received_tick,
                },
            ],
            ..RadioState::default()
        };
        assert!(
            state(61).contact_confirmed(1, 61, 50),
            "contact was heard at tick 60"
        );
        assert!(
            !state(62).contact_confirmed(1, 62, 50),
            "contact was silent at tick 61"
        );
        assert!(
            state(62).contact_confirmed(1, 72, 50),
            "the returned report persisted one period"
        );
    }

    #[test]
    fn extended_contact_history_does_not_change_the_classifiers_two_windows() {
        let extended = RadioState {
            heartbeats: vec![
                HeardHeartbeat {
                    node: 1,
                    sent_tick: 0,
                    received_tick: 0,
                },
                HeardHeartbeat {
                    node: 2,
                    sent_tick: 250,
                    received_tick: 250,
                },
            ],
            last_heartbeat: Some(250),
            ..RadioState::default()
        };
        let mut ordinary = extended.clone();
        ordinary.heartbeats.remove(0);
        assert!(!ordinary.poor_delivery(250, 0.1, 100));
        assert_eq!(
            extended.poor_delivery(250, 0.1, 100),
            ordinary.poor_delivery(250, 0.1, 100)
        );
    }
}
