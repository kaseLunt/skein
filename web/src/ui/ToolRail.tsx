import type { ReactNode } from 'react';
import { useGuide } from '../guide/state';
import { runEnded, useStore } from '../state/store';
import { useAlertBadge } from './AlertsPanel';
import { AlertIcon, AreasIcon, AttentionIcon, BellIcon, DrawIcon, DronesIcon, ExerciseIcon, GuideIcon, KeysIcon, LayersIcon, OrdersIcon, TracksIcon } from './icons';
import { cardInSlot, useCompact } from './layout';
import { moveFocusIn, railButtonOf } from './ListPanel';
import type { ListPanel, SlotPanel } from './lists';
import { useOrders } from './OrdersPanel';
import { RUN_ENDED_TITLE } from './refusal';

/** The list slot's lists on the rail, top down (design §3.1). */
const PANELS: ListPanel[] = ['tracks', 'drones', 'areas'];
const PANEL: Record<ListPanel, { name: string; icon: ReactNode }> = {
  tracks: { name: 'Tracks', icon: <TracksIcon size={20} /> },
  drones: { name: 'Drones', icon: <DronesIcon size={20} /> },
  areas: { name: 'Areas', icon: <AreasIcon size={20} /> },
};

/**
 * Open panel `p` in the list slot (design §3.1) and keep it open: a second call changes nothing, its search included, so the
 * bell and Task 10's jumps never collapse the slot. At the laptop's size a card in the slot hides the list, so the card
 * closes first (F3). Outside React.
 */
export function openPanel(p: SlotPanel): void {
  const s = useStore.getState();
  if (cardInSlot(s.selection)) s.select(null);
  if (s.listPanel !== p) s.setListPanel(p);
}

/**
 * A rail button's press and a panel key (`N`, `O`, `L`): open panel `p`, or collapse the slot when it
 * is open and shown. At the laptop's size a card in the slot hides the list, so the card closes and the panel opens (F3):
 * the rail's behavior as M1.5b built it. A focus in the list slot goes to the panel's rail button first.
 */
export function togglePanel(p: SlotPanel): void {
  const s = useStore.getState();
  // A key pressed with the focus in the list slot (`N` in the Alerts panel, `O` on an order's Go to): what holds the focus is
  // about to go, collapsed or replaced, so the pressed panel's rail button takes it first, never the page (design §10.1;
  // Task 9 review m-4). Pressed on the rail itself, the focus is there already.
  if (typeof document !== 'undefined' && document.activeElement?.closest('.list-slot')) document.querySelector<HTMLElement>(railButtonOf(p))?.focus();
  if (cardInSlot(s.selection)) {
    s.select(null);
    s.setListPanel(p);
  } else s.setListPanel(s.listPanel === p ? null : p);
}

/** The Keys button's press, as `?`: the list of keys opens, or closes. Outside React. */
function toggleKeys(): void {
  const s = useStore.getState();
  s.setKeysOpen(!s.keysOpen);
}

/**
 * The tool rail (design §3.1): panel and tool icons, 20 px, each button carrying its name and key. The lists stand at the
 * top, Tracks first, then a rule, Alerts with its badge (the worst unacknowledged level's mark and the count, as the strip's
 * bell reads them) and Orders with its own (the orders in progress, as the panel's head counts them, in Mono 12), another
 * rule, and the tools: Draw (`W`), then Layers (`L`), the legend; at its foot, at every width, Guide (`G`), which shows the
 * guide's card or collapses it, pressed while it shows (About is on that card: at 1366 × 630 the rail has room for one more
 * button, not two), then Keys (`?`), the rail's last, which opens the
 * list of keys, as it did from the strip (OD42 3; design §3.1's sketch): its name, title and key as they were, no pressed
 * state (the list is a modal dialog over it), and the focus back on it when the list closes (`KeysDialog`). A panel's
 * button toggles it (`togglePanel`): it opens the panel, or collapses the slot when it is open; at the laptop's size, where
 * a card takes the slot (F3), it closes the card and opens the panel. Each panel button carries `data-panel`, by which the
 * card's back control finds it (`railButtonOf`). ↑ ↓ Home End move the focus along the rail. At the run's last tick nothing drawn could be applied (`runEnded`): Draw is
 * off, and says why: `aria-disabled`, never `disabled`, so a focus on it stays as the run reaches its end and the arrows
 * still reach it (R1; Task 9 review I-1); a press, Enter or Space then goes to the store, which refuses it and says why
 * (`setDrawing`).
 */
export function ToolRail() {
  const drawing = useStore((s) => s.drawing);
  const setDrawing = useStore((s) => s.setDrawing);
  const ended = useStore(runEnded);
  const listPanel = useStore((s) => s.listPanel);
  const selected = useStore((s) => s.selection !== null);
  // At the laptop's size a card in the slot hides the list: its panel shows as not open (`cardInSlot`'s hook form).
  const cardTakesSlot = useCompact() && selected;
  const badge = useAlertBadge();
  const orders = useOrders();
  const guideOpen = useGuide((g) => g.open);
  return (
    <nav className="tool-rail" aria-label="Tools" onKeyDown={(e) => moveFocusIn(e.currentTarget, 'button:not(:disabled)', e)}>
      {PANELS.map((p) => (
        <button key={p} type="button" className="rail-button" data-panel={p} aria-label={PANEL[p].name} title={PANEL[p].name} aria-pressed={listPanel === p && !cardTakesSlot} onClick={() => togglePanel(p)}>
          {PANEL[p].icon}
        </button>
      ))}
      <hr className="rail-rule" />
      <button type="button" className="rail-button" data-panel="alerts" aria-label={`Alerts: ${badge.count} unacknowledged`} title="Alerts (N)" aria-pressed={listPanel === 'alerts' && !cardTakesSlot} onClick={() => togglePanel('alerts')}>
        <BellIcon size={20} />
        {badge.count > 0 && (
          <span className="rail-badge" data-testid="rail-alerts">
            {badge.worst === 'alert' ? <AlertIcon /> : <AttentionIcon />}
            <span className="mono">{badge.count}</span>
          </span>
        )}
      </button>
      <button type="button" className="rail-button" data-panel="orders" aria-label={`Orders: ${orders.count} in progress`} title="Orders (O)" aria-pressed={listPanel === 'orders' && !cardTakesSlot} onClick={() => togglePanel('orders')}>
        <OrdersIcon size={20} />
        {orders.count > 0 && (
          <span className="rail-badge" data-testid="rail-orders">
            <span className="mono">{orders.count}</span>
          </span>
        )}
      </button>
      <hr className="rail-rule" />
      <button
        type="button"
        className="rail-button"
        aria-label="Watch area"
        aria-pressed={drawing}
        aria-disabled={(ended && !drawing) || undefined}
        onClick={() => setDrawing(!drawing)}
        title={ended && !drawing ? RUN_ENDED_TITLE : 'Draw a priority watch area (W)'}
      >
        <DrawIcon size={20} />
      </button>
      <button type="button" className="rail-button" data-panel="layers" aria-label="Layers" title="Layers (L)" aria-pressed={listPanel === 'layers' && !cardTakesSlot} onClick={() => togglePanel('layers')}>
        <LayersIcon size={20} />
      </button>
      <button type="button" className="rail-button" data-panel="exercise" aria-label="Exercise control" title="Exercise control · white cell (X)" aria-pressed={listPanel === 'exercise' && !cardTakesSlot} onClick={() => togglePanel('exercise')}>
        <ExerciseIcon size={20} />
      </button>
      <button type="button" className="rail-button rail-guide" data-guide aria-label="Guide" title="Guide: the tour and About (G)" aria-pressed={guideOpen} onClick={() => useGuide.getState().toggle()}>
        <GuideIcon size={20} />
      </button>
      <button type="button" className="rail-button rail-foot" aria-label="Keys" title="Keyboard shortcuts (?)" onClick={toggleKeys}>
        <KeysIcon size={20} />
      </button>
    </nav>
  );
}
