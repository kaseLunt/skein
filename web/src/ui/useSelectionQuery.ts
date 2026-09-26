import { useEffect } from 'react';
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
 * One drone query kept current (spec §4.3: the selected drone is "fetched on demand through
 * query"): each `poll` asks `transport` for query `kind` about the drone `subject` names, one query
 * at a time, and hands each answer to `deliver` if `subject` still names that drone. With none
 * it delivers `null` once. The panel runs one for its drone record; the "View as" lens can run another.
 */
export class QueryPoller<K extends QueryKind> {
  private busy = false;
  private holding = false;
  private stopped = false;

  constructor(
    private readonly kind: K,
    private readonly subject: () => number | null,
    private readonly transport: () => Pick<SimTransport, 'query'> | null,
    private readonly deliver: (result: QueryResults[K] | null) => void,
  ) {}

  /** Deliver nothing more, not even an answer already on its way. */
  stop(): void {
    this.stopped = true;
  }

  poll(): void {
    if (this.stopped) return;
    const id = this.subject();
    if (id === null) {
      if (this.holding) {
        this.holding = false;
        this.deliver(null);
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
        if (this.subject() !== id) {
          this.poll();
          return;
        }
        this.holding = true;
        this.deliver(result);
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
 * changes what `subject` names (a new selection answers without waiting for the next poll).
 */
export function usePolledQuery<K extends QueryKind>(
  kind: K,
  subject: () => number | null,
  deliver: (result: QueryResults[K] | null) => void,
  hz = QUERY_HZ,
): void {
  useEffect(() => {
    const poller = new QueryPoller(kind, subject, () => useStore.getState().transport, deliver);
    let named = subject();
    poller.poll();
    const timer = setInterval(() => poller.poll(), 1000 / hz);
    const unsubscribe = useStore.subscribe(() => {
      const now = subject();
      if (now === named) return;
      named = now;
      poller.poll();
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
      poller.stop();
    };
    // `subject` and `deliver` read and write the store; callers pass module-level functions.
  }, [kind, hz]);
}

const selectedDrone = () => {
  const { selection, curr } = useStore.getState();
  return queriedDrone(selection, curr?.links);
};

const setDroneInfo: (info: QueryResults['drone'] | null) => void = (info) => useStore.getState().setDroneInfo(info);

/** Keep the store's `droneInfo` current for the selection: the selected drone, or the selected track's custodian. */
export function useSelectionQuery(): void {
  usePolledQuery('drone', selectedDrone, setDroneInfo);
}
