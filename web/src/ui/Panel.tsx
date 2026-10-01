import { type Lens, type Selection, useStore } from '../state/store';
import { DronePanel } from './DronePanel';
import { CloseIcon } from './icons';
import { TrackPanel } from './TrackPanel';
import { useSelectionQuery } from './useSelectionQuery';

/**
 * Whose knowledge the card shows, by lens (Task 6 review m-4): a drone's card under View as is the drone's own record
 * (`D12's own record`: its own identities, its own copy of the intent, no report age). Every other card is the ground
 * station's (`Operator picture`): in Picture and Truth a drone's card gives the station's report age, task and track
 * numbers beside the record the drone reports, and Truth's evaluator adds to the stage, not to the card.
 */
export function panelCaption(selection: Selection | null, lens: Lens): string | null {
  if (!selection) return null;
  return selection.kind === 'drone' && lens === 'view' ? `D${selection.id}'s own record` : 'Operator picture';
}

/**
 * The inspector (design §3.1; main §7.4): the selection's card, docked over the canvas at the right, or in the list slot
 * below 1500 px (F3), with a close control (M1.5b makes it the back control to the list). Hidden with no selection.
 * `data-selected` names what it shows: `none`, `drone:12` or `track:12.3`; a caption says whose knowledge it shows
 * (`panelCaption`). The card's own design (design §4.7) is M1.5b's.
 */
export function Panel({ slot }: { slot: 'right' | 'slot' | null }) {
  const selection = useStore((s) => s.selection);
  const lens = useStore((s) => s.lens);
  const select = useStore((s) => s.select);
  useSelectionQuery();
  if (!selection) return <aside className="panel inspector" data-testid="panel" data-selected="none" hidden />;
  const key = selection.kind === 'drone' ? `drone:${selection.id}` : `track:${selection.origin}.${selection.seq}`;
  const caption = panelCaption(selection, lens);
  return (
    <aside className="panel inspector" data-testid="panel" data-selected={key} data-slot={slot ?? 'right'}>
      <div className="inspector-head">
        {caption ? <p className="panel-lens" data-testid="panel-lens">{caption}</p> : <span />}
        <button type="button" className="icon-button" aria-label="Close" title="Close (Esc)" onClick={() => select(null)}>
          <CloseIcon />
        </button>
      </div>
      {/* Keyed by what is shown, so a new selection starts from its own figures. */}
      {selection.kind === 'drone' && <DronePanel key={key} id={selection.id} />}
      {selection.kind === 'track' && <TrackPanel key={key} origin={selection.origin} seq={selection.seq} />}
    </aside>
  );
}
