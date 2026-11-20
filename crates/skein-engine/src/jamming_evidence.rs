//! D24 evidence reads truth only here, after decisions, and never feeds autonomy or a picture.

use crate::DT;
use crate::channel::RadioChannel;
use crate::interference::ni_at;
use crate::jamming::TrueMeasurement;
use crate::scenario::{Scenario, tick_of};
use skein_autonomy::StationBrain;
use skein_autonomy::radio::{RAISED_DB, REGION_AGE_S};
use skein_model::geom::Vec3;
use skein_model::mission::CellGrid;
use skein_model::msg::{GROUND_STATION, Message};
use skein_model::params::TrackingParams;
use skein_model::radio::link_loss_db;
use skein_model::terrain::Terrain;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Raise {
    Explained,
    NoiseExplained,
    Unexplained,
}

fn explanation(
    history: &[TrueMeasurement],
    measured_tick: Option<u64>,
    window_start_tick: Option<u64>,
    floor: f64,
) -> Raise {
    // A valid rounded-minimum raise with every true rise below 1 dB necessarily meets the
    // noise-explained inequality. Unexplained is the fail-closed provenance/mismatch bucket,
    // not another physical cause; both ends must identify the report's actual three samples.
    let (Some(measured_tick), Some(window_start_tick)) = (measured_tick, window_start_tick) else {
        return Raise::Unexplained;
    };
    let samples: Vec<_> = history
        .iter()
        .rev()
        .filter(|m| m.tick <= measured_tick)
        .take(3)
        .collect();
    if samples.len() != 3
        || samples[0].tick != measured_tick
        || samples[2].tick != window_start_tick
        || !samples.windows(2).all(|pair| pair[0].tick > pair[1].tick)
        || samples
            .iter()
            .any(|m| !m.true_dbm.is_finite() || !m.measured_dbm.is_finite())
    {
        return Raise::Unexplained;
    }
    if samples.iter().any(|m| m.true_dbm - floor >= 1.0) {
        Raise::Explained
    } else if samples
        .iter()
        .all(|m| m.measured_dbm - m.true_dbm > 5.5 - (m.true_dbm - floor))
    {
        Raise::NoiseExplained
    } else {
        Raise::Unexplained
    }
}

pub(crate) fn evaluate_tick(
    channel: &mut RadioChannel,
    station: &StationBrain,
    inbox: &[Message],
    sc: &Scenario,
    terrain: &Terrain,
    tick: u64,
) {
    let state = &mut channel.jamming;
    let age = TrackingParams::ticks(REGION_AGE_S, DT);
    let floor = sc.radio.noise_floor_dbm;
    state
        .noise_explained_reports
        .retain(|(_, sent)| tick.saturating_sub(*sent) <= age);

    for msg in inbox.iter().filter(|m| m.from != GROUND_STATION) {
        let Some(report) = msg.payload.radio_report() else {
            continue;
        };
        if !report
            .noise_dbm
            .is_some_and(|level| level - floor >= RAISED_DB)
        {
            continue;
        }
        let history = state
            .measurements
            .get(msg.from as usize)
            .map_or(&[][..], Vec::as_slice);
        match explanation(
            history,
            report.measured_tick,
            report.window_start_tick,
            floor,
        ) {
            Raise::Explained => state.evidence.explained_raises += 1,
            Raise::NoiseExplained => {
                state.evidence.noise_explained_raises += 1;
                state
                    .noise_explained_reports
                    .push((msg.from, msg.sent_tick));
            }
            Raise::Unexplained => state.evidence.unexplained_raises += 1,
        }
    }

    let active = state.active(sc, terrain, tick);
    let active_ids: Vec<_> = active.iter().map(|(id, _)| *id).collect();
    if !active.is_empty() {
        state.last_active_tick = Some(tick);
    }
    for &id in &active_ids {
        if !state.previous_active_ids.contains(&id) {
            let start = if tick == 1 && sc.jammers.get(id as usize - 1).is_some_and(|s| s.active(0))
            {
                0
            } else {
                tick
            };
            state.evidence.first_active_tick.get_or_insert(start);
            state.pending_activation.push((id, start));
            state.evidence.activation_started += 1;
        }
    }
    state.previous_active_ids = active_ids.clone();
    let raised = station.measured_region().cells(tick, DT, floor);
    if !raised.is_empty() {
        state.evidence.first_raised_tick.get_or_insert(tick);
    }
    state.pending_activation.retain(|&(id, start)| {
        if !active_ids.contains(&id) {
            state.evidence.activation_censored += 1;
            false
        } else if station
            .measured_region()
            .has_raised_since(tick, DT, floor, start)
        {
            state.evidence.activation_met += 1;
            state.evidence.max_raise_delay_ticks = state
                .evidence
                .max_raise_delay_ticks
                .max(tick.saturating_sub(start));
            false
        } else if tick.saturating_sub(start) >= age {
            state.evidence.activation_timeouts += 1;
            false
        } else if tick >= tick_of(sc.duration_s) {
            state.evidence.activation_censored += 1;
            false
        } else {
            true
        }
    });

    let quiet = active.is_empty()
        && state
            .last_active_tick
            .is_none_or(|last| tick.saturating_sub(last) > age);
    if quiet
        && let Some(cell) = raised.iter().find(|cell| {
            !state
                .noise_explained_reports
                .contains(&(cell.reporter, cell.reported_tick))
        })
    {
        state.evidence.quiet_raised_ticks += 1;
        state
            .evidence
            .first_quiet_raise
            .get_or_insert((tick, cell.reporter, cell.reported_tick));
    }

    // Presentation comparison only, one point query per raised cell each second, not the full grid.
    if tick.is_multiple_of(10)
        && let Some(grid) = station.measured_region().grid()
    {
        for cell in &raised {
            let point = grid.center(cell.cell);
            let at = point.with_up(terrain.height_at(point) + 250.0);
            let inside = active.iter().any(|(_, source)| {
                ni_at(
                    &sc.radio,
                    std::slice::from_ref(source),
                    at,
                    sc.radio.drone_gain_dbi,
                    &|from, to| link_loss_db(terrain, from, to, &sc.radio),
                ) - floor
                    >= RAISED_DB
            });
            state.evidence.raised_cell_samples += 1;
            if inside {
                state.evidence.raised_inside_footprint_samples += 1;
            } else {
                state.evidence.raised_outside_footprint_samples += 1;
            }
        }
    }
}

/// Exact classified drone-time by membership in the union of Truth's 500 m footprint cells at
/// 250 m AGL. This reads completed decisions and never changes a drone's report.
pub(crate) fn evaluate_classifications(
    channel: &mut RadioChannel,
    sc: &Scenario,
    terrain: &Terrain,
    tick: u64,
    drones: impl IntoIterator<Item = (Vec3, bool)>,
) {
    let active = channel.jamming.active(sc, terrain, tick);
    let grid = CellGrid::covering(
        terrain.width_m(),
        terrain.depth_m(),
        skein_autonomy::radio::REGION_CELL_M,
    );
    for (pos, jammed) in drones {
        if !jammed {
            continue;
        }
        let inside = grid.cell_at(pos.horiz()).is_some_and(|cell| {
            let point = grid.center(cell);
            let at = point.with_up(terrain.height_at(point) + 250.0);
            active.iter().any(|(_, source)| {
                ni_at(
                    &sc.radio,
                    std::slice::from_ref(source),
                    at,
                    sc.radio.drone_gain_dbi,
                    &|from, to| link_loss_db(terrain, from, to, &sc.radio),
                ) - sc.radio.noise_floor_dbm
                    >= RAISED_DB
            })
        });
        if inside {
            channel.jamming.evidence.jammed_inside_footprint_node_ticks += 1;
        } else {
            channel.jamming.evidence.jammed_outside_footprint_node_ticks += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::geom::Vec3;

    fn samples(rises: [f64; 3], errors: [f64; 3]) -> Vec<TrueMeasurement> {
        rises
            .into_iter()
            .zip(errors)
            .enumerate()
            .map(|(i, (rise, error))| TrueMeasurement {
                tick: 10 * i as u64,
                pos: Vec3::new(100.0, 200.0, 500.0 + 100.0 * i as f64),
                true_dbm: -102.0 + rise,
                measured_dbm: -102.0 + rise + error,
            })
            .collect()
    }

    #[test]
    fn the_largest_true_rise_explains_first_even_when_noise_would_also_explain() {
        assert_eq!(
            explanation(
                &samples([0.0, 1.0, 0.0], [7.0; 3]),
                Some(20),
                Some(0),
                -102.0
            ),
            Raise::Explained
        );
        assert_eq!(
            explanation(&samples([5.0; 3], [1.0; 3]), Some(20), Some(0), -102.0),
            Raise::Explained
        );
    }

    #[test]
    fn all_three_errors_must_explain_a_raise_and_missing_history_fails_closed() {
        assert_eq!(
            explanation(&samples([0.0; 3], [6.0; 3]), Some(20), Some(0), -102.0),
            Raise::NoiseExplained
        );
        // This minimum rounds below the raise threshold. If a raised report claimed it as its
        // supporting history, that would be a bookkeeping mismatch, not unexplained physics.
        assert_eq!(
            explanation(
                &samples([0.0; 3], [6.0, 5.5, 6.0]),
                Some(20),
                Some(0),
                -102.0
            ),
            Raise::Unexplained
        );
        assert_eq!(
            explanation(&samples([0.8; 3], [4.8; 3]), Some(20), Some(0), -102.0),
            Raise::NoiseExplained
        );
        assert_eq!(
            explanation(&samples([7.0; 3], [0.0; 3])[..2], Some(20), Some(0), -102.0),
            Raise::Unexplained
        );
        assert_eq!(
            explanation(&samples([7.0; 3], [0.0; 3]), Some(21), Some(0), -102.0),
            Raise::Unexplained
        );
        assert_eq!(
            explanation(&samples([7.0; 3], [0.0; 3]), None, Some(0), -102.0),
            Raise::Unexplained
        );
    }

    #[test]
    fn explanation_requires_both_ends_of_the_reported_window_to_match() {
        let history = samples([7.0; 3], [0.0; 3]);
        for start in [None, Some(1), Some(10), Some(21)] {
            assert_eq!(
                explanation(&history, Some(20), start, -102.0),
                Raise::Unexplained,
                "window_start_tick={start:?}"
            );
        }
        let mut repeated_tick = history.clone();
        repeated_tick[1].tick = 20;
        assert_eq!(
            explanation(&repeated_tick, Some(20), Some(0), -102.0),
            Raise::Unexplained
        );
        let mut nonfinite = history;
        nonfinite[1].true_dbm = f64::NAN;
        assert_eq!(
            explanation(&nonfinite, Some(20), Some(0), -102.0),
            Raise::Unexplained
        );
    }

    #[test]
    fn activation_requires_a_fresh_whole_window_even_when_an_old_cell_is_raised() {
        use skein_autonomy::radio::MeasuredRegion;
        use skein_model::radio_observation::RadioReport;

        let mut region = MeasuredRegion::default();
        region.prepare(CellGrid::covering(1000.0, 1000.0, 500.0), 100, DT);
        let mut report = RadioReport {
            noise_dbm: Some(-80.0),
            measured_tick: Some(100),
            window_start_tick: Some(80),
            ..RadioReport::default()
        };
        let pos = Vec3::new(100.0, 100.0, 250.0);
        region.hear(1, 100, pos, &report);
        assert_eq!(region.cells(100, DT, -102.0).len(), 1);
        assert!(!region.has_raised_since(100, DT, -102.0, 100));
        report.measured_tick = Some(119);
        report.window_start_tick = Some(99);
        region.hear(1, 119, pos, &report);
        assert!(!region.has_raised_since(119, DT, -102.0, 100));
        // A weaker, fresh report in the same cell still meets this activation. Looking only at
        // cells() would miss it because the older -80 dBm report wins the display selection.
        report.noise_dbm = Some(-90.0);
        report.measured_tick = Some(120);
        report.window_start_tick = Some(100);
        region.hear(1, 120, pos, &report);
        assert_eq!(region.cells(120, DT, -102.0)[0].observation_tick, 99);
        assert!(region.has_raised_since(120, DT, -102.0, 100));
        assert!(!region.has_raised_since(120, DT, -102.0, 101));
        assert!(!region.has_raised_since(701, DT, -102.0, 100));
    }

    #[test]
    fn jamming_evaluation_history_and_accumulators_never_feed_back() {
        use crate::Sim;
        use crate::jamming::{JammerSpec, JammingState};
        use crate::testworld::radio_crossing_bundle;
        use skein_model::geom::Vec2;
        use std::sync::Arc;

        fn clear_evaluation(state: &mut JammingState) {
            // Keep environmental inputs, path cache and own sensor observations. Only the
            // evaluator's truth history, counters and detection/expiry bookkeeping are removed.
            for measurements in &mut state.measurements {
                measurements.clear();
            }
            state.evidence = Default::default();
            state.last_active_tick = None;
            state.noise_explained_reports.clear();
            state.previous_active_ids.clear();
            state.pending_activation.clear();
        }

        let mut world = radio_crossing_bundle(vec![]);
        world.scenario.jammers = vec![JammerSpec {
            site: Vec2::new(1500.0, 1500.0),
            height_m: 2.0,
            power_w: 0.1,
            gain_dbi: 3.0,
            bandwidth_mhz: 80.0,
            on: vec![[1.0, 70.0]],
        }];
        world.validate().unwrap();
        let world = Arc::new(world);
        let (mut control, mut wiped) = (Sim::new(world.clone(), 4), Sim::new(world, 4));
        let mut saw_evidence_difference = false;
        for _ in 0..1350 {
            control.step();
            wiped.step();
            saw_evidence_difference |= control.jamming_evidence() != wiped.jamming_evidence();
            clear_evaluation(&mut wiped.state.channel.radio_mut().unwrap().jamming);
            let mut normalized = control.state.clone();
            clear_evaluation(&mut normalized.channel.radio_mut().unwrap().jamming);
            assert_eq!(normalized, wiped.state, "tick {}", control.tick());
            assert_eq!(control.drain_events(), wiped.drain_events());
        }
        assert!(saw_evidence_difference);
        let evidence = control.jamming_evidence().unwrap();
        assert_eq!(evidence.activation_started, 1);
        assert!(
            evidence.explained_raises > 0,
            "the guard must exercise reported raises: {evidence:?}"
        );
        // In this world the station receives the raised report only once the source stops.
        // The evaluator must count that missed activation without changing subsequent delivery.
        assert_eq!(evidence.activation_timeouts, 1);
        assert_eq!(evidence.activation_met, 0);
        assert_eq!(evidence.quiet_raised_ticks, 0);
    }

    #[test]
    fn a_retained_region_does_not_immediately_meet_the_next_activation() {
        use crate::Sim;
        use crate::jamming::JammerSpec;
        use crate::testworld::radio_crossing_bundle;
        use skein_model::geom::Vec2;
        use std::sync::Arc;

        let mut world = radio_crossing_bundle(vec![]);
        world.scenario.jammers = vec![JammerSpec {
            site: Vec2::new(1500.0, 1500.0),
            height_m: 2.0,
            power_w: 0.1,
            gain_dbi: 3.0,
            bandwidth_mhz: 80.0,
            on: vec![[1.0, 70.0], [71.0, 75.0]],
        }];
        world.validate().unwrap();
        let mut sim = Sim::new(Arc::new(world), 4);
        for _ in 0..700 {
            sim.step();
        }
        assert_eq!(sim.jamming_evidence().unwrap().first_raised_tick, Some(700));
        for _ in 700..710 {
            sim.step();
        }
        let evidence = sim.jamming_evidence().unwrap();
        assert_eq!(evidence.activation_started, 2);
        assert_eq!(
            evidence.activation_met, 0,
            "old observations cannot meet a new activation"
        );
        assert_eq!(evidence.activation_timeouts, 1);
        assert_eq!(
            sim.state
                .channel
                .radio_mut()
                .unwrap()
                .jamming
                .pending_activation,
            vec![(1, 710)]
        );
    }

    #[test]
    fn classified_drone_ticks_use_the_250_m_footprint_and_ignore_unclassified_drones() {
        use crate::Sim;
        use crate::jamming::JammerSpec;
        use crate::testworld::radio_crossing_bundle;
        use skein_model::geom::Vec2;
        use std::sync::Arc;

        let mut world = radio_crossing_bundle(vec![]);
        world.scenario.jammers = vec![JammerSpec {
            site: Vec2::new(1750.0, 1750.0),
            height_m: 2.0,
            power_w: 0.001,
            gain_dbi: 3.0,
            bandwidth_mhz: 80.0,
            on: vec![[0.0, 10.0]],
        }];
        world.validate().unwrap();
        let world = Arc::new(world);
        let mut sim = Sim::new(world.clone(), 1);
        let channel = sim.state.channel.radio_mut().unwrap();
        evaluate_classifications(
            channel,
            &world.scenario,
            &world.terrain,
            1,
            [
                (Vec3::new(1500.0, 1500.0, 1200.0), true),
                (Vec3::new(0.0, 0.0, 1200.0), true),
                (Vec3::new(1500.0, 1500.0, 1200.0), false),
            ],
        );
        assert_eq!(
            channel.jamming.evidence.jammed_inside_footprint_node_ticks,
            1
        );
        assert_eq!(
            channel.jamming.evidence.jammed_outside_footprint_node_ticks,
            1
        );
        evaluate_classifications(
            channel,
            &world.scenario,
            &world.terrain,
            110,
            [(Vec3::new(1500.0, 1500.0, 1200.0), true)],
        );
        assert_eq!(
            channel.jamming.evidence.jammed_inside_footprint_node_ticks,
            1
        );
        assert_eq!(
            channel.jamming.evidence.jammed_outside_footprint_node_ticks,
            2
        );
    }
}
