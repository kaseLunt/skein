// What the identity-take scan (tools/tour/identity-takes.mjs) computes from a run's events with no run: which station
// number held which identity when, and the takes that meet the scan's premise. Tested in tools/tour/scenes.test.mjs.

/** A track identity as a key: `origin.seq`, as the console writes `D8·#2`. */
export const identityKey = (track) => `${track.origin}.${track.seq}`;

/**
 * The spans of a run's operator picture, from its events in tick order: for each identity, each stretch a station number
 * held it (`from` to `until`, the tick it left, or `end` while it still holds it) with how it left (`dropped`, a loss with
 * no neighbour; `dropped beside a neighbour`, a likely duplicate; `renamed`, the track took another identity; `merged`,
 * another number took the identity over it; `held` at the run's end); and for each number, the tick it was confirmed
 * and the identity it was confirmed under.
 *
 * A rename (`TrackRenamed`) moves the track that held `old` onto `new` under `number`. Where another number held `new`,
 * the two merge and that number or the renamed one is `retired`: the identity then passes to `number` if it was not its
 * holder already.
 */
export function identitySpans(events, end) {
  const spans = new Map();
  const holder = new Map();
  const confirmed = new Map();
  const open = (id, number, tick) => {
    holder.set(id, { number, from: tick });
  };
  const close = (id, tick, how) => {
    const h = holder.get(id);
    if (h === undefined) return;
    if (!spans.has(id)) spans.set(id, []);
    spans.get(id).push({ number: h.number, from: h.from, until: tick, how });
    holder.delete(id);
  };
  for (const e of events) {
    const k = e.kind;
    if ('TrackConfirmed' in k) {
      const id = identityKey(k.TrackConfirmed.track);
      open(id, k.TrackConfirmed.number, e.tick);
      confirmed.set(k.TrackConfirmed.number, { tick: e.tick, as: id });
    } else if ('TrackDropped' in k) {
      close(identityKey(k.TrackDropped.track), e.tick, k.TrackDropped.neighbor === null ? 'dropped' : 'dropped beside a neighbour');
    } else if ('TrackRenamed' in k) {
      const r = k.TrackRenamed;
      const [from, to] = [identityKey(r.old), identityKey(r.new)];
      const was = holder.get(to);
      close(from, e.tick, 'renamed');
      if (was === undefined) open(to, r.number, e.tick);
      else if (was.number !== r.number) {
        close(to, e.tick, 'merged');
        open(to, r.number, e.tick);
      }
    }
  }
  for (const id of [...holder.keys()]) close(id, end, 'held');
  return { spans, confirmed };
}

/**
 * The takes of a run that meet the scan's premise, in tick order. A take: station number N comes to hold identity X by a
 * rename onto it while no track holds it (the stretch begins on a tick no stretch of X ends on by a merge), and
 * - another number M held X before, for `heldTicks` or more, and had left it;
 * - N was confirmed after M left X, under another identity, so there is a tick with neither N nor X in the picture, and
 *   one with N in it under the other identity while no track holds X;
 * - N then holds X for `keepsTicks` or more.
 * Each with M's stretch, N's confirmation, the tick of the take and the tick N leaves X.
 */
export function identityTakes(events, end, { heldTicks, keepsTicks }) {
  const { spans, confirmed } = identitySpans(events, end);
  const takes = [];
  for (const [identity, list] of spans) {
    list.forEach((span, i) => {
      const born = confirmed.get(span.number);
      // Taken by a rename onto an identity nobody held: not the tick the number was confirmed under it, and no merge there.
      if (i === 0 || born === undefined || (born.tick === span.from && born.as === identity)) return;
      if (list.some((s) => s.until === span.from && s.how === 'merged')) return;
      const before = list.slice(0, i).filter((s) => s.number !== span.number && s.until - s.from >= heldTicks);
      const last = before[before.length - 1];
      if (last === undefined || born.as === identity || born.tick <= last.until || born.tick >= span.from) return;
      // No track holds the identity from the tick the other number left it to the take.
      if (list.slice(0, i).some((s) => s.until > last.until)) return;
      if (span.until - span.from < keepsTicks) return;
      takes.push({ number: span.number, identity, takes_tick: span.from, leaves_tick: span.until, leaves: span.how, confirmed_tick: born.tick, confirmed_as: born.as, before: last });
    });
  }
  return takes.sort((a, b) => a.takes_tick - b.takes_tick);
}

/** The identities of a run's real losses (`dropped`, no neighbour) that a number comes to hold again afterwards, as `identity: [numbers]`. */
export function lostIdentitiesTaken(events, end) {
  const { spans } = identitySpans(events, end);
  const out = {};
  for (const [identity, list] of spans) {
    list.forEach((span, i) => {
      if (span.how === 'dropped' && i + 1 < list.length) out[identity] = list.slice(i + 1).map((s) => s.number);
    });
  }
  return out;
}
