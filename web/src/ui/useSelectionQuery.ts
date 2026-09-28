import { useEffect, useRef } from 'react';
import { type Selection, useStore } from '../state/store';
import { LINK, LINK_STRIDE } from '../transport/frame';
import type { QueryKind, QueryResults, SimTransport } from '../transport/types';

/** A queried drone is asked again this often, Hz (spec §9 rule 7: the panel's figures at 2 Hz). */
export const QUERY_HZ = 2;

/**
 * The drone whose decision record the panel shows: the selected drone, or the selected track's
 * custodian (a drone handing it over when that is all that links to it). The links are drone state
 * in every lens (plan departure 5).
 */
export function queriedDrone(selection: Selection | null, links: Float32Array | undefined): number | null {
  if (!selection) return null;
  if (selection.kind === 'drone') return selection.id;
  if (!links) return null;
  let handing: number | null = null;
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.origin] !== selection.origin || links[i + LINK.seq] !== selection.seq) continue;
    if (links[i + LINK.kind] === 0) return links[i + LINK.drone];
    handing ??= links[i + LINK.drone];
  }
  return handing;
}

/**
 * What a `QueryPoller` asks about and where the answers go, read afresh on every poll: a hook
 * replaces these after each render, so a caller's inline closures never go stale.
 */
export interface QuerySources<K extends QueryKind> {
  /** The drone to ask about, or null for none. */
  subject(): number | null;
  deliver(result: QueryResults[K] | null): void;
  /**
   * Values whose change asks again at once, even about the same drone (a new selection, a seek),
   * compared one by one.
   */
  watch?(): readonly unknown[];
}

const NOTHING_WATCHED: readonly unknown[] = [];

const sameValues = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/**
 * One drone query kept current (spec §4.3: the selected drone is "fetched on demand through
 * query"): each `poll` asks `transport` for query `kind` about the drone `sources.subject` names,
 * one query at a time, and hands each answer to `sources.deliver` if that drone is still the one
 * named. With none it delivers `null` once. `onChange` asks at once when the drone named or the
 * watched value changed. The panel runs one for its drone record; the "View as" lens can run another.
 */
export class QueryPoller<K extends QueryKind> {
  private busy = false;
  private holding = false;
  private stopped = false;
  private named: number | null | undefined = undefined;
  private watched: readonly unknown[] | undefined = undefined;

  constructor(
    private readonly kind: K,
    private readonly sources: QuerySources<K>,
    private readonly transport: () => Pick<SimTransport, 'query'> | null,
  ) {}

  /** Deliver nothing more, not even an answer already on its way. */
  stop(): void {
    this.stopped = true;
  }

  /** Poll at once if the drone named or a watched value changed since the last look. */
  onChange(): void {
    const id = this.sources.subject();
    const watched = this.sources.watch?.() ?? NOTHING_WATCHED;
    if (id === this.named && this.watched !== undefined && sameValues(watched, this.watched)) return;
    this.named = id;
    this.watched = watched;
    this.poll();
  }

  poll(): void {
    if (this.stopped) return;
    const id = this.sources.subject();
    if (id === null) {
      if (this.holding) {
        this.holding = false;
        this.sources.deliver(null);
      }
      return;
    }
    const transport = this.transport();
    if (!transport || this.busy) return;
    this.busy = true;
    transport.query(this.kind, id).then(
      (result) => {
        this.busy = false;
        if (this.stopped) return;
        // The answer is for a drone no longer asked about: ask about the one named now.
        if (this.sources.subject() !== id) {
          this.poll();
          return;
        }
        this.holding = true;
        this.sources.deliver(result);
      },
      // A refused query (a session restarting) is dropped: the next poll asks again.
      () => {
        this.busy = false;
      },
    );
  }
}

/**
 * Run a `QueryPoller` while the component is mounted: at `hz`, and at once whenever the store
 * changes what `subject` names or what `watch` returns. `subject`, `deliver` and `watch` are held
 * in a ref refreshed after every render, so the latest ones are used even if a caller passes
 * inline closures.
 */
export function usePolledQuery<K extends QueryKind>(
  kind: K,
  subject: () => number | null,
  deliver: (result: QueryResults[K] | null) => void,
  watch?: () => readonly unknown[],
  hz = QUERY_HZ,
): void {
  const sources = useRef<QuerySources<K>>({ subject, deliver, watch });
  useEffect(() => {
    sources.current.subject = subject;
    sources.current.deliver = deliver;
    sources.current.watch = watch;
  });
  useEffect(() => {
    const poller = new QueryPoller(kind, sources.current, () => useStore.getState().transport);
    poller.onChange();
    const timer = setInterval(() => poller.poll(), 1000 / hz);
    const unsubscribe = useStore.subscribe(() => poller.onChange());
    return () => {
      clearInterval(timer);
      unsubscribe();
      poller.stop();
    };
  }, [kind, hz]);
}

const selectedDrone = () => {
  const { selection, curr } = useStore.getState();
  return queriedDrone(selection, curr?.links);
};

const setDroneInfo: (info: QueryResults['drone'] | null) => void = (info) => useStore.getState().setDroneInfo(info);

/**
 * What asks the selection's query again at once: a new selection, even of the same drone (a track's
 * custodian selected right after the track), since selecting clears `droneInfo`; and a seek, which
 * drops it (the rule `usableInfo` states).
 */
export const selectionWatch = (): readonly unknown[] => {
  const { selection, seeks } = useStore.getState();
  return [selection, seeks];
};

/** What asks the View-as query again at once: a seek, which drops the view (`usableView`). */
export const seekWatch = (): readonly unknown[] => [useStore.getState().seeks];

/** Keep the store's `droneInfo` current for the selection: the selected drone, or the selected track's custodian. */
export function useSelectionQuery(): void {
  usePolledQuery('drone', selectedDrone, setDroneInfo, selectionWatch);
}
