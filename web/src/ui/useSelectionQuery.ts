import { useEffect, useRef } from 'react';
import { lensContact } from '../scene/contact';
import { askedHolder } from '../scene/holders';
import { type Selection, shownSelectionOf, useStore } from '../state/store';
import type { QueryKind, QueryResults, SimTransport } from '../transport/types';
import { QUERY_HZ } from './rates';

/**
 * The drone whose decision record the panel shows: the selected drone, or the selected track's
 * custodian (a drone handing it over when that is all that links to it), by the one holder rule
 * (`askedHolder`, `holders.ts`). The links are the station's in Picture and Truth (`Sim::custody_holders`); under View
 * as, the viewed drone's own claims.
 */
export function queriedDrone(selection: Selection | null, links: Float32Array | undefined): number | null {
  if (!selection) return null;
  if (selection.kind === 'drone') return selection.id;
  return links ? askedHolder(links, selection.origin, selection.seq) : null;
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
 * watched value changed, or, with a query out, as soon as that one returns. The panel runs one for its drone record; the "View as" lens can run another.
 */
export class QueryPoller<K extends QueryKind> {
  private busy = false;
  /** A change came while a query was out (`onChange`): its answer is for before it, so ask again once it returns. */
  private again = false;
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
    // A query already out answers for before the change: one more once it returns (Task 12d B4: a pause's own tick).
    if (this.busy) this.again = true;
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
    this.again = false;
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
        // A change came while it was out: ask again at once for after it.
        if (this.again) this.poll();
      },
      // A refused query (a session restarting) is dropped: the next poll asks again.
      () => {
        this.busy = false;
      },
    );
  }
}

/**
 * Run a `QueryPoller` while the component is mounted: at `hz` (by default at `QUERY_HZ`, the queries' rate (D4), so the
 * footprint, the View-as coverage wash and the NIS trace keep their pace while the cards' words change once a second), and
 * at once whenever the store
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

/**
 * The drone whose live record the selection's query asks for (`queriedDrone`). D12: outside View as only a heard drone has a
 * live card and footprint, so a silent or never-heard drone's record is never asked for, by the one contact-by-lens rule
 * (`lensContact`) over the landed engine frame's CONTACT (`curr.contact`, exactly its rows). A selected track's custodian
 * comes from the station's links, so it is heard by construction.
 */
export const selectedDrone = (): number | null => {
  const s = useStore.getState();
  const { selection, curr, lens } = s;
  if (selection?.kind === 'drone' && curr && lensContact(lens, curr.contact, selection.id) !== 'heard') return null;
  // A track selection's custodian is the custodian of the track that shows it at the tick shown (`shownSelectionOf`): its
  // station number's, none when the picture holds none.
  return queriedDrone(shownSelectionOf(s), curr?.links);
};

const setDroneInfo: (info: QueryResults['drone'] | null) => void = (info) => useStore.getState().setDroneInfo(info);

/**
 * The drone whose station card is asked for: the selected drone in Picture and Truth, whatever its contact (a heard drone's
 * card shows its Radio section from it); none under View as, which shows the drone's own record (D12).
 */
export const stationSubject = (): number | null => {
  const { selection, lens } = useStore.getState();
  return selection?.kind === 'drone' && lens !== 'view' ? selection.id : null;
};

const setStationInfo = (info: QueryResults['station'] | null) => useStore.getState().setStationInfo(info);

/**
 * What asks the selection's query again at once: a new selection, even of the same drone (a track's
 * custodian selected right after the track), since selecting clears `droneInfo`; a seek, which
 * drops it (the rule `usableInfo` states); and a pause or play, so the paused tick's answer, the one a
 * paused track card draws (`cardInfo`), comes without waiting for the next poll (Task 12d B4).
 */
export const selectionWatch = (): readonly unknown[] => {
  const { selection, seeks, playing } = useStore.getState();
  return [selection, seeks, playing];
};

/** What asks the View-as query again at once: a seek, which drops the view (`usableView`). */
export const seekWatch = (): readonly unknown[] => [useStore.getState().seeks];

/** Keep the store's `droneInfo` current for the selection: the selected drone, or the selected track's custodian. */
export function useSelectionQuery(): void {
  usePolledQuery('drone', selectedDrone, setDroneInfo, selectionWatch);
}

/**
 * Keep the store's `stationInfo` current for the selected drone (U8): at the drone queries' default rate (`QUERY_HZ`),
 * asked again at once at a new selection, a seek, a pause or play (`selectionWatch`), as the drone card's query is.
 */
export function useStationQuery(): void {
  usePolledQuery('station', stationSubject, setStationInfo, selectionWatch);
}
