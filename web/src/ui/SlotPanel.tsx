import { AlertsPanel } from './AlertsPanel';
import { LayersPanel } from './LayersPanel';
import { ListSlot } from './ListPanel';
import { type SlotPanel as Panel, isListPanel } from './lists';
import { OrdersPanel } from './OrdersPanel';

/** The list slot's panel (design §3.1): a list (Tracks, Drones, Areas), Alerts, Orders or Layers, the legend (§4.11). */
export function SlotPanel({ panel }: { panel: Panel }) {
  if (isListPanel(panel)) return <ListSlot panel={panel} />;
  if (panel === 'layers') return <LayersPanel />;
  return panel === 'orders' ? <OrdersPanel /> : <AlertsPanel />;
}
