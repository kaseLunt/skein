import { type Lens, type Selection, useStore } from '../state/store';
import { DronePanel } from './DronePanel';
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
 * The right panel (spec §7.4): the selected drone's decision record and "Why?", or the selected
 * track's custodians, covariance, age, custodian's NIS and custody history. The stage shrinks
 * beside it. `data-selected` names what it shows: `none`, `drone:12` or `track:12.3`. Outside the
 * operator picture a caption says whose knowledge it shows (`panelCaption`).
 */
export function Panel() {
  const selection = useStore((s) => s.selection);
  const lens = useStore((s) => s.lens);
  useSelectionQuery();
  const key = !selection ? 'none' : selection.kind === 'drone' ? `drone:${selection.id}` : `track:${selection.origin}.${selection.seq}`;
  const caption = panelCaption(selection, lens);
  return (
    <aside className="panel" data-testid="panel" data-selected={key}>
      {!selection && (
        <div className="empty">
          <p>Select a drone or track</p>
          <p className="muted small">Esc clears · M map · P 3D</p>
        </div>
      )}
      {caption && (
        <p className="panel-lens" data-testid="panel-lens">
          {caption}
        </p>
      )}
      {/* Keyed by what is shown, so a new selection starts from its own figures. */}
      {selection?.kind === 'drone' && <DronePanel key={key} id={selection.id} />}
      {selection?.kind === 'track' && <TrackPanel key={key} origin={selection.origin} seq={selection.seq} />}
    </aside>
  );
}
