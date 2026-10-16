import { cutCount, weakUndrawnCount } from '../scene/radioLinks';
import { COVERAGE_FADE_S, COVERAGE_FRESH_S } from '../scene/terrainMaterial';
import { type Lens, useStore } from '../state/store';
import type { QueryResults } from '../transport/types';
import { seekWatch, usePolledQuery } from './useSelectionQuery';

/** The drone the View-as lens shows, or none outside it. */
const viewedDrone = () => {
  const { lens, viewDrone } = useStore.getState();
  return lens === 'view' ? viewDrone : null;
};

const setViewResult: (result: QueryResults['view'] | null) => void = (result) => useStore.getState().setViewResult(result);

/**
 * Keep `viewResult` current while the View-as lens is on: the `view` query of its drone, at 2 Hz, and
 * at once after a seek (`seekWatch`), at the tick it landed on, rather than showing nothing for up to
 * half a second.
 */
function useViewQuery(): void {
  usePolledQuery('view', viewedDrone, setViewResult, seekWatch);
}

/**
 * The View-as legend (cold visitor #5): what the lighter ground under View as means, in the wash's
 * own terms (`coverageFreshness`): each search cell is lightened by how recently the viewed drone
 * knows it was observed, by itself or by a teammate that told it, in full under `COVERAGE_FRESH_S` and
 * fading to nothing at `COVERAGE_FADE_S`; a cell it has no fresher news of is left as it is.
 */
export function coverageLegend(drone: number | null): string {
  const fade = COVERAGE_FADE_S % 60 === 0 ? `${COVERAGE_FADE_S / 60} min` : `${COVERAGE_FADE_S} s`;
  return `Lighter ground: cells D${drone} knows were observed, lightest within ${COVERAGE_FRESH_S} s, fading out by ${fade}`;
}

/** The lens tag's words: the viewer always knows which lens is on. */
export function lensTag(lens: Lens, drone: number | null): string {
  if (lens === 'truth') return 'TRUTH · EVALUATOR';
  if (lens === 'view') return `VIEW AS D${drone} · LOCAL KNOWLEDGE`;
  return 'OPERATOR PICTURE';
}

/**
 * What the lens bar says of the Comms layer (U7), after the lens tag: in Truth, `COMMS` and how many links it does not draw
 * unselected (design batch Q12's grammar, `COMMS · 316 weak · 533 cut by script`): the `weak` ones drawn only at the
 * selection (`weakUndrawnCount`) and the ones a script `cut` (an exercise script, not physics), a zero term left out; in
 * Picture, that links come from station reports; under View as, that the layer is not drawn. Neither reads true-link counts.
 * Empty while the layer is off. Map-amplifier case, as the tag's.
 */
export function commsTag(lens: Lens, comms: boolean, cut: number, weak: number): string {
  if (!comms) return '';
  if (lens === 'picture') return 'COMMS · station-known links';
  if (lens === 'view') return 'COMMS · not drawn under View as';
  return `COMMS${weak > 0 ? ` · ${weak} weak` : ''}${cut > 0 ? ` · ${cut} cut by script` : ''}`;
}

/**
 * The lens bar's Comms words in `lens` while the layer is on, read from a frame's RADIO_LINK `rows` (`commsTag`): the links a
 * script cut (`cutCount`) and the weak links drawn only at the selection (`weakUndrawnCount`, over the scratch `healthy`),
 * each counted into its own term (Task 12b review m-1). Pure but for the scratch; allocates nothing but its words.
 */
export function commsWordsOf(lens: Lens, rows: Float32Array, healthy: Uint8Array): string {
  return lens === 'truth' ? commsTag(lens, true, cutCount(rows), weakUndrawnCount(rows, healthy)) : commsTag(lens, true, 0, 0);
}

/**
 * Whether the lens bar shows the Comms layer's words (`commsTag`) in `_lens`: whenever the layer is on, whatever the lens.
 * Picture identifies the station's reports; under View as the words explain why the enabled layer draws nothing.
 */
export function commsWordsShown(_lens: Lens, comms: boolean): boolean {
  return comms;
}

/**
 * The three lenses (spec §7.3): the operator picture (what the ground station has), truth (the
 * evaluator's view added) and View as Dnn (one drone's own knowledge alone). Keys 1, 2 and 3; View
 * as takes the selected drone, and is unavailable without one or while a watch area is drawn: `aria-disabled`, never
 * `disabled`, so a focus on it stays when it becomes unavailable (R1; Task 9 review I-1), and a press, Enter or Space then
 * goes to the store, which refuses it and says why (`setLens`).
 */
export function LensSwitch() {
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const selected = useStore((s) => (s.selection?.kind === 'drone' ? s.selection.id : null));
  const setLens = useStore((s) => s.setLens);
  // View as is off while a watch area is drawn: the outline would vanish from its stage (M12).
  const drawing = useStore((s) => s.drawing);
  useViewQuery();
  const drone = lens === 'view' ? viewDrone : selected;
  return (
    <div className="segmented lens-switch" role="group" aria-label="Lens">
      <button type="button" aria-pressed={lens === 'picture'} onClick={() => setLens('picture')} title="Operator picture (1)">
        Picture
      </button>
      <button type="button" aria-pressed={lens === 'truth'} onClick={() => setLens('truth')} title="Truth (2)">
        Truth
      </button>
      <button
        type="button"
        data-testid="lens-view-as"
        aria-pressed={lens === 'view'}
        aria-disabled={drone === null || drawing || undefined}
        onClick={() => setLens('view')}
        title={drawing ? 'View as is off while drawing a watch area (Esc cancels it)' : 'View as the selected drone (3)'}
      >
        {/* Its words fade while it is unavailable, never the button, whose focus ring stays whole (the zoom pair's look). */}
        <span>View as {drone === null ? '—' : `D${drone}`}</span>
      </button>
    </div>
  );
}
