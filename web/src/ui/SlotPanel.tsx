import { AlertsPanel } from './AlertsPanel';
import { ListSlot } from './ListPanel';
import { type SlotPanel as Panel, isListPanel } from './lists';

/** The list slot's panel (design §3.1): a list (Tracks, Drones, Areas), or Alerts; Orders and Layers join it (Tasks 9, 13). */
export function SlotPanel({ panel }: { panel: Panel }) {
  if (isListPanel(panel)) return <ListSlot panel={panel} />;
  return <AlertsPanel />;
}
