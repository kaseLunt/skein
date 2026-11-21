//! A restore between two bursts resumes D17's backoff identically: every field of `IntentSync` is state. The value is
//! saved on a tick at which all five fields are set, and the restored value must equal it: the re-sends alone would not
//! show a lost field, since `last_sent` never decides a re-send that `last_copy` does not.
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
    // Saved at tick 103: the copy held, its bursts of ticks 50 and 100, the last copy heard and the last sent (both the
    // burst of tick 100), and the advertiser heard again since the phase at 100, pending for the phase at 110.
    let mut sent: Vec<u64> = (1..=103).filter_map(|t| step(&mut direct, t)).collect();
    assert_eq!(sent, vec![50, 100]);
    let saved = format!("{direct:?}");
    for field in [
        "version: 1",
        "bursts: [50, 100]",
        "last_copy: Some(100)",
        "last_sent: Some(100)",
        "pending: [(9, Some(5))]",
    ] {
        assert!(saved.contains(field), "{field} in {saved}");
    }
    let mut restored: IntentSync =
        postcard::from_bytes(&postcard::to_allocvec(&direct).unwrap()).unwrap();
    assert_eq!(restored, direct, "every field comes back as saved");
    for t in 104..=1500 {
        let (a, b) = (step(&mut direct, t), step(&mut restored, t));
        assert_eq!(a, b, "tick {t}");
        sent.extend(a);
    }
    assert_eq!(sent, vec![50, 100, 400, 1000]);
}
