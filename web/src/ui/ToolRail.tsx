import type { ReactNode } from 'react';
import { runEnded, useStore } from '../state/store';
import { toggleComms, toggleExercise, useRadio } from '../state/radio';
import { AreasIcon, DrawIcon, DronesIcon, TracksIcon } from './icons';
import { useCompact } from './layout';
import { moveFocusIn } from './ListPanel';
import type { ListPanel } from './lists';

/** The list slot's panels on the rail, top down (design §3.1). */
const PANELS: ListPanel[] = ['tracks', 'drones', 'areas'];
const PANEL: Record<ListPanel, { name: string; icon: ReactNode }> = {
  tracks: { name: 'Tracks', icon: <TracksIcon size={20} /> },
  drones: { name: 'Drones', icon: <DronesIcon size={20} /> },
  areas: { name: 'Areas', icon: <AreasIcon size={20} /> },
};

/**
 * The tool rail (design §3.1): panel and tool icons, 20 px, each button carrying its name and key. The list slot's panels
 * stand above a rule, Tracks first (M1.5b; Drones and Areas follow), and the tools below it: Draw (`W`); M1.5c adds Alerts,
 * Orders and Layers. A panel's button opens it, or collapses the slot when it is open; at the laptop's size, where a card
 * takes the slot (F3), it closes the card and opens the panel. ↑ ↓ Home End move the focus along the rail. At the run's
 * last tick nothing drawn could be applied (`runEnded`): Draw is off, and says why.
 */
export function ToolRail() {
  const comms = useRadio((s) => s.comms);
  const exercise = useRadio((s) => s.exerciseOpen);
  const drawing = useStore((s) => s.drawing);
  const setDrawing = useStore((s) => s.setDrawing);
  const ended = useStore(runEnded);
  const listPanel = useStore((s) => s.listPanel);
  const setListPanel = useStore((s) => s.setListPanel);
  const selected = useStore((s) => s.selection !== null);
  const select = useStore((s) => s.select);
  // At the laptop's size a card in the slot hides the list: its panel shows as not open.
  const cardInSlot = useCompact() && selected;
  const open = (p: ListPanel) => {
    if (cardInSlot) {
      select(null);
      setListPanel(p);
    } else setListPanel(listPanel === p ? null : p);
  };
  return (
    <nav className="tool-rail" aria-label="Tools" onKeyDown={(e) => moveFocusIn(e.currentTarget, 'button:not(:disabled)', e)}>
      {PANELS.map((p) => (
        <button key={p} type="button" className="rail-button" aria-label={PANEL[p].name} title={PANEL[p].name} aria-pressed={listPanel === p && !cardInSlot} onClick={() => open(p)}>
          {PANEL[p].icon}
        </button>
      ))}
      <hr className="rail-rule" />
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
      <button className="rail-button" aria-label="Comms layer" title="Comms layer (C)" aria-pressed={comms} onClick={toggleComms}>C</button>
      <button className="rail-button" aria-label="Exercise control" title="Exercise control · white cell (X)" aria-pressed={exercise} onClick={toggleExercise}>X</button>
    </nav>
  );
}
