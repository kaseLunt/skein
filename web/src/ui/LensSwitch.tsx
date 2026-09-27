import { type Lens, useStore } from '../state/store';
import type { QueryResults } from '../transport/types';
import { usePolledQuery } from './useSelectionQuery';

/** The drone the View-as lens shows, or none outside it. */
const viewedDrone = () => {
  const { lens, viewDrone } = useStore.getState();
  return lens === 'view' ? viewDrone : null;
};

const setViewResult: (result: QueryResults['view'] | null) => void = (result) => useStore.getState().setViewResult(result);

/**
 * The first frame after a seek (the store keeps it as both frames), else null: a seek asks for the
 * view again at once, at the tick it landed on, rather than showing the old tick's knowledge for
 * up to half a second.
 */
const seekFrame = () => {
  const { prev, curr } = useStore.getState();
  return curr !== null && curr === prev ? curr : null;
};

/** Keep `viewResult` current while the View-as lens is on: the `view` query of its drone, at 2 Hz. */
function useViewQuery(): void {
  usePolledQuery('view', viewedDrone, setViewResult, seekFrame);
}

/** The lens tag's words: the viewer always knows which lens is on. */
export function lensTag(lens: Lens, drone: number | null): string {
  if (lens === 'truth') return 'TRUTH · EVALUATOR';
  if (lens === 'view') return `VIEW AS D${drone} · LOCAL KNOWLEDGE`;
  return 'OPERATOR PICTURE';
}

/**
 * The three lenses (spec §7.3): the operator picture (what the ground station has), truth (the
 * evaluator's view added) and View as Dnn (one drone's own knowledge alone). Keys 1, 2 and 3; View
 * as takes the selected drone and is disabled without one.
 */
export function LensSwitch() {
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const selected = useStore((s) => (s.selection?.kind === 'drone' ? s.selection.id : null));
  const setLens = useStore((s) => s.setLens);
  useViewQuery();
  const drone = lens === 'view' ? viewDrone : selected;
  return (
    <div className="segmented lens-switch" role="group" aria-label="Lens" data-chrome>
      <button type="button" aria-pressed={lens === 'picture'} onClick={() => setLens('picture')} title="Operator picture (1)">
        Picture
      </button>
      <button type="button" aria-pressed={lens === 'truth'} onClick={() => setLens('truth')} title="Truth (2)">
        Truth
      </button>
      <button type="button" aria-pressed={lens === 'view'} disabled={drone === null} onClick={() => setLens('view')} title="View as the selected drone (3)">
        View as {drone === null ? '—' : `D${drone}`}
      </button>
    </div>
  );
}
