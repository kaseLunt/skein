//! A restore between two bursts resumes D17's backoff identically: every field of `IntentSync` is state.
use skein_autonomy::intent::IntentSync;
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Message, Payload};
use skein_model::view::Activity;

fn copy(from: u32, t: u64) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick: t,
        payload: Payload::Intent(MissionIntent {
            version: 1,
            ..MissionIntent::default()
        }),
    }
}
fn stale(t: u64) -> Message {
    Message {
        from: 9,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick: t,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            activity: Activity::Search,
            held: None,
            heard_station: Some(5),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }),
    }
}

#[test]
fn a_restore_between_two_bursts_resumes_the_backoff_identically() {
    let step = |h: &mut IntentSync, t: u64| {
        h.hear(&[stale(t - 1)]);
        if t.is_multiple_of(10) {
            h.resend(t).map(|_| t)
        } else {
            None
        }
    };
    let mut direct = IntentSync::default();
    direct.hear(&[copy(GROUND_STATION, 0)]);
    let mut sent: Vec<u64> = (1..=250).filter_map(|t| step(&mut direct, t)).collect();
    let mut restored: IntentSync =
        postcard::from_bytes(&postcard::to_allocvec(&direct).unwrap()).unwrap();
    for t in 251..=1500 {
        let (a, b) = (step(&mut direct, t), step(&mut restored, t));
        assert_eq!(a, b, "tick {t}");
        sent.extend(a);
    }
    assert_eq!(sent, vec![50, 100, 400, 1000]);
}
