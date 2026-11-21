//! Intent anti-entropy (M2 spec §4.2, D17). Every drone keeps the newest station-authored intent it hears from any sender,
//! and re-sends it at its heartbeat phase when a teammate's heartbeat advertises an older version, unless a copy came
//! within 5 s or it sent one within 5 s. Holders count the bursts they heard (the copies of one version sent in one tick,
//! their own included) per stale advertiser, since its reported `heard_station`, in D17's cycles: two bursts, then one
//! 30 s after the cycle's last, the wait doubling each cycle. So a deaf drone's stale heartbeats cannot draw a flood.

use serde::{Deserialize, Serialize};
use skein_model::mission::MissionIntent;
use skein_model::msg::{GROUND_STATION, Message, NodeId, Payload};

/// A copy of the held version heard within this many ticks suppresses a re-send, and a holder sends a version at most
/// this often (5 s).
pub const SUPPRESS_TICKS: u64 = 50;
/// Cycle 1's wait after cycle 0's last burst (30 s), doubling with each later cycle. A burst less than this after the one
/// before belongs to that one's cycle.
pub const CYCLE_WAIT_TICKS: u64 = 300;
/// Bursts kept per version, the newest. Past this many the oldest are forgotten and an advertiser's cycles are counted
/// from a later burst. With two or more bursts kept since its `heard_station` its latest cycle is complete, so even then
/// the next burst waits at least `CYCLE_WAIT_TICKS` after the last one heard.
pub const BURST_MEMORY: usize = 32;
/// The station re-broadcasts its intent every 10 s, once an order exists (§4.2; R2).
pub const REBROADCAST_TICKS: u64 = 100;

/// Cycle c's wait after its last burst, `CYCLE_WAIT_TICKS`·2^c, by shift and saturating.
fn cycle_wait(c: u32) -> u64 {
    1u64.checked_shl(c)
        .map_or(u64::MAX, |m| CYCLE_WAIT_TICKS.saturating_mul(m))
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct IntentSync {
    intent: MissionIntent,
    /// The sent ticks of the drone copies of `intent.version` heard, own included, ascending and distinct.
    bursts: Vec<u64>,
    /// The newest sent tick of any copy of version ≥ `intent.version` heard, the station's included.
    last_copy: Option<u64>,
    /// This drone's last copy of `intent.version`.
    last_sent: Option<u64>,
    /// The stale advertisers heard since the last phase, ascending by node, each with its reported `heard_station`.
    pending: Vec<(NodeId, Option<u64>)>,
}

impl IntentSync {
    pub fn intent(&self) -> &MissionIntent {
        &self.intent
    }

    fn burst(&mut self, at: u64) {
        if let Err(k) = self.bursts.binary_search(&at) {
            self.bursts.insert(k, at);
            if self.bursts.len() > BURST_MEMORY {
                self.bursts.remove(0);
            }
        }
    }

    /// Take this tick's copies first, then its heartbeats, so a copy arriving beside a heartbeat it answers is held before
    /// the heartbeat is judged stale.
    pub fn hear(&mut self, inbox: &[Message]) {
        for m in inbox {
            let Payload::Intent(i) = &m.payload else {
                continue;
            };
            let newer = i.version > self.intent.version
                || (i.version == self.intent.version && i.refresh_tick > self.intent.refresh_tick);
            if i.version > self.intent.version {
                (self.bursts, self.last_sent) = (Vec::new(), None);
                self.pending.clear();
            }
            if newer {
                self.intent = i.clone();
            }
            if i.version >= self.intent.version {
                self.last_copy = Some(self.last_copy.map_or(m.sent_tick, |c| c.max(m.sent_tick)));
                if m.from != GROUND_STATION && i.version == self.intent.version {
                    self.burst(m.sent_tick);
                }
            }
        }
        for m in inbox {
            if m.from == GROUND_STATION {
                continue;
            }
            let Some(hb) = m.payload.heartbeat() else {
                continue;
            };
            if hb.intent_version < self.intent.version {
                match self.pending.binary_search_by_key(&m.from, |p| p.0) {
                    Ok(k) => self.pending[k].1 = hb.heard_station,
                    Err(k) => self.pending.insert(k, (m.from, hb.heard_station)),
                }
            }
        }
    }

    /// D17's allowance for an advertiser that reported `heard_station`. The bursts heard since then fall into cycles, each
    /// a maximal run of bursts less than `CYCLE_WAIT_TICKS` apart. Cycle 0 allows two bursts and every later cycle one;
    /// once the latest cycle c is complete, the next burst is allowed from its last burst + `CYCLE_WAIT_TICKS`·2^c. A
    /// holder that missed a burst sends its own at its next phase, within the cycle it missed, so the holders that heard
    /// both count it in that cycle, the holder counts it as that cycle's burst, and they agree again: each miss adds at
    /// most one burst.
    fn allows(&self, now: u64, heard_station: Option<u64>) -> bool {
        let after = heard_station.unwrap_or(0);
        let mut since = self.bursts.iter().copied().filter(|&t| t > after);
        let Some(first) = since.next() else {
            return true;
        };
        // The latest cycle: its index, its bursts and its last burst. `bursts` ascends, so `t > last`.
        let (mut cycle, mut count, mut last) = (0u32, 1usize, first);
        for t in since {
            if t - last < CYCLE_WAIT_TICKS {
                count += 1;
            } else {
                (cycle, count) = (cycle.saturating_add(1), 1);
            }
            last = t;
        }
        let allowance = if cycle == 0 { 2 } else { 1 };
        count < allowance || now >= last.saturating_add(cycle_wait(cycle))
    }

    /// At this drone's heartbeat phase: the intent to re-broadcast, if any stale advertiser is pending and D17 allows it.
    /// The pending set is cleared either way: the advertiser's next heartbeat, a second later, sets it again.
    pub fn resend(&mut self, now: u64) -> Option<MissionIntent> {
        let pending = std::mem::take(&mut self.pending);
        let quiet = |t: Option<u64>| t.is_none_or(|t| now >= t + SUPPRESS_TICKS);
        if self.intent.version == 0
            || pending.is_empty()
            || !quiet(self.last_copy)
            || !quiet(self.last_sent)
        {
            return None;
        }
        if !pending.iter().any(|&(_, hs)| self.allows(now, hs)) {
            return None;
        }
        (self.last_sent, self.last_copy) = (Some(now), Some(now));
        self.burst(now);
        Some(self.intent.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cycles_wait_doubles_from_30_s_and_saturates() {
        let waits: Vec<u64> = (0..4).map(cycle_wait).collect();
        assert_eq!(waits, vec![300, 600, 1200, 2400]);
        assert_eq!(cycle_wait(62), u64::MAX, "300 · 2^62 overflows");
        assert_eq!(cycle_wait(64), u64::MAX, "a shift past the width");
        assert_eq!(cycle_wait(u32::MAX), u64::MAX);
    }
}
