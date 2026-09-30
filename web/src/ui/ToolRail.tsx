import { runEnded, useStore } from '../state/store';
import { DrawIcon } from './icons';

/**
 * The tool rail (design §3.1): panel and tool icons, 20 px, each button carrying its name and key. M1.5a holds the one tool
 * that exists, Draw (`W`); M1.5b adds Tracks, Drones and Areas above it, M1.5c Alerts, Orders and Layers. At the run's
 * last tick nothing drawn could be applied (`runEnded`): Draw is off, and says why.
 */
export function ToolRail() {
  const drawing = useStore((s) => s.drawing);
  const setDrawing = useStore((s) => s.setDrawing);
  const ended = useStore(runEnded);
  return (
    <nav className="tool-rail" aria-label="Tools">
      <button
        type="button"
        className="rail-button"
        aria-label="Watch area"
        aria-pressed={drawing}
        disabled={ended && !drawing}
        onClick={() => setDrawing(!drawing)}
        title={ended && !drawing ? 'The run has ended: nothing more can be applied' : 'Draw a priority watch area (W)'}
      >
        <DrawIcon size={20} />
      </button>
    </nav>
  );
}
