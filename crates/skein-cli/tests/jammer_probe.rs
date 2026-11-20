use skein_cli::jammer_probe::probe_jammers;
use skein_engine::ScenarioBundle;
use skein_engine::jamming::JammerSpec;
use skein_engine::testworld::radio_crossing_bundle;
use skein_model::geom::Vec2;
use skein_model::terrain::Terrain;

fn two_cells() -> ScenarioBundle {
    let mut bundle = radio_crossing_bundle(vec![]);
    bundle.terrain = Terrain::from_heights("two cells", 3, 2, 500.0, vec![0.0; 6]).unwrap();
    bundle.scenario.jammers = vec![JammerSpec {
        site: Vec2::new(250.0, 250.0),
        height_m: 2.0,
        power_w: 10.0,
        gain_dbi: 3.0,
        bandwidth_mhz: 80.0,
        on: vec![],
    }];
    bundle
}

#[test]
fn probe_measures_both_altitudes_and_independent_sources_without_changing_the_scenario() {
    let bundle = two_cells();
    let before = serde_json::to_string(&bundle.scenario).unwrap();
    let report = probe_jammers(&bundle, &[1.0, 10.0]).unwrap();
    assert_eq!(report.sample_cells, vec![0, 1]);
    assert_eq!(report.cases.len(), 8);
    assert_eq!(report.cases[0].receiver_agl_m, 250.0);
    assert_eq!(report.cases[4].receiver_agl_m, 400.0);
    assert_eq!(report.cases[0].receiver_positions[0].u, 250.0);
    assert_eq!(report.cases[4].receiver_positions[0].u, 400.0);
    assert_eq!(report.cases[2].candidate, "highest-grid-cell");
    assert_eq!(report.cases[2].source.pos.horiz(), Vec2::new(250.0, 250.0));
    assert_eq!(serde_json::to_string(&bundle.scenario).unwrap(), before);
    assert_eq!(
        serde_json::to_string(&report).unwrap(),
        serde_json::to_string(&probe_jammers(&bundle, &[1.0, 10.0]).unwrap()).unwrap(),
    );
}

#[test]
fn a_weak_source_closes_the_sampled_peer_and_a_strong_source_does_not() {
    let report = probe_jammers(&two_cells(), &[0.0001, 100.0]).unwrap();
    for altitude in [0, 4] {
        let (weak, strong) = (&report.cases[altitude], &report.cases[altitude + 1]);
        assert_eq!(weak.longest_closable_link_m, vec![500.0, 500.0]);
        assert_eq!(strong.longest_closable_link_m, vec![0.0, 0.0]);
        assert!(weak.raised_cells.is_empty());
        assert_eq!(strong.raised_cells, vec![0, 1]);
        assert_eq!(strong.raised_share, 1.0);
        assert_eq!(strong.longest_below_1km_share, 1.0);
    }
}

#[test]
fn higher_power_cannot_shrink_the_footprint_or_add_a_closable_link() {
    let mut bundle = radio_crossing_bundle(vec![]);
    bundle.scenario.jammers = two_cells().scenario.jammers;
    let report = probe_jammers(&bundle, &[1.0, 10.0]).unwrap();
    for cases in report.cases.chunks_exact(2) {
        let (weak, strong) = (&cases[0], &cases[1]);
        assert!(
            weak.raised_cells
                .iter()
                .all(|cell| strong.raised_cells.contains(cell))
        );
        assert!(
            weak.longest_closable_link_m
                .iter()
                .zip(&strong.longest_closable_link_m)
                .all(|(a, b)| a >= b)
        );
        assert!(weak.median_ni_dbm <= strong.median_ni_dbm);
    }
}

#[test]
fn probe_refuses_invalid_powers_and_missing_radio_candidates() {
    for powers in [
        vec![],
        vec![0.0],
        vec![100.1],
        vec![f64::NAN],
        vec![f64::INFINITY],
    ] {
        assert!(probe_jammers(&two_cells(), &powers).is_err());
    }
    assert!(probe_jammers(&radio_crossing_bundle(vec![]), &[1.0]).is_err());
    let mut ideal = two_cells();
    ideal.scenario.channel = skein_engine::scenario::ChannelKind::Ideal;
    assert!(probe_jammers(&ideal, &[1.0]).is_err());
}
