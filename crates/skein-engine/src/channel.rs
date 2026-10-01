//! Message transport. M0 uses an ideal channel: everything sent during tick t arrives at t + 1.
//! M2 adds an RF variant to `ChannelModel` without changing any decision code.

use serde::{Deserialize, Serialize};
use skein_model::msg::{Dest, Message};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct IdealChannel {
    in_flight: Vec<Message>,
}

impl IdealChannel {
    pub fn send(&mut self, msg: Message) {
        self.in_flight.push(msg);
    }

    /// Deliver every message in flight. `inboxes[i]` belongs to node `i`.
    pub fn deliver(&mut self, _tick: u64, inboxes: &mut [Vec<Message>]) -> u64 {
        // Inboxes are ordered by (sent_tick, from, seq), whatever the path (M2 spec §3.4, step 7).
        self.in_flight.sort_by_key(|m| (m.sent_tick, m.from, m.seq));
        let mut delivered = 0;
        for msg in self.in_flight.drain(..) {
            match msg.to {
                Dest::Broadcast => {
                    for (node, inbox) in inboxes.iter_mut().enumerate() {
                        if node as u32 != msg.from {
                            inbox.push(msg.clone());
                            delivered += 1;
                        }
                    }
                }
                Dest::Node(n) => {
                    if let Some(inbox) = inboxes.get_mut(n as usize) {
                        inbox.push(msg);
                        delivered += 1;
                    }
                }
            }
        }
        delivered
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum ChannelModel {
    Ideal(IdealChannel),
}

impl ChannelModel {
    pub fn send(&mut self, msg: Message) {
        match self {
            Self::Ideal(c) => c.send(msg),
        }
    }

    pub fn deliver(&mut self, tick: u64, inboxes: &mut [Vec<Message>]) -> u64 {
        match self {
            Self::Ideal(c) => c.deliver(tick, inboxes),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::geom::Vec3;
    use skein_model::msg::{Heartbeat, Payload};
    use skein_model::view::Activity;

    fn msg(from: u32, to: Dest) -> Message {
        Message {
            from,
            seq: 0,
            to,
            sent_tick: 4,
            payload: Payload::Heartbeat(Heartbeat {
                pos: Vec3::ZERO,
                vel: Vec3::ZERO,
                activity: Activity::Idle,
                held: None,
                heard_station: None,
            }),
        }
    }

    #[test]
    fn broadcast_reaches_everyone_but_the_sender() {
        let mut c = IdealChannel::default();
        c.send(msg(2, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        assert_eq!(c.deliver(5, &mut inboxes), 3);
        assert_eq!(
            inboxes.iter().map(Vec::len).collect::<Vec<_>>(),
            vec![1, 1, 0, 1]
        );
    }

    #[test]
    fn unicast_reaches_only_its_recipient_and_the_queue_empties() {
        let mut c = IdealChannel::default();
        c.send(msg(1, Dest::Node(3)));
        c.send(msg(1, Dest::Node(9)));
        let mut inboxes = vec![Vec::new(); 4];
        assert_eq!(c.deliver(5, &mut inboxes), 1);
        assert_eq!(inboxes[3].len(), 1);
        let mut again = vec![Vec::new(); 4];
        assert_eq!(c.deliver(6, &mut again), 0);
    }

    #[test]
    fn inboxes_are_in_sent_tick_sender_and_sequence_order() {
        let mut c = IdealChannel::default();
        for (from, seq) in [(2, 0), (0, 1), (1, 0), (0, 0)] {
            c.send(Message {
                seq,
                ..msg(from, Dest::Broadcast)
            });
        }
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver(5, &mut inboxes);
        assert_eq!(
            inboxes[3]
                .iter()
                .map(|m| (m.from, m.seq))
                .collect::<Vec<_>>(),
            vec![(0, 0), (0, 1), (1, 0), (2, 0)]
        );
    }
}
