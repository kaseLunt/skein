use std::cell::RefCell;

use proptest::prelude::*;
use skein_engine::channel::Air;
use skein_engine::interference::{InterferenceSource, RX_BANDWIDTH_MHZ, ni_at, ni_by_node};
use skein_engine::links::LinkCache;
use skein_model::geom::Vec3;
use skein_model::radio::{RadioParams, fspl_db, link_loss_db};
use skein_model::terrain::Terrain;

fn close(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() < 1e-10,
        "expected {expected} dBm, found {actual} dBm"
    );
}

#[test]
fn source_defaults_match_the_approved_barrage_model() {
    let pos = Vec3::new(120.0, 340.0, 52.0);
    let source = InterferenceSource::new(pos);
    assert_eq!(source.pos, pos);
    assert_eq!(source.power_w, 10.0);
    assert_eq!(source.gain_dbi, 3.0);
    assert_eq!(source.bandwidth_mhz, 80.0);
    assert_eq!(RX_BANDWIDTH_MHZ, 5.0);
    assert!(source.validate().is_ok());
}

#[test]
fn no_active_source_preserves_floor_bits_without_querying_paths() {
    let positions = [Vec3::ZERO, Vec3::new(100.0, 200.0, 250.0)];
    let no_path = |_: Vec3, _: Vec3| panic!("inactive sources must not query terrain");
    let mut out = Vec::with_capacity(8);
    out.extend([1.0; 5]);
    let storage = out.as_ptr();
    let capacity = out.capacity();

    for floor in [-102.0, -123.456_789, -0.0, 0.0, 20.0] {
        let radio = RadioParams {
            noise_floor_dbm: floor,
            ..RadioParams::default()
        };
        ni_by_node(&radio, &[], &positions, &no_path, &mut out);
        assert_eq!(out.len(), positions.len());
        assert_eq!(out.capacity(), capacity);
        assert_eq!(out.as_ptr(), storage);
        assert!(out.iter().all(|v| v.to_bits() == floor.to_bits()));
        assert_eq!(
            ni_at(&radio, &[], positions[1], 17.0, &no_path).to_bits(),
            floor.to_bits()
        );
    }

    ni_by_node(&RadioParams::default(), &[], &[], &no_path, &mut out);
    assert!(out.is_empty());
    assert_eq!(out.capacity(), capacity);
}

#[test]
fn lifting_the_last_source_restores_the_floor_and_reuses_storage() {
    let radio = RadioParams::default();
    let source = InterferenceSource::new(Vec3::ZERO);
    let positions = [Vec3::new(100.0, 0.0, 250.0); 4];
    let mut out = Vec::with_capacity(positions.len());
    let storage = out.as_ptr();
    ni_by_node(&radio, &[source], &positions, &|_, _| 100.0, &mut out);
    assert!(out.iter().all(|v| *v > radio.noise_floor_dbm));

    ni_by_node(
        &radio,
        &[],
        &positions[..2],
        &|_, _| panic!("a lifted source must not query a path"),
        &mut out,
    );
    assert_eq!(out.len(), 2);
    assert_eq!(out.as_ptr(), storage);
    assert!(
        out.iter()
            .all(|v| v.to_bits() == radio.noise_floor_dbm.to_bits())
    );
}

#[test]
fn independent_sources_add_power_not_decibels() {
    let radio = RadioParams {
        noise_floor_dbm: -100.0,
        ..RadioParams::default()
    };
    // 1 W = 30 dBm. With a full-channel source and 130 dB loss, each
    // source contributes -100 dBm: exactly the receiver's thermal floor.
    let source = InterferenceSource {
        pos: Vec3::ZERO,
        power_w: 1.0,
        gain_dbi: 0.0,
        bandwidth_mhz: RX_BANDWIDTH_MHZ,
    };
    let at = Vec3::new(1000.0, 0.0, 250.0);
    let path = |_, _| 130.0;
    close(
        ni_at(&radio, std::slice::from_ref(&source), at, 0.0, &path),
        -96.989_700_043_360_19,
    );
    close(
        ni_at(&radio, &[source.clone(), source.clone()], at, 0.0, &path),
        -95.228_787_452_803_37,
    );
    close(
        ni_at(
            &radio,
            &[source.clone(), source.clone(), source],
            at,
            0.0,
            &path,
        ),
        -93.979_400_086_720_37,
    );
}

#[test]
fn power_gain_and_bandwidth_control_in_channel_power() {
    let radio = RadioParams {
        noise_floor_dbm: -100.0,
        ..RadioParams::default()
    };
    let source = InterferenceSource {
        pos: Vec3::ZERO,
        power_w: 1.0,
        gain_dbi: 0.0,
        bandwidth_mhz: RX_BANDWIDTH_MHZ,
    };
    let query = |s: &InterferenceSource| {
        ni_at(&radio, std::slice::from_ref(s), Vec3::ZERO, 0.0, &|_, _| {
            130.0
        })
    };
    let twice_power = InterferenceSource {
        power_w: 2.0,
        ..source.clone()
    };
    let twice_bandwidth = InterferenceSource {
        bandwidth_mhz: 10.0,
        ..source.clone()
    };
    let twice_both = InterferenceSource {
        power_w: 2.0,
        bandwidth_mhz: 10.0,
        ..source.clone()
    };
    let twice_gain = InterferenceSource {
        gain_dbi: 3.010_299_956_639_812,
        ..source.clone()
    };
    close(query(&twice_power), -95.228_787_452_803_37);
    close(query(&twice_bandwidth), -98.239_087_409_443_19);
    close(query(&twice_both), query(&source));
    close(query(&twice_gain), query(&twice_power));
}

#[test]
fn default_bandwidth_spreads_power_across_sixteen_receive_channels() {
    let radio = RadioParams {
        noise_floor_dbm: -10_000.0,
        ..RadioParams::default()
    };
    let source = InterferenceSource::new(Vec3::ZERO);
    // 40 dBm + 3 dBi, spread over sixteen 5 MHz channels, then 100 dB
    // path loss and 2 dBi receiver gain. The floor is negligible here.
    close(
        ni_at(&radio, &[source], Vec3::ZERO, 2.0, &|_, _| 100.0),
        -67.041_199_826_559_25,
    );
}

#[test]
fn extreme_finite_floors_do_not_overflow_or_underflow_absolute_power() {
    for floor in [-4000.0, 4000.0] {
        let radio = RadioParams {
            noise_floor_dbm: floor,
            ..RadioParams::default()
        };
        let source = InterferenceSource {
            pos: Vec3::ZERO,
            power_w: 1.0,
            gain_dbi: floor + 70.0,
            bandwidth_mhz: RX_BANDWIDTH_MHZ,
        };
        // Each source contributes exactly the floor: doubling either extremely
        // small or extremely large absolute power still adds only 3.0103 dB.
        let ni = ni_at(&radio, &[source], Vec3::ZERO, 0.0, &|_, _| 100.0);
        assert!(ni.is_finite());
        close(ni, floor + 3.010_299_956_639_812);
    }
}

#[test]
fn infinite_path_loss_completely_attenuates_a_source() {
    let radio = RadioParams::default();
    let source = InterferenceSource::new(Vec3::ZERO);
    let ni = ni_at(&radio, &[source], Vec3::ZERO, 2.0, &|_, _| f64::INFINITY);
    assert_eq!(ni.to_bits(), radio.noise_floor_dbm.to_bits());
}

#[test]
fn node_and_point_queries_share_gains_and_antenna_positions() {
    let radio = RadioParams {
        station_gain_dbi: 8.0,
        drone_gain_dbi: -1.0,
        ..RadioParams::default()
    };
    let sources = [
        InterferenceSource::new(Vec3::new(10.0, 20.0, 52.0)),
        InterferenceSource::new(Vec3::new(70.0, 90.0, 302.0)),
    ];
    let positions = [
        Vec3::new(200.0, 300.0, 100.0),
        Vec3::new(600.0, 100.0, 250.0),
        Vec3::new(850.0, 950.0, 800.0),
    ];
    let calls = RefCell::new(Vec::new());
    let path = |from: Vec3, to: Vec3| {
        calls.borrow_mut().push((from, to));
        100.0
    };
    let mut out = Vec::new();
    ni_by_node(&radio, &sources, &positions, &path, &mut out);
    assert_eq!(calls.borrow().len(), sources.len() * positions.len());
    for source in &sources {
        for at in positions {
            assert_eq!(
                calls
                    .borrow()
                    .iter()
                    .filter(|(from, to)| *from == source.pos && *to == at)
                    .count(),
                1
            );
        }
    }
    for (node, at) in positions.iter().enumerate() {
        let gain = if node == 0 {
            radio.station_gain_dbi
        } else {
            radio.drone_gain_dbi
        };
        close(out[node], ni_at(&radio, &sources, *at, gain, &path));
    }
    assert!(out[0] > out[1]);
    close(out[1], out[2]);
}

#[test]
fn public_terrain_path_loss_masks_the_interference() {
    let radio = RadioParams::default();
    let flat = Terrain::from_heights("flat", 3, 2, 1000.0, vec![0.0; 6]).unwrap();
    let ridge = Terrain::from_heights(
        "ridge",
        3,
        2,
        1000.0,
        vec![0.0, 400.0, 0.0, 0.0, 400.0, 0.0],
    )
    .unwrap();
    let source = InterferenceSource::new(Vec3::new(0.0, 500.0, 2.0));
    let at = Vec3::new(2000.0, 500.0, 250.0);
    let query = |terrain: &Terrain| {
        ni_at(
            &radio,
            std::slice::from_ref(&source),
            at,
            radio.drone_gain_dbi,
            &|a, b| link_loss_db(terrain, a, b, &radio),
        )
    };
    let exposed = query(&flat);
    let sheltered = query(&ridge);
    assert!(exposed - sheltered > 15.0);
    assert!(sheltered >= radio.noise_floor_dbm);
}

#[test]
fn default_burn_through_brackets_the_specs_up_and_down_ratios() {
    let radio = RadioParams::default();
    let source = InterferenceSource::new(Vec3::new(0.0, 0.0, 250.0));
    let at = Vec3::new(1000.0, 0.0, 250.0);
    let ni = ni_at(&radio, &[source], at, radio.drone_gain_dbi, &|a, b| {
        fspl_db((b - a).norm(), radio.freq_mhz)
    });
    let sinr = |ratio: f64| {
        radio.drone_tx_dbm + radio.drone_gain_dbi - fspl_db(ratio * 1000.0, radio.freq_mhz)
            + radio.drone_gain_dbi
            - ni
    };
    assert!(sinr(0.17) > radio.sinr_up_db());
    assert!(sinr(0.19) < radio.sinr_up_db());
    assert!(sinr(0.21) > radio.sinr_down_db());
    assert!(sinr(0.23) < radio.sinr_down_db());
}

#[test]
fn default_burn_through_drives_the_directed_link_cache_through_hysteresis() {
    let radio = RadioParams::default();
    let terrain = Terrain::from_heights("flat", 3, 3, 1000.0, vec![0.0; 9]).unwrap();
    let sources = [InterferenceSource::new(Vec3::new(0.0, 0.0, 250.0))];
    let receiver = Vec3::new(1000.0, 0.0, 250.0);
    // The receiver stays 1 km from the source; only the desired sender moves. Both endpoints
    // are drones (1 -> 2), avoiding the station's stronger transmit power and antenna gain.
    let positions = |ratio: f64| {
        [
            Vec3::new(0.0, 1000.0, 250.0),
            Vec3::new(receiver.e + ratio * 1000.0, receiver.n, receiver.u),
            receiver,
        ]
    };
    let path = |a, b| link_loss_db(&terrain, a, b, &radio);
    let mut ni = Vec::new();
    let initial = positions(0.19);
    ni_by_node(&radio, &sources, &initial, &path, &mut ni);
    let receiver_ni = ni[2];
    let mut cache = LinkCache::new_with_ni(&initial, &terrain, &radio, &[], &ni);
    let initial_sinr = cache.sinr_db(1, 2, &radio, receiver_ni);
    assert!(initial_sinr > radio.sinr_down_db() && initial_sinr < radio.sinr_up_db());
    assert!(
        !cache.directed(1, 2),
        "a new link at ratio 0.19 starts down inside the hysteresis band"
    );

    for (tick, ratio, expected_up) in [
        (1, 0.17, true),
        (2, 0.21, true),
        (3, 0.23, false),
        (4, 0.19, false),
        (5, 0.17, true),
    ] {
        let pos = positions(ratio);
        ni_by_node(&radio, &sources, &pos, &path, &mut ni);
        assert_eq!(ni[2].to_bits(), receiver_ni.to_bits());
        cache.refresh(&Air {
            seed: 1,
            tick,
            stagger: 1,
            pos: &pos,
            terrain: &terrain,
            radio: &radio,
            cuts: &[],
            ni_dbm: &ni,
        });
        let sinr = cache.sinr_db(1, 2, &radio, ni[2]);
        assert_eq!(
            cache.directed(1, 2),
            expected_up,
            "tick {tick}: link/source distance ratio {ratio}, SINR {sinr} dB"
        );
        if ratio == 0.19 || ratio == 0.21 {
            assert!(sinr > radio.sinr_down_db() && sinr < radio.sinr_up_db());
        }
    }
}

#[test]
fn source_validation_rejects_non_finite_or_out_of_model_values() {
    let source = InterferenceSource::new(Vec3::new(1.0, 2.0, 3.0));
    for value in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for pos in [
            Vec3::new(value, 2.0, 3.0),
            Vec3::new(1.0, value, 3.0),
            Vec3::new(1.0, 2.0, value),
        ] {
            assert!(
                InterferenceSource {
                    pos,
                    ..source.clone()
                }
                .validate()
                .is_err()
            );
        }
        assert!(
            InterferenceSource {
                gain_dbi: value,
                ..source.clone()
            }
            .validate()
            .is_err()
        );
    }
    for value in [
        f64::NAN,
        f64::INFINITY,
        f64::NEG_INFINITY,
        -1.0,
        -0.0,
        0.0,
        100.001,
    ] {
        assert!(
            InterferenceSource {
                power_w: value,
                ..source.clone()
            }
            .validate()
            .is_err()
        );
    }
    for value in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -1.0, 0.0, 4.999] {
        assert!(
            InterferenceSource {
                bandwidth_mhz: value,
                ..source.clone()
            }
            .validate()
            .is_err()
        );
    }
    for power_w in [f64::MIN_POSITIVE, 100.0] {
        assert!(
            InterferenceSource {
                power_w,
                bandwidth_mhz: RX_BANDWIDTH_MHZ,
                gain_dbi: -12.0,
                ..source.clone()
            }
            .validate()
            .is_ok()
        );
    }
}

#[test]
fn source_serialization_round_trips_and_rejects_unknown_fields() {
    let source = InterferenceSource::new(Vec3::new(12.0, 34.0, 56.0));
    let json = serde_json::to_string(&source).unwrap();
    assert_eq!(
        serde_json::from_str::<InterferenceSource>(&json).unwrap(),
        source
    );
    let bytes = postcard::to_allocvec(&source).unwrap();
    assert_eq!(
        postcard::from_bytes::<InterferenceSource>(&bytes).unwrap(),
        source
    );
    let mut object = serde_json::to_value(&source).unwrap();
    object
        .as_object_mut()
        .unwrap()
        .insert("power_dbm".into(), 40.0.into());
    assert!(serde_json::from_value::<InterferenceSource>(object).is_err());
}

proptest! {
    #[test]
    fn adding_a_source_never_reduces_noise_plus_interference(
        floor in -150.0_f64..-40.0,
        gain in -5.0_f64..15.0,
        first_power in 0.001_f64..100.0,
        second_power in 0.001_f64..100.0,
        bandwidth in 5.0_f64..160.0,
        first_loss in 30.0_f64..200.0,
        second_loss in 30.0_f64..200.0,
    ) {
        let radio = RadioParams { noise_floor_dbm: floor, ..RadioParams::default() };
        let first = InterferenceSource {
            power_w: first_power,
            bandwidth_mhz: bandwidth,
            ..InterferenceSource::new(Vec3::ZERO)
        };
        let second = InterferenceSource {
            power_w: second_power,
            bandwidth_mhz: bandwidth,
            ..InterferenceSource::new(Vec3::new(1.0, 0.0, 0.0))
        };
        let path = |from: Vec3, _: Vec3| if from.e == 0.0 { first_loss } else { second_loss };
        let one = ni_at(&radio, std::slice::from_ref(&first), Vec3::ZERO, gain, &path);
        let both = ni_at(&radio, &[first, second], Vec3::ZERO, gain, &path);
        prop_assert!(one.is_finite());
        prop_assert!(both.is_finite());
        prop_assert!(one >= floor);
        prop_assert!(both >= one);
    }
}
