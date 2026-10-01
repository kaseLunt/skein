import { type Lens, type Selection, useStore } from '../state/store';
import { DronePanel } from './DronePanel';
import { CloseIcon } from './icons';
import { TrackPanel } from './TrackPanel';
import { useSelectionQuery } from './useSelectionQuery';

/**
 * Whose knowledge the panel shows, captioned outside the operator picture, where the stage beside it
 * shows another view: a track panel is the ground station's (`Operator picture`); a drone panel is
 * the drone's own decision record from the drone query (`D12's own record`), in every lens.
 */
export function panelCaption(selection: Selection | null, lens: Lens): string | null {
  if (!selection || lens === 'picture') return null;
  return selection.kind === 'drone' ? `D${selection.id}'s own record` : 'Operator picture';
}

/**
 * The inspector (design §3.1; main §7.4): the selection's card, docked over the canvas at the right, or in the list slot
 * below 1500 px (F3), with a close control (M1.5b makes it the back control to the list). Hidden with no selection.
 * `data-selected` names what it shows: `none`, `drone:12` or `track:12.3`; outside the operator picture a caption says
 * whose knowledge it shows (`panelCaption`). The card's own design (design §4.7) is M1.5b's.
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
    // Focusable from code alone (`tabIndex` −1): the off-screen chevron hands it the keyboard's focus as it hides (review m-1).
    <aside className="panel inspector" data-testid="panel" data-selected={key} data-slot={slot ?? 'right'} tabIndex={-1}>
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
