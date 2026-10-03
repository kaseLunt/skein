import { AlertsPanel } from './AlertsPanel';
import { ListSlot } from './ListPanel';
import { type SlotPanel as Panel, isListPanel } from './lists';
import { OrdersPanel } from './OrdersPanel';

/** The list slot's panel (design §3.1): a list (Tracks, Drones, Areas), Alerts or Orders; Layers joins it (Task 13). */
export function SlotPanel({ panel }: { panel: Panel }) {
  if (isListPanel(panel)) return <ListSlot panel={panel} />;
  return panel === 'orders' ? <OrdersPanel /> : <AlertsPanel />;
}
