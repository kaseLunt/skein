//! The quiet arm can still contain asymmetric station/drone links.
use super::*;
use crate::scenario::{Scenario, ScenarioBundle};
use crate::sim::Sim;
use skein_model::terrain::TerrainHeader;
use std::sync::Arc;

#[test]
fn far_valleys_quiet_summary_changes_only_by_ten_original_sender_one_way_attempts() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios");
    let scenario_json = std::fs::read_to_string(dir.join("far-valleys.json")).unwrap();
    let scenario = Scenario::from_json(&scenario_json).unwrap();
    assert!(scenario.jammers.is_empty());
    let header_path = dir.join(&scenario.terrain);
    let header_json = std::fs::read_to_string(&header_path).unwrap();
    let header: TerrainHeader = serde_json::from_str(&header_json).unwrap();
    let heights = std::fs::read(header_path.parent().unwrap().join(header.heights)).unwrap();
    let roads = std::fs::read_to_string(dir.join(&scenario.roads)).unwrap();
    let bundle = Arc::new(
        ScenarioBundle::from_parts(&scenario_json, &header_json, &heights, &roads).unwrap(),
    );
    let mut sim = Sim::new(bundle, 1);
    let mut attempts = Vec::new();
    for _ in 0..sim.duration_ticks() {
        let original = sim.radio().unwrap().in_flight.clone();
        sim.step();
        for node in 0..=sim.bundle().scenario.fleet.count() {
            assert_eq!(
                sim.noise_dbm(node).to_bits(),
                sim.bundle().scenario.radio.noise_floor_dbm.to_bits()
            );
        }
        let links = sim.radio().unwrap().links();
        let radio = &sim.bundle().scenario.radio;
        for msg in original {
            for receiver in 0..links.nodes() {
                if receiver == msg.from as usize
                    || matches!(msg.to, Dest::Node(to) if to as usize != receiver)
                    || links.component(msg.from as usize) == links.component(receiver)
                    || !links.directed(msg.from as usize, receiver)
                {
                    continue;
                }
                assert_eq!((msg.from, receiver), (0, 4));
                assert!(msg.payload.heartbeat().is_some());
                let sinr = links.sinr_db(
                    msg.from as usize,
                    receiver,
                    radio,
                    sim.noise_dbm(receiver as NodeId),
                );
                let pe = radio.packet_error(sinr);
                let received = pe <= 0.0 || hop_draw(sim.seed(), &msg, receiver as NodeId) >= pe;
                attempts.push((sim.tick(), msg.from, receiver, msg.seq, received, sinr));
            }
        }
    }
    println!("quiet Far Valleys original-sender one-way attempts: {attempts:?}");
    assert_eq!(attempts.len(), 10);
    assert_eq!(attempts.iter().filter(|attempt| attempt.4).count(), 8);
    assert_eq!(sim.metrics().messages_delivered, 189_389);
    assert_eq!(sim.radio().unwrap().stats().lost_to_error, 27);
    assert_eq!(sim.radio().unwrap().stats().unreachable, 18_622);
    // The ten attempts explain the entire difference from the run without them (the totals include M2c's coverage
    // slices, and are the run's since v0.3.2 resolves claims by position: the ten attempts are the same ten): 8
    // deliveries, 2 channel errors, all ten removed from unreachable. No source was present, and the floor stayed exact.
    assert_eq!(sim.metrics().messages_delivered - 8, 189_381);
    assert_eq!(sim.radio().unwrap().stats().lost_to_error - 2, 25);
    assert_eq!(sim.radio().unwrap().stats().unreachable + 10, 18_632);
}
