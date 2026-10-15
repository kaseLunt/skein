import { type KeyboardEvent, useEffect, useRef } from 'react';
import { flyTo } from '../scene/CameraRig';
import { selectionKey } from '../state/selection';
import { type Lens, type Selection, useStore } from '../state/store';
import { DronePanel } from './DronePanel';
import { CARD_CAPTION_ID } from './Card';
import { ChevronLeftIcon, CloseIcon } from './icons';
import { MOVE_KEYS, TITLES, modelOf, railButtonOf, selectedKeyOf } from './ListPanel';
import { type ListPanel, type SlotPanel, stepRows } from './lists';
import { filterGroups } from './search';
import { TrackPanel } from './TrackPanel';
import { useSelectionQuery, useStationQuery } from './useSelectionQuery';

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
 * control): Esc and the close control hand the focus back there (R10, the controller's focus ruling). Null when the card
 * was opened from the map (the focus was on the page) or from a list row, whose row is found by its selection key instead
 * (a row the card replaced is gone). The back control forgets it: back goes to the list.
 */
const opener: { el: HTMLElement | null } = { el: null };
/** Whether the keyboard's focus was in the card when the selection last changed: a rename remounts the card under it. */
const cardFocus = { had: false };

/**
 * Note, at the moment the selection changes (`select`, or a rename the store follows, before React removes anything),
 * whether the focus is in the card, and where each new selection is made from: stepping from inside the card (its ↑ ↓)
 * keeps the opener, and a rename is no selection. Returns what stops it.
 */
function noteSelections(card: () => HTMLElement | null): () => void {
  return useStore.subscribe((s, prev) => {
    if (s.selection === prev.selection) return;
    const at = document.activeElement;
    cardFocus.had = at instanceof HTMLElement && (card()?.contains(at) ?? false);
    if (s.selectSeq === prev.selectSeq || s.selection === null || cardFocus.had) return;
    opener.el = at instanceof HTMLElement && at !== document.body && !at.classList.contains('list-row') ? at : null;
  });
}

/**
 * Whether the card's heading takes the keyboard's focus after a commit that shows a card (`slot`, the right or the list
 * slot): at the laptop, when the operator selected (a row, a step, the map, the HUD), for the card replaced the list and
 * the row with it, or when the window narrowed with the focus on a row the card replaced; at either size, when the focus
 * was in the card and fell to the page as the card came back keyed anew (a rename, which is no selection: review I-2, the
 * re-review's n-1). Never otherwise, so a focus the operator put elsewhere stays. Pure.
 */
export function headingTakesFocus(n: { slot: 'right' | 'slot'; wasSlot: 'right' | 'slot' | null; selected: boolean; fell: boolean; inCard: boolean }): boolean {
  const laptop = n.slot === 'slot';
  return (laptop && n.selected) || (n.fell && (n.inCard || (laptop && n.wasSlot !== 'slot')));
}

/**
 * Whether the card's heading takes back a focus that a card control lost by going away while the card stayed, with no
 * selection made, so `headingTakesFocus` was never asked (the final review's I-1): the drone card asking again after a seek,
 * a track card whose track left the picture, a control turned disabled. It is `headingTakesFocus`'s rule for a focus fallen
 * from the card. Asked a frame after the focus left: `slot` is the card's, null once it closed; `fell`, the focus is on the
 * page; `gone`, the control that had it can no longer take it; `pressed`, a press moved it (on the map, which takes no
 * focus), so it stays where the operator put it. Pure.
 */
export function rescuesFocus(n: { slot: 'right' | 'slot' | null; fell: boolean; gone: boolean; pressed: boolean }): boolean {
  return n.slot !== null && n.gone && !n.pressed && headingTakesFocus({ slot: n.slot, wasSlot: n.slot, selected: false, fell: n.fell, inCard: true });
}

/** The list a card steps through with ↑ ↓ at the laptop (F3): its own entity's, Drones for a drone, Tracks for a track. */
export function cardList(kind: Selection['kind']): ListPanel {
  return kind === 'drone' ? 'drones' : 'tracks';
}

/** Whether `el` can take the focus now: still in the page, shown and enabled. */
const focusable = (el: HTMLElement | null): el is HTMLElement => el !== null && el.isConnected && el.getClientRects().length > 0 && !el.matches(':disabled');

/** Whether the focus is on the page itself: fallen from what had it, or never given. */
const fellToPage = (): boolean => document.activeElement === null || document.activeElement === document.body;

/** Give the heading of `card` the focus, scrolling nothing. */
const focusHeading = (card: HTMLElement | null): void => card?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });

/**
 * Hand the focus back from a closed card (design §3.2 F3; R10; Task 6 review m-5), never to the page: to the control it was
 * opened from, else to the list row of what it showed (`data-sel`), else to the rail's button for the open panel, Tracks
 * when none is open. Run once the list is back in the slot, a commit after the close. Only when the focus fell to the page,
 * from the card that went (its heading, a control in it, its close or back control) or from where it already was (a press
 * on the map): a focus elsewhere (the timeline's slider, a zoom button, a row) stays where the operator put it.
 */
function handBack(key: string, listPanel: SlotPanel | null): void {
  const fell = fellToPage();
  const row = document.querySelector<HTMLElement>(`[data-testid="list-slot"] .list-row[data-sel="${key}"]`);
  // By its `data-panel`, never its label, which a badge changes (`Alerts: 2 unacknowledged`).
  const rail = document.querySelector<HTMLElement>(railButtonOf(listPanel ?? 'tracks'));
  const to = [opener.el, row, rail].find(focusable);
  opener.el = null;
  if (fell) to?.focus();
}

/**
 * The inspector (design §3.1; main §7.4): the selection's card, docked over the canvas at the right, or in the list slot
 * below 1500 px (F3). Hidden with no selection. `data-selected` names what it shows (`selectionKey`): `none`, `drone:12`
 * or `track:12.3`; a caption says whose knowledge it shows (`panelCaption`).
 * - Its close control, and Esc, close the card (`closeCard`), and the focus goes back where the card came from (`handBack`).
 * - In the list slot (the laptop) the close control is a back control to the slot's panel, named by the open one (`Back to
 *   Alerts`; Tracks when none is open, which it opens), which hands the focus to the row of what the card showed, else to
 *   the panel's rail button (`handBack`); the card's heading takes the
 *   focus as the operator selects (never at a rename the store follows, review I-2); and ↑ ↓ Home End step through the
 *   card's own list, Drones for a drone and Tracks for a track (review m-5), as the open list's search filters it, selecting
 *   each and flying to it (F3); a drone the station never heard, which has no position, is selected alone (OD28).
 * - At either size, a focused control that goes away while the card stays (the drone card asking again after a seek, a
 *   track card whose track left the picture) hands the focus to the card's heading, never to the page (`rescuesFocus`; the
 *   final review's I-1).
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
  const selectSeq = useStore((s) => s.selectSeq);
  const aside = useRef<HTMLElement>(null);
  const seen = useRef({ seq: selectSeq, slot });
  useSelectionQuery();
  // The station's card of the selected drone (M2 §9, D12): a silent drone's card and footprint, a heard one's Radio section.
  useStationQuery();
  const key = selection ? selectionKey(selection) : null;
  useEffect(() => noteSelections(() => aside.current), []);
  // The card's heading takes the focus as `headingTakesFocus` says: the operator's selections at the laptop, and at either
  // size a focus that fell from the card when a rename keyed it anew, so it never lands on the page.
  useEffect(() => {
    const was = seen.current;
    seen.current = { seq: selectSeq, slot };
    if (key === null || slot === null) return;
    if (headingTakesFocus({ slot, wasSlot: was.slot, selected: selectSeq !== was.seq, fell: fellToPage(), inCard: cardFocus.had })) focusHeading(aside.current);
  }, [key, slot, selectSeq]);
  // A focused control that goes away while the card stays (no selection, so the effect above does not run) hands the focus
  // to the heading a frame on, as `rescuesFocus` says, never to the page (the final review's I-1). A press notes itself for
  // the task it runs in, the one where it moves the focus. DOM only: it asks the canvas for no frame.
  useEffect(() => {
    const card = aside.current;
    if (!card) return;
    const press = { now: false };
    const pressed = () => {
      press.now = true;
      setTimeout(() => (press.now = false));
    };
    const left = (e: FocusEvent) => {
      if (e.relatedTarget !== null || !(e.target instanceof HTMLElement)) return;
      const [from, byPress] = [e.target, press.now];
      requestAnimationFrame(() => {
        if (rescuesFocus({ slot: card.hidden ? null : slot, fell: fellToPage(), gone: !focusable(from), pressed: byPress })) focusHeading(card);
      });
    };
    card.addEventListener('focusout', left);
    document.addEventListener('pointerdown', pressed, true);
    document.addEventListener('mousedown', pressed, true);
    return () => {
      card.removeEventListener('focusout', left);
      document.removeEventListener('pointerdown', pressed, true);
      document.removeEventListener('mousedown', pressed, true);
    };
  }, [slot]);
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
    // The card's own list, filtered as the open list is when it is that list; an entity it does not hold steps nowhere.
    const list = cardList(selection.kind);
    const rows = filterGroups(modelOf(list, s, session).groups, list === s.listPanel ? s.listQuery : '').flatMap((g) => g.rows);
    // From the row that shows the selection, by the one rule the list's own selected row follows (`selectedKeyOf`).
    const shown = selectedKeyOf(rows, selection, s.lens === 'view');
    const at = rows.find((r) => r.key === shown)?.select;
    if (!at) return;
    const from = selectionKey(at);
    const to = stepRows(rows, from, e.key);
    if (!to?.select) return;
    e.preventDefault();
    if (selectionKey(to.select) === from) return;
    s.select(to.select);
    // A drone the station never heard has no position to fly to (OD28): stepping onto its row selects it alone.
    if (to.go !== null) flyTo({ kind: 'selection' });
  };
  const back = () => {
    // Back goes to the list, at the row of what the card showed (design §3.2), never to the control it was opened from,
    // where Esc and the close control go (the controller's focus ruling; review I-1).
    opener.el = null;
    closeCard();
    if (listPanel === null) setListPanel('tracks');
  };
  // The caption describes the card's heading (`aria-describedby`), so the focus handed to it says whose knowledge it is.
  const captionEl = caption ? (
    <p className="panel-lens" id={CARD_CAPTION_ID} data-testid="panel-lens">
      {caption}
    </p>
  ) : (
    <span />
  );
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
      {selection.kind === 'track' && <TrackPanel key={key} selection={selection} />}
    </aside>
  );
}
