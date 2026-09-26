import { useStore } from '../state/store';
import { DronePanel } from './DronePanel';
import { TrackPanel } from './TrackPanel';
import { useSelectionQuery } from './useSelectionQuery';

/**
 * The right panel (spec §7.4): the selected drone's decision record and "Why?", or the selected
 * track's custodians, covariance, age, custodian's NIS and custody history. The stage shrinks
 * beside it. `data-selected` names what it shows: `none`, `drone:12` or `track:12.3`.
 */
export function Panel() {
  const selection = useStore((s) => s.selection);
  useSelectionQuery();
  const key = !selection ? 'none' : selection.kind === 'drone' ? `drone:${selection.id}` : `track:${selection.origin}.${selection.seq}`;
  return (
    <aside className="panel" data-testid="panel" data-selected={key}>
      {!selection && (
        <div className="empty">
          <p>Select a drone or track</p>
          <p className="muted small">Esc clears · M map · P 3D</p>
        </div>
      )}
      {/* Keyed by what is shown, so a new selection starts from its own figures. */}
      {selection?.kind === 'drone' && <DronePanel key={key} id={selection.id} />}
      {selection?.kind === 'track' && <TrackPanel key={key} origin={selection.origin} seq={selection.seq} />}
    </aside>
  );
}
