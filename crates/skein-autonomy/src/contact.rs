//! What THIS drone has heard from the ground station, and the heartbeat that reports it (M2 spec
//! §4.1). Every drone policy heartbeats through `heartbeat`, so the station reads the same fields
//! from each. A drone knows it heard the station only from station messages in its own inbox.
//! The other direction, whether the station hears a drone, is the station's own knowledge,
//! `station::Contact`.

use serde::{Deserialize, Serialize};
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Held, Message, Payload};
use skein_model::radio_observation::RadioReport;
use skein_model::view::{Activity, LocalView, Outgoing};

/// What THIS drone has heard from the station: the newest `sent_tick` among the messages from
/// node 0 in its own inbox. Not whether the station hears this drone, which is `station::Contact`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StationContact {
    heard: Option<u64>,
}

impl StationContact {
    /// Note every message from the ground station in `inbox`.
    pub fn hear(&mut self, inbox: &[Message]) {
        for m in inbox.iter().filter(|m| m.from == GROUND_STATION) {
            self.heard = Some(self.heard.map_or(m.sent_tick, |h| h.max(m.sent_tick)));
        }
    }

    pub fn heard(&self) -> Option<u64> {
        self.heard
    }
}

/// What a drone reports about itself in its heartbeat, beside its navigation state and what it heard from the station.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Own {
    pub activity: Activity,
    pub held: Option<Held>,
    pub intent_version: u32,
    pub climbed: bool,
    pub value: f64,
    pub guarded: bool,
}

/// This drone's heartbeat: its navigation state, what it is doing, and what it last heard from the
/// station.
pub fn heartbeat(
    view: &LocalView<'_>,
    own: Own,
    contact: StationContact,
    radio: Option<&RadioReport>,
) -> Outgoing {
    let hb = Heartbeat {
        pos: view.nav.pos,
        vel: view.nav.vel,
        activity: own.activity,
        held: own.held,
        heard_station: contact.heard(),
        intent_version: own.intent_version,
        climbed: own.climbed,
        value: own.value,
        guarded: own.guarded,
    };
    Outgoing {
        to: Dest::Broadcast,
        payload: match radio {
            Some(radio) => Payload::RadioHeartbeat {
                heartbeat: hb,
                radio: radio.clone(),
            },
            None => Payload::Heartbeat(hb),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::msg::PatrolArea;

    fn from(from: u32, sent_tick: u64) -> Message {
        Message {
            from,
            seq: 0,
            to: Dest::Broadcast,
            sent_tick,
            payload: Payload::PatrolArea {
                area: PatrolArea {
                    center: skein_model::geom::Vec2::ZERO,
                    radius: 1.0,
                },
                seq: 1,
            },
        }
    }

    #[test]
    fn only_the_newest_station_message_counts_whatever_order_it_arrives_in() {
        let mut contact = StationContact::default();
        contact.hear(&[from(3, 12)]);
        assert_eq!(contact.heard(), None, "a teammate is not the station");
        contact.hear(&[
            from(GROUND_STATION, 30),
            from(GROUND_STATION, 20),
            from(5, 40),
        ]);
        assert_eq!(contact.heard(), Some(30));
        contact.hear(&[from(GROUND_STATION, 25)]);
        assert_eq!(
            contact.heard(),
            Some(30),
            "a late, older message changes nothing"
        );
        contact.hear(&[]);
        assert_eq!(contact.heard(), Some(30));
    }
}
