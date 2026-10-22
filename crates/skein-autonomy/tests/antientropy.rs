//! Intent anti-entropy in one component (M2 spec §4.2, D17, this plan's R4): holders answer a deaf drone's stale
//! heartbeats in two bursts, then one per cycle, 30 s after the cycle's last and doubling; a fresher heard_station starts
//! afresh; a holder that missed a burst adds at most one; the station's copies suppress for 5 s and never count.

use skein_autonomy::intent::IntentSync;
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Message, NodeId, Payload};
use skein_model::view::Activity;

const HOLDERS: NodeId = 20;
const DEAF: NodeId = 21;

fn v1() -> MissionIntent {
    MissionIntent {
        version: 1,
        ..MissionIntent::default()
    }
}
fn copy(from: NodeId, sent_tick: u64) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Intent(v1()),
    }
}
fn stale(sent_tick: u64, heard_station: u64) -> Message {
    Message {
        from: DEAF,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            activity: Activity::Search,
            held: None,
            heard_station: Some(heard_station),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }),
    }
}

/// Holders 1..=20 took version 1 from the station's copy sent at tick 0. The deaf drone hears nothing and heartbeats at its
/// phase with `heard_station(t)`. Each send at tick t reaches every other holder at t + 1, unless `dropped(t, holder)`.
/// Returns each burst: its tick and its senders.
fn run(
    end: u64,
    heard_station: impl Fn(u64) -> u64,
    dropped: impl Fn(u64, NodeId) -> bool,
) -> Vec<(u64, Vec<NodeId>)> {
    let mut holders: Vec<IntentSync> = (0..HOLDERS)
        .map(|_| {
            let mut s = IntentSync::default();
            s.hear(&[copy(GROUND_STATION, 0)]);
            s
        })
        .collect();
    let (mut in_flight, mut bursts) = (Vec::<Message>::new(), Vec::new());
    for t in 1..=end {
        let arriving = std::mem::take(&mut in_flight);
        let mut senders = Vec::new();
        for (k, h) in holders.iter_mut().enumerate() {
            let id = k as NodeId + 1;
            let inbox: Vec<Message> = arriving
                .iter()
                .filter(|m| m.from != id && !dropped(m.sent_tick, id))
                .cloned()
                .collect();
            h.hear(&inbox);
            if (t + u64::from(id)).is_multiple_of(10) && h.resend(t).is_some() {
                in_flight.push(copy(id, t));
                senders.push(id);
            }
        }
        if (t + u64::from(DEAF)).is_multiple_of(10) {
            in_flight.push(stale(t, heard_station(t)));
        }
        if !senders.is_empty() {
            bursts.push((t, senders));
        }
    }
    bursts
}

#[test]
fn copies_answering_a_deaf_drone_go_out_in_two_ticks_then_one_tick_per_cycle() {
    // The station's copy at 0 suppresses until 50. Holders 10 and 20 share the phase at ticks ≡ 0 mod 10.
    assert_eq!(
        run(2000, |_| 5, |_, _| false),
        vec![
            (50, vec![10, 20]),
            (100, vec![10, 20]),
            (400, vec![10, 20]),
            (1000, vec![10, 20])
        ]
    );
}

#[test]
fn a_fresher_heard_station_starts_the_cycles_afresh() {
    let ticks: Vec<u64> = run(2000, |t| if t >= 1099 { 1050 } else { 5 }, |_, _| false)
        .iter()
        .map(|b| b.0)
        .collect();
    assert_eq!(ticks, vec![50, 100, 400, 1000, 1100, 1150, 1450]);
}

#[test]
fn a_holder_that_missed_a_burst_adds_at_most_one() {
    let bursts = run(2000, |_| 5, |sent, holder| sent == 100 && holder == 3);
    assert_eq!(
        bursts.iter().map(|b| b.0).collect::<Vec<_>>(),
        vec![50, 100, 107, 407, 1007]
    );
    assert_eq!(
        bursts[2].1,
        vec![3],
        "only the holder that missed it sends the extra burst"
    );
}

#[test]
fn the_stations_copy_suppresses_for_5_s_and_never_counts_as_a_burst() {
    let mut h = IntentSync::default();
    h.hear(&[copy(GROUND_STATION, 0)]);
    h.hear(&[stale(205, 5), copy(GROUND_STATION, 200)]);
    assert!(
        h.resend(210).is_none(),
        "the station's copy at 200 suppresses until 250"
    );
    h.hear(&[stale(245, 5)]);
    assert!(h.resend(250).is_some());
    h.hear(&[stale(295, 5)]);
    assert!(
        h.resend(300).is_some(),
        "the station's copies are not bursts: this is cycle 0's second"
    );
    h.hear(&[stale(345, 5)]);
    assert!(
        h.resend(350).is_none(),
        "cycle 1 waits 30 s after cycle 0's last, at 300"
    );
    // Each phase takes the pending advertisers, so the deaf drone's later heartbeats set it again.
    h.hear(&[stale(585, 5)]);
    assert!(
        h.resend(590).is_none(),
        "the wait holds until 600 with the advertiser pending"
    );
    h.hear(&[stale(595, 5)]);
    assert!(h.resend(600).is_some());
}
