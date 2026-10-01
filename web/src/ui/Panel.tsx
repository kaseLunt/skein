import { type KeyboardEvent, useEffect, useRef } from 'react';
import { flyTo } from '../scene/CameraRig';
import { selectionKey } from '../state/selection';
import { type Lens, type Selection, useStore } from '../state/store';
import { DronePanel } from './DronePanel';
import { ChevronLeftIcon, CloseIcon } from './icons';
import { MOVE_KEYS, TITLES, modelOf } from './ListPanel';
import { type ListPanel, stepRows } from './lists';
import { filterGroups } from './search';
import { TrackPanel } from './TrackPanel';
import { useSelectionQuery } from './useSelectionQuery';

/**
 * Whose knowledge the card shows, by lens (Task 6 review m-4): under View as the card is the drone's own record (`D12's own
 * record`): a drone's card its own identities, its own copy of the intent, no report age; a track's card the viewed drone's
 * own record of that track (design §5; Task 2 review m1). Every other card is the ground station's (`Operator picture`): in
 * Picture and Truth a drone's card gives the station's report age, task and track numbers beside the record the drone
 * reports, a track's card the station's track, and Truth's evaluator adds to the stage and the track card's last fact.
 */
export function panelCaption(selection: Selection | null, lens: Lens, viewDrone: number | null): string | null {
  if (!selection) return null;
  if (lens !== 'view') return 'Operator picture';
  const whose = selection.kind === 'drone' ? selection.id : viewDrone;
  return whose === null ? 'Operator picture' : `D${whose}'s own record`;
}

/**
 * The control outside the card and the lists that the card was last opened from (the HUD's unheld cycle, a timeline
 * control): a closed card hands the focus back there (R10). Null when the card was opened from the map (the focus was on
 * the page) or from a list row, whose row is found by its selection key instead (a row the card replaced is gone).
 */
const opener: { el: HTMLElement | null } = { el: null };

/**
 * Note where each new selection is made from, at the moment it is made (`select`, before React removes anything): stepping
 * from inside the card (its ↑ ↓) keeps the opener. Returns what stops it.
 */
function followOpeners(card: () => HTMLElement | null): () => void {
  return useStore.subscribe((s, prev) => {
    if (s.selectSeq === prev.selectSeq || s.selection === null) return;
    const at = document.activeElement;
    if (at instanceof HTMLElement && card()?.contains(at)) return;
    opener.el = at instanceof HTMLElement && at !== document.body && !at.classList.contains('list-row') ? at : null;
  });
}

/** Whether `el` can take the focus now: still in the page, shown and enabled. */
const focusable = (el: HTMLElement | null): el is HTMLElement => el !== null && el.isConnected && el.getClientRects().length > 0 && !el.matches(':disabled');

/**
 * Hand the focus back from a closed card (design §3.2 F3; R10; Task 6 review m-5), never to the page: to the control it was
 * opened from, else to the list row of what it showed (`data-sel`), else to the rail's button for the open panel, Tracks
 * when none is open. Run once the list is back in the slot, a commit after the close. Only when the focus fell to the page,
 * from the card that went (its heading, a control in it, its close or back control) or from where it already was (a press
 * on the map): a focus elsewhere (the timeline's slider, a zoom button, a row) stays where the operator put it.
 */
function handBack(key: string, listPanel: ListPanel | null): void {
  const fell = document.activeElement === null || document.activeElement === document.body;
  const row = document.querySelector<HTMLElement>(`[data-testid="list-slot"] .list-row[data-sel="${key}"]`);
  const rail = document.querySelector<HTMLElement>(`.tool-rail button[aria-label="${TITLES[listPanel ?? 'tracks']}"]`);
  const to = [opener.el, row, rail].find(focusable);
  opener.el = null;
  if (fell) to?.focus();
}

/**
 * The inspector (design §3.1; main §7.4): the selection's card, docked over the canvas at the right, or in the list slot
 * below 1500 px (F3). Hidden with no selection. `data-selected` names what it shows (`selectionKey`): `none`, `drone:12`
 * or `track:12.3`; a caption says whose knowledge it shows (`panelCaption`).
 * - Its close control, and Esc, close the card (`closeCard`), and the focus goes back where the card came from (`handBack`).
 * - In the list slot (the laptop) the close control is a back control to the list, named by the open panel (Tracks when
 *   none is open, which it opens); the card's heading takes the focus as each card opens; and ↑ ↓ Home End step through
 *   the open list's entities, as its search filters them, selecting each and flying to it (F3).
 */
export function Panel({ slot }: { slot: 'right' | 'slot' | null }) {
  const selection = useStore((s) => s.selection);
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const listPanel = useStore((s) => s.listPanel);
  const returnTo = useStore((s) => s.returnTo);
  const closeCard = useStore((s) => s.closeCard);
  const setListPanel = useStore((s) => s.setListPanel);
  const session = useStore((s) => s.session);
  const aside = useRef<HTMLElement>(null);
  useSelectionQuery();
  const key = selection ? selectionKey(selection) : null;
  useEffect(() => followOpeners(() => aside.current), []);
  // In the list slot the card replaced the list, and the row that had the focus with it: the card's heading takes it.
  useEffect(() => {
    if (key !== null && slot === 'slot') aside.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }, [key, slot]);
  // A closed card hands the focus back once the list it gave way to is back (this commit's), then nothing more.
  useEffect(() => {
    if (returnTo === null) return;
    handBack(returnTo, useStore.getState().listPanel);
    useStore.getState().focusReturned();
  }, [returnTo]);
  if (!selection || key === null) return <aside ref={aside} className="panel inspector" data-testid="panel" data-selected="none" hidden />;
  const caption = panelCaption(selection, lens, viewDrone);
  const title = TITLES[listPanel ?? 'tracks'];
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (slot !== 'slot' || !session || !MOVE_KEYS.has(e.key)) return;
    const s = useStore.getState();
    const rows = filterGroups(modelOf(s.listPanel ?? 'tracks', s, session).groups, s.listQuery).flatMap((g) => g.rows);
    const to = stepRows(rows, key, e.key);
    if (!to?.select) return;
    e.preventDefault();
    if (selectionKey(to.select) === key) return;
    s.select(to.select);
    flyTo({ kind: 'selection' });
  };
  const back = () => {
    closeCard();
    if (listPanel === null) setListPanel('tracks');
  };
  const captionEl = caption ? <p className="panel-lens" data-testid="panel-lens">{caption}</p> : <span />;
  return (
    <aside ref={aside} className="panel inspector" data-testid="panel" data-selected={key} data-slot={slot ?? 'right'} onKeyDown={onKeyDown}>
      <div className="inspector-head">
        {slot === 'slot' ? (
          <>
            <button type="button" className="btn quiet back" data-testid="back" aria-label={`Back to ${title}`} title={listPanel !== null ? `Back to the ${title} list (Esc)` : `Close the card and open the ${title} list`} onClick={back}>
              <ChevronLeftIcon />
              {title}
            </button>
            {captionEl}
          </>
        ) : (
          <>
            {captionEl}
            <button type="button" className="icon-button" aria-label="Close" title="Close (Esc)" onClick={closeCard}>
              <CloseIcon />
            </button>
          </>
        )}
      </div>
      {/* Keyed by what is shown, so a new selection starts from its own figures. */}
      {selection.kind === 'drone' && <DronePanel key={key} id={selection.id} />}
      {selection.kind === 'track' && <TrackPanel key={key} origin={selection.origin} seq={selection.seq} />}
    </aside>
  );
}
