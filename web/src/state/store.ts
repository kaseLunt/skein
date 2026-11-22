import { create } from 'zustand';
import type { ContextTerrain } from '../scene/contextRing';
import { type Imagery, closeImages, imageryLoader } from '../scene/imagery';
import { type Frame, TRACK, TRACK_STRIDE, type TrailLayer, carryRadio } from '../transport/frame';
import { clampTick } from '../transport/ticks';
import type { DroneInfo, DroneViewResult, OperatorInput, RecordedInput, SessionInfo, SimEvent, SimTransport, StationDroneInfo, TrackId } from '../transport/types';
import { formatClock } from '../ui/format';
import { ackTick } from '../ui/alerts';
import { type Pending, inputName, stillPending } from '../ui/intent';
import { LAYER_DEFAULTS, type LayerToggle } from '../ui/layerToggles';
import { cardInSlot } from '../ui/layout';
import type { SlotPanel } from '../ui/lists';
import type { CoordFormat } from '../ui/mgrs';
import { type OrderRecord, replayedOrders } from '../ui/orders';
import { RUN_ENDED, refusalText } from '../ui/refusal';
import { MAX_NAMED } from '../ui/timelineMath';
import { lensName, numberIndex } from '../ui/trackNames';
import { usableInfo } from './queryRule';
import { followSelection } from './renames';
import { sameHover, selectionKey, shownSelection } from './selection';

/** Ticks per second for 1×, 2×, 4×, 8× and 16× playback (spec §7.5: rates 1×–16×). */
export const RATES = [10, 20, 40, 80, 160] as const;

/** The tactical map (default) or 3D perspective (spec §7.2). */
export type ViewMode = 'map' | '3d';

/** The ground the terrain draws (design §4.4, §4.11): Relief's hillshade, or the Imagery drape. */
export type Basemap = 'relief' | 'imagery';

/**
 * What the operator selected: a drone by id, or an operator track (F38): the station number it was made on (`number`, which
 * `select` pins; absent for a numberless track, a drone's own or one selected under View as) and the identity it holds,
 * followed forward. Every reader shows the track holding that number at the time shown (`showsTrack`).
 */
export type Selection = { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number; number?: number };

/**
 * What a list row's hover or focus rings (E9): an entity it would select, a vehicle not in the picture by its index in the
 * display frame (Truth's ghost; no selection, so the selection stays two-kind), or an area by its place among the areas the
 * map draws (`stageAreas`), whose outline brightens.
 */
export type Hover = Selection | { kind: 'vehicle'; v: number } | { kind: 'area'; i: number };

/**
 * The lens (spec §7.3), an information boundary: the operator picture (what the ground station
 * has), truth (the evaluator's view added) or View as Dnn (one drone's own knowledge alone).
 */
export type Lens = 'picture' | 'truth' | 'view';

/** The NIS trace keeps this many samples (at most two a second: the queries' rate, `QUERY_HZ`). */
export const MAX_NIS_SAMPLES = 60;

/**
 * `selection` in the frame at `to`: a selected track follows the operator picture's renames logged after `from` (the tick
 * of the latest frame that was not a preview, `landed`) by its station number (`followSelection`), so a merge keeps it
 * selected, on the survivor, and no other track's rename moves it. Only forward: after a seek back the selection keeps the
 * number it has, which its readers find in the frame at the tick shown (`showsTrack`).
 */
function follow(selection: Selection | null, events: SimEvent[], from: number | undefined, to: number): Selection | null {
  if (selection?.kind !== 'track' || from === undefined || to <= from) return selection;
  return followSelection(events, selection, from, to);
}

/**
 * A selection as `select` keeps it: a track's station number pinned (F38), the one its identity holds at the tick shown, in
 * the frame, else by the log (a track the picture no longer holds keeps the number it last held), unless the caller gave
 * one. None under View as, whose tracks are the drone's own and name no station number (design §5), nor for an identity
 * that never held one: those go by their identity (`showsTrack`).
 */
function pinned(s: Pick<SkeinState, 'lens' | 'curr' | 'events'>, selection: Selection | null): Selection | null {
  if (selection?.kind !== 'track' || selection.number !== undefined || s.lens === 'view') return selection;
  const t = s.curr?.tracks;
  let number: number | null = null;
  for (let o = 0; t && o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] === selection.origin && t[o + TRACK.seq] === selection.seq) number = t[o + TRACK.number];
  }
  number ||= numberIndex(s.events).at(selection, s.curr?.tick ?? 0);
  return number ? { ...selection, number } : selection;
}

/**
 * A loss on the red toast (design §4.9): its entry's keys (the panel's row, `focusAlert`, and its acknowledgment), its
 * station number and the identity the drop named (its name in each lens, `lensName`), and where it was last measured (Go to).
 */
export interface AlertToastEntry {
  ackKey: string;
  key: string;
  number: number;
  track: TrackId;
  e: number;
  n: number;
}

/**
 * The red toast shown: its losses, the first one's onset (the grouping rule's, `TOAST_GROUP_S`), and its raise's count
 * (`seq`), counted on across closes: a grown toast is a new raise, an acknowledgment that leaves entries is not.
 */
export interface AlertToastState {
  entries: AlertToastEntry[];
  onset: number;
  seq: number;
}

export interface SkeinState {
  transport: SimTransport | null;
  session: SessionInfo | null;
  error: string | null;
  prev: Frame | null;
  curr: Frame | null;
  /** The latest trail layer a frame brought (build notes §2.3), kept until another arrives; null until the first. */
  trails: TrailLayer | null;
  prevAt: number;
  currAt: number;
  rate: number;
  playing: boolean;
  selection: Selection | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
  /** The latest tick simulated on the timeline, the worker's (`FrameStats.horizon`): beyond it nothing is known yet. */
  horizon: number;
  /** A one-line notice over the stage, shown for `NOTICE_MS`. */
  toast: string | null;
  showToast(message: string | null): void;
  /** Counts the notices shown, so the same words shown again restart their time. */
  toastSeq: number;
  /**
   * The notice line's words (design §4.3): what the last jump to an event said (`stepEvent`, C6),
   * where it landed or why there was none, or that the timeline branched (`applyBranch`). Shown for
   * `NOTICE_MS` in the timeline's own line, where no label goes, not over the stage.
   */
  jumpNote: string | null;
  /**
   * Show words in the notice line, or clear it (null). Either way the drones a jump named (`named`) go: their labels
   * explain the words they came with, so `JumpNote`'s timeout clears both, any other notice replaces both, and a test that
   * holds the notices (`holdNotices`, which swallows the clear) holds both (H7).
   */
  showJump(note: string | null): void;
  /** Counts the jump notices shown, so the same words shown again restart their time. */
  jumpSeq: number;
  /**
   * Operator inputs sent and not yet applied by the ground station (spec §2: commands show as
   * pending), oldest first. One is added when sent, takes its tick when the worker schedules it,
   * and leaves when the event log shows the station applied it, a branch discards it, or the engine
   * refuses it.
   */
  pending: Pending[];
  /** Counts the inputs sent, naming each pending one and its order. Never reset, so an old session's late answer finds nothing. */
  pendingSeq: number;
  /**
   * Every input sent this session, oldest first, with what became of it: the Orders panel's record (C12). Each takes its
   * pending entry's id, its tick when the worker schedules it, or the engine's reason as the engine gave it when refused
   * (worded when read, in the lens it is read in); a branch discards those scheduled after it. The map draws pending geometry
   * from `pending`, so the canvas never reads this.
   */
  orders: OrderRecord[];
  /**
   * Send an operator input through the transport (spec §7.5), pending until the ground station
   * applies it, and kept as an order (`orders`). A refusal shows the engine's reason as a notice (`Watch area refused: …`).
   */
  sendInput(input: OperatorInput): Promise<void>;
  /** Drawing a priority watch area on the map (`DrawTool`). */
  drawing: boolean;
  /** The map has exactly one owner: selection, watch-area drawing, or exercise placement. */
  tool: 'select' | 'draw' | 'place';
  setTool(tool: 'select' | 'draw' | 'place'): void;
  /**
   * Start drawing, or stop. Drawing takes the map, and from View as the operator picture, where the
   * area drawn shows pending (Truth draws the operator's areas too, and stays). Refused with a
   * notice at the run's last tick (`runEnded`); a drawing under way when a frame reaches it stops,
   * with the same notice (`receiveFrame`).
   */
  setDrawing(on: boolean): void;
  /** Whether the keyboard shortcuts are listed (`?`). */
  keysOpen: boolean;
  setKeysOpen(open: boolean): void;
  viewMode: ViewMode;
  setViewMode(mode: ViewMode): void;
  /**
   * The selected drone's query, or a selected track's custodian's (2 Hz, `useSelectionQuery`). Drawn
   * only by the rule every drone query follows (`usableInfo`); a seek drops it.
   */
  droneInfo: DroneInfo | null;
  /** The queried drone's NIS since the selection (or the last seek), oldest first: one sample per new tick. */
  nisSamples: number[];
  /** The tick of the newest NIS sample (−1 for none). */
  nisTick: number;
  /** Whether the selected drone's sensor footprint is drawn (spec §7.2). */
  showFootprint: boolean;
  setDroneInfo(info: DroneInfo | null): void;
  /**
   * The station's card for the selected drone (the `station` query, 2 Hz, Picture and Truth): what it last heard from it
   * (M2 §9, D12). Drawn only by `answersFor`; a seek frame and a new selection drop it.
   */
  stationInfo: StationDroneInfo | null;
  setStationInfo(info: StationDroneInfo | null): void;
  toggleFootprint(): void;
  /**
   * The Layers panel's toggles (design §4.11; C13): what each layer that may hide shows, all on at the start and in a new
   * session (`LAYER_DEFAULTS`). Drawn, so a toggle draws one frame: each layer reads its own in its frame loop.
   */
  layers: Readonly<Record<LayerToggle, boolean>>;
  /** Show layer `id` or hide it (the Layers panel's checkbox): a new record, the rest as they were. */
  toggleLayer(id: LayerToggle): void;
  /** The basemap (design §4.4, §4.11): Relief, or the Imagery drape (`B`). Drawn: the terrain draws a frame on a switch. */
  basemap: Basemap;
  /** The loaded drape, once the first switch fetched it (E5); kept for the session's tile. Drawn: its arrival draws. */
  imagery: Imagery | null;
  /** The drape's load (quiet): the Layers row's words. `failed` lets the next switch try again. */
  imageryState: 'idle' | 'loading' | 'failed';
  /** Each basemap's last contours choice (quiet): on in Relief, off in Imagery by default (E6). */
  contourMemory: Readonly<Record<Basemap, boolean>>;
  /**
   * Switch the basemap (`B`, the Layers panel's Basemap control). The first switch to Imagery fetches the drape (E5); the map
   * shows Relief, with Relief's contours, until it lands, and a failure returns to Relief with a toast that says why. Nothing
   * without a session.
   */
  setBasemap(b: Basemap): void;
  /** How every coordinate the view shows reads: MGRS by default, latitude and longitude on a click of the readout (TR2). */
  coordFormat: CoordFormat;
  toggleCoordFormat(): void;
  /** The display-only context ring, loaded after the first frame (design §4.4 TR6); null for a tile with none. */
  context: ContextTerrain | null;
  setContext(context: ContextTerrain | null): void;
  lens: Lens;
  /** The drone the View-as lens shows, and its latest knowledge (the `view` query, 2 Hz). */
  viewDrone: number | null;
  viewResult: DroneViewResult | null;
  /**
   * Switch lens; View as takes the selected drone (or keeps the one it shows), and is refused with a
   * notice without one or while drawing. A switch of lens, or of the drone viewed, clears the notice line, the drones
   * a jump named and the toast (`leftLens`).
   */
  setLens(lens: Lens): void;
  setViewResult(result: DroneViewResult | null): void;
  /** Take a frame the worker sent at `now`; one sent without a radio picture keeps the last one sent (`carryRadio`). */
  receiveFrame(frame: Frame, now: number): void;
  /**
   * Counts start and seek frames (no ticks stepped) that are not a seek's preview: the query pollers
   * ask again at once when it changes. Asked at a preview, a query would answer for a tick the
   * settling engine has passed, never drawn.
   */
  seeks: number;
  /**
   * The tick of the latest frame that was not a seek's preview: a selected track follows renames
   * from there, so a seek back that shows an earlier snapshot first still keeps its station number.
   */
  landed: number | null;
  /**
   * The latest frame that was not a seek's preview, the frame at `landed`: the alert queue's frame (notes §3.2); M2a's comms
   * rows read it (S7). Null at the start and in a new session.
   */
  landedFrame: Frame | null;
  /**
   * The acknowledged annunciations, each `ackKey` (`stale:13:4463@4563`) with the tick it names: they survive seeks; a branch
   * clears those annunciated after it, since a new future can make the same key mean another event (notes §3.2).
   */
  acks: ReadonlyMap<string, number>;
  /**
   * Acknowledge an alert entry's annunciation by its `ackKey`, which names its tick (`ackTick`), so no caller can keep it
   * past a branch made before it; one acknowledged already changes nothing. An entry on the red toast leaves it, and the
   * toast closes when none is left (notes §3.2; D7).
   */
  ackAlert(ackKey: string): void;
  /**
   * The red toast (design §4.9): the losses playback crossed (`watchAlertToasts`), each entry's identity naming it under View
   * as, and the first one's onset; `seq` counts the toasts raised, across closes, so the live region announces each raise
   * and nothing else. Null at the start and in a new session. A lens switch leaves it up: an alarm is annunciated in every view (the Lenses constraint), and its
   * words follow the lens. The canvas draws it, as the neutral toast: stage furniture the labels keep clear of.
   */
  alertToast: AlertToastState | null;
  /** Raise the red toast, counted on from the one showing (`seq`), or close it (null). */
  showAlertToast(t: { entries: AlertToastEntry[]; onset: number } | null): void;
  /**
   * The target of the seek on its way, until it lands: where the timeline shows the playhead. Past
   * the run's end it is the last tick, where the worker lands.
   */
  seekTo: number | null;
  /**
   * When the seek on its way was sent (`performance.now()`), for its status (`settleStatus`): a
   * later seek that takes it over keeps the time. Null with `seekTo`.
   */
  seekSince: number | null;
  /**
   * A branch at `tick` discarded the events after it (and the horizon), the inputs scheduled after it, pending and as orders,
   * the orders refused after it (`branchDiscards`), and the alert acknowledgments of annunciations after it (`acks`), with the
   * red toast's losses after it (`alertToast`): one at or before it is the same event in every future, and stays.
   */
  resetEvents(events: SimEvent[], tick: number): void;
  /**
   * The session's start, ms since the Unix epoch, UTC: the strip's DTG counts from it (C11). Set by `setSession` alone, so
   * a seek, a branch or a replay never moves it.
   */
  epochMs: number;
  /**
   * Whether the URL gave an `?epoch=` that was refused, so the session's start is its own (`sessionEpoch`): the DTG's
   * tooltip says so (Task 5 review m-1). Set by `setSession` alone, with `epochMs`.
   */
  epochIgnored: boolean;
  /**
   * A new session, started at `epochMs` (UTC, ms): by default the moment it starts, or the URL's `?epoch=` (`sessionEpoch`);
   * `epochIgnored` when the URL's was refused.
   */
  /** `replay` is the session's replayed input log (`?inputs=`): its operator inputs are the orders it starts with (`replayedOrders`). */
  setSession(transport: SimTransport, session: SessionInfo, epochMs?: number, epochIgnored?: boolean, replay?: readonly RecordedInput[]): void;
  setError(message: string): void;
  play(): void;
  pause(): void;
  setRate(rate: number): void;
  seek(tick: number): Promise<void>;
  /**
   * Counts the operator's selections (`select`), so a selection made off the visible stage is flown into sight once (R10),
   * and never a rename, which moves the selection without `select` (`follow`; M10).
   */
  selectSeq: number;
  /** Select an entity, or nothing; a plain deselect (open ground, a branch, `/`) hands no focus back (M11). */
  select(selection: Selection | null): void;
  /**
   * The selection key (`selectionKey`, `track:12.3`) a card just closed hands the keyboard's focus back to: its list row, or
   * where the card was opened from (design §3.2 F3; R10); `none` for a track selection whose station number the picture
   * does not hold at the tick shown, so no row takes it. Set by `closeCard` alone and null after any `select`; the panel
   * clears it once the focus is handed back (`focusReturned`). The panel alone reads it; the canvas draws none of it.
   */
  returnTo: string | null;
  /** Close the card: the close and back controls and Esc (M11). Deselects, and hands the focus back (`returnTo`). */
  closeCard(): void;
  /** The focus is handed back: nothing more to return. */
  focusReturned(): void;
  /**
   * The list slot's panel (design §3.1, §4.8): `'tracks'` at the start, null collapsed. Below 1500 px a card takes the slot
   * while it shows (F3), and the panel comes back when it closes.
   */
  listPanel: SlotPanel | null;
  /**
   * Open a panel in the list slot, or collapse it (null); a new panel starts with no search, and any panel but Alerts drops
   * an entry's focus request (`alertFocus`), so a request whose row never came is never answered on a later open.
   */
  setListPanel(listPanel: SlotPanel | null): void;
  /**
   * The entry the Alerts panel brings into view, by its key (`lost:41:400`): a click on a lost mark, the red toast's Go to, a
   * jump to a drop (C7, C16); the panel clears it once it has. Null for none. The panel alone reads it; the canvas draws none
   * of it.
   */
  alertFocus: string | null;
  /**
   * Whether the panel moves the keyboard's focus to that entry: true for a deliberate move into the panel (a lost square
   * clicked, the toast's Go to), false for a jump, which shows the entry, marked, and leaves the focus on the mark or button
   * pressed (F34; the controller's ruling on Task 10 review I-2). True again once the request is answered or dropped.
   */
  alertFocusTakes: boolean;
  /**
   * Ask the Alerts panel to bring entry `key` into view and focus it, opening the panel (a new panel starts with no search);
   * below 1500 px a card in the list slot gives way first (the one rule, `cardInSlot`), a plain deselect. `take: false` (a
   * jump) brings it into view and marks it, the focus left where it was. Null clears the request and leaves the panel and the
   * selection as they are.
   */
  focusAlert(key: string | null, opts?: { take?: boolean }): void;
  /**
   * The order card the Orders panel brings into view and marks, by its order's id: a jump to an area input (C16; Task 10
   * review m-4), which never takes the focus (F34). The panel clears it once it has; any other panel and a new session drop
   * it. Null for none. The panel alone reads it.
   */
  orderReveal: number | null;
  /** Ask the Orders panel to bring order `id`'s card into view and mark it (it does not open the panel: `openPanel` does). */
  revealOrder(id: number | null): void;
  /**
   * A new Attention entry said politely to assistive technology (Task 7 review m-9; WCAG 4.1.3), by its name and message
   * (`attentionNote` in `AlertsPanel.tsx`): the toast's live region speaks it, and nothing on screen shows it. Null for none.
   * It clears after `NOTICE_MS`, and a switch of lens or a new session drops it, since its words name tracks as the lens it
   * was made in does. Read by the live region alone; the canvas draws none of it.
   */
  attentionNote: string | null;
  /** Counts the notes said, so the same words said again are read again. */
  attentionNoteSeq: number;
  showAttentionNote(text: string | null): void;
  /** The open list's search (design §4.8), `''` for none: Esc clears it before the selection (design §5). */
  listQuery: string;
  setListQuery(query: string): void;
  /**
   * What a list row's hover or focus rings on the map (R8, E9), never selected: the entity the operator is looking at, a
   * ghost in Truth, or an area's outline.
   */
  hover: Hover | null;
  /** Ring another, or none; the same again (`sameHover`) changes nothing, so the canvas draws only for a new one. */
  setHover(hover: Hover | null): void;
  /**
   * Whether a card's WHY shows its math (design §4.7, F21; R14): "Show factors" stays open per entity type for the session
   * (design §5), so the next drone's card opens as the last one was left. Read by the card alone; the canvas draws none of it.
   */
  factorsOpen: { drone: boolean };
  toggleFactors(kind: 'drone'): void;
  /**
   * The drones the last jump named (F34, R13; `jumpTo`), and when (`performance.now()`, the display frames' clock): each is
   * labeled at every tier, at `PRIORITY.high`, until the notice line clears (`showJump`), and pulses once, for `PULSE_MS`
   * from `at` (`pulsing`). Null with none. The canvas draws it: the labels and the pulse.
   */
  named: { drones: number[]; at: number } | null;
  /** Name the drones a jump landed on, at most `MAX_NAMED`; none clears the names. */
  nameDrones(ids: number[]): void;
}

/**
 * The red toasts raised since the app loaded (`AlertToastState.seq`): never reset, by a close or a session, so each raise is
 * new to the live region, and a toast raised after one closed is never taken for it (Task 8 review m-2).
 */
let toastsRaised = 0;

/** Each basemap's contours at the start and in a new session (design §4.11; E6): on in Relief, off in Imagery. */
const CONTOUR_MEMORY: Readonly<Record<Basemap, boolean>> = { relief: true, imagery: false };

export const useStore = create<SkeinState>()((set, get) => ({
  transport: null,
  session: null,
  error: null,
  prev: null,
  curr: null,
  trails: null,
  prevAt: 0,
  currAt: 0,
  rate: RATES[2],
  playing: false,
  selection: null,
  events: [],
  horizon: 0,
  toast: null,
  showToast: (toast) => set({ toast, toastSeq: get().toastSeq + 1 }),
  toastSeq: 0,
  jumpNote: null,
  showJump: (jumpNote) => set({ jumpNote, jumpSeq: get().jumpSeq + 1, named: null }),
  jumpSeq: 0,
  pending: [],
  pendingSeq: 0,
  orders: [],
  sendInput: async (input) => {
    const { transport, pending, pendingSeq, curr, orders } = get();
    if (!transport) return;
    const id = pendingSeq + 1;
    const sent = curr?.tick ?? 0;
    // An order beside its pending entry, by the same id: a new session clears both, and an old answer then finds neither.
    set({ pending: [...pending, { id, sent, tick: null, input }], pendingSeq: id, orders: [...orders, { id, input, sent, tick: null, refused: null }] });
    try {
      const tick = await transport.send(input);
      // Scheduled: from now its own event in the log clears it (one already there too).
      const mine = get().pending.map((p) => (p.id === id ? { ...p, tick } : p));
      set({ pending: stillPending(mine, get().events), orders: get().orders.map((o) => (o.id === id ? { ...o, tick } : o)) });
    } catch (e) {
      // A new session dropped it already, and its old transport's refusal is no news.
      if (!get().pending.some((p) => p.id === id)) return;
      // The order keeps the engine's reason as it came: worded once, it would keep the lens it was refused in.
      const reason = e instanceof Error ? e.message : String(e);
      set({ pending: get().pending.filter((p) => p.id !== id), orders: get().orders.map((o) => (o.id === id ? { ...o, refused: reason } : o)) });
      // The engine's reason in the operator's words: no ticks, no input or field names (#10), and a track named as the
      // operator names it, by the station number the log gave it (F38), or by its own identity under View as (m-1).
      const track = 'SetTrackPriority' in input ? input.SetTrackPriority.track : null;
      const name = track ? noticeTrackName(get(), track) : undefined;
      get().showToast(`${inputName(input)} refused: ${refusalText(reason, name)}`);
    }
  },
  drawing: false,
  tool: 'select',
  setDrawing: (on) => get().setTool(on ? 'draw' : 'select'),
  setTool: (tool) => {
    if (tool !== 'select' && runEnded(get())) {
      get().showToast(refusedAtEnd(tool === 'draw' ? 'Watch area' : 'Exercise input'));
      return;
    }
    if (tool === 'draw' && get().lens === 'view') get().setLens('picture');
    set({ tool, drawing: tool === 'draw', ...(tool !== 'select' ? { viewMode: 'map' as const } : {}) });
  },
  keysOpen: false,
  setKeysOpen: (keysOpen) => set({ keysOpen }),
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
  droneInfo: null,
  nisSamples: [],
  nisTick: -1,
  showFootprint: true,
  setDroneInfo: (info) => {
    const { droneInfo, nisSamples, nisTick, curr } = get();
    // Another drone, or a seek back: the trace starts afresh, forward in simulated time.
    const fresh = !info || droneInfo?.id !== info.id || info.tick < nisTick;
    let samples = fresh ? [] : nisSamples;
    let at = fresh ? -1 : nisTick;
    // Sampled at the tick it answers for, and only once the view has reached it (`usableInfo`).
    const nis = usableInfo(info, curr)?.record.nis ?? null;
    // One sample per tick: a paused session's repeated queries add nothing.
    if (info && nis !== null && info.tick !== at) {
      samples = [...samples, nis].slice(-MAX_NIS_SAMPLES);
      at = info.tick;
    }
    set({ droneInfo: info, nisSamples: samples, nisTick: at });
  },
  stationInfo: null,
  setStationInfo: (stationInfo) => set({ stationInfo }),
  toggleFootprint: () => set({ showFootprint: !get().showFootprint }),
  layers: LAYER_DEFAULTS,
  toggleLayer: (id) => set({ layers: { ...get().layers, [id]: !get().layers[id] } }),
  basemap: 'relief',
  imagery: null,
  imageryState: 'idle',
  contourMemory: CONTOUR_MEMORY,
  setBasemap: (to) => {
    const s = get();
    if (!s.session || to === s.basemap) return;
    set({ basemap: to, ...contoursFor(s, { basemap: to, imagery: s.imagery }) });
    if (to !== 'imagery' || s.imagery !== null || s.imageryState === 'loading') return;
    const session = s.session;
    set({ imageryState: 'loading' });
    void imageryLoader.load(session.terrain.url, session.terrain.header).then((r) => {
      // A new session came while it loaded: the drape is the old tile's, and the new session's own switch loads its own.
      if (get().session !== session) return;
      const now = get();
      if ('imagery' in r) {
        // The contours switch with the map, in the update that lands the drape (E6).
        set({ imagery: r.imagery, imageryState: 'idle', ...contoursFor(now, { basemap: now.basemap, imagery: r.imagery }) });
        return;
      }
      set({ imageryState: 'failed', basemap: 'relief', ...contoursFor(now, { basemap: 'relief', imagery: now.imagery }) });
      // Said only while Imagery is the chosen basemap: Relief chosen again during the load hears nothing of it (the final
      // review's m-5); the Basemap caption says it could not be loaded.
      if (now.basemap === 'imagery')
        now.showToast(r.problem === 'none' ? 'This terrain has no imagery: the map stays on Relief' : 'Imagery could not be loaded: the map stays on Relief');
      console.warn(`imagery not loaded: ${r.why}`);
    });
  },
  coordFormat: 'mgrs',
  toggleCoordFormat: () => set({ coordFormat: get().coordFormat === 'mgrs' ? 'latlon' : 'mgrs' }),
  context: null,
  setContext: (context) => set({ context }),
  lens: 'picture',
  viewDrone: null,
  viewResult: null,
  setLens: (lens) => {
    if (lens !== 'view') {
      set({ lens, viewDrone: null, viewResult: null, ...leftLens(get(), lens, null) });
      return;
    }
    const { selection, viewDrone, viewResult, drawing } = get();
    // View as draws one drone's knowledge, where the outline being drawn would vanish (M12): refused
    // while drawing, as drawing from View as returns to the operator picture.
    if (drawing) {
      get().showToast('View as is off while drawing a watch area: place it or press Esc first');
      return;
    }
    const id = selection?.kind === 'drone' ? selection.id : viewDrone;
    if (id === null) {
      get().showToast('View as needs a selected drone: select one first');
      return;
    }
    set({ lens, viewDrone: id, viewResult: id === viewDrone ? viewResult : null, ...leftLens(get(), lens, id) });
  },
  setViewResult: (viewResult) => set({ viewResult }),
  seeks: 0,
  landed: null,
  landedFrame: null,
  acks: new Map(),
  ackAlert: (ackKey) => {
    const { acks, alertToast } = get();
    // Its entry leaves the red toast, which closes when none is left; its `seq` kept, so the live region, whose words were
    // taken at the raise, says nothing new. An entry acknowledged already leaves it too, so the toast's own Acknowledge
    // always closes it (Task 8 review I-1). The toast itself when the key is none of its entries, so it draws nothing for it.
    const left = alertToast?.entries.filter((x) => x.ackKey !== ackKey) ?? [];
    const toast = alertToast === null || left.length === alertToast.entries.length ? {} : { alertToast: left.length > 0 ? { ...alertToast, entries: left } : null };
    // The same map when it holds the key already, so acknowledging twice draws nothing.
    if (acks.has(ackKey)) {
      if ('alertToast' in toast) set(toast);
      return;
    }
    set({ acks: new Map(acks).set(ackKey, ackTick(ackKey)), ...toast });
  },
  alertToast: null,
  showAlertToast: (t) => set({ alertToast: t === null ? null : { ...t, seq: ++toastsRaised } }),
  seekTo: null,
  seekSince: null,
  receiveFrame: (sent, now) => {
    const { curr, currAt, events, selection, pending, seeks, landed, drawing, session } = get();
    // The worker sends the radio picture only when it decodes one: a frame without one keeps the last, never across a start
    // or a seek frame, which carries its own (`carryRadio`). Every reader of the frame's picture sees the same object.
    const frame = carryRadio(sent, curr);
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    // A frame without new events keeps the list itself: what subscribes to it (the event strip)
    // re-renders only when an event arrives.
    const log = frame.events.length > 0 ? [...events, ...frame.events] : events;
    set({
      prev: snap ? frame : curr,
      prevAt: snap ? now : currAt,
      curr: frame,
      currAt: now,
      ...(frame.trail ? { trails: frame.trail } : {}),
      events: log,
      // The worker's own: a seek that promoted look-ahead ticks can land behind it (M-1).
      horizon: frame.stats.horizon,
      selection: frame.stats.preview ? selection : follow(selection, log, landed ?? undefined, frame.tick),
      landed: frame.stats.preview ? landed : frame.tick,
      landedFrame: frame.stats.preview ? get().landedFrame : frame,
      // Its own event arrives after the worker answered its send (the worker answers first), and
      // is new to the log (an input after a seek branches the timeline), so the frame's events suffice.
      pending: stillPending(pending, frame.events),
      // A drone query belongs to the tick it answers for (`answersFor`): a seek frame, a preview
      // included, drops the viewed drone's knowledge and the selected drone's query, with its NIS
      // trace. The worker answers a query only after any frame a seek owes, so the latest frame it
      // has sent shows the run the answer comes from, at or before the answer's tick: an answer is
      // never drawn with a frame older than its tick. One answered while a seek settles is drawn only
      // with a frame at or after its tick, and the next preview or the landing frame drops it. So
      // only a frame that is no preview counts as a seek, for both pollers to ask again at once. The station's card of the
      // selected drone answers for a tick too, and goes with them (M2a Task 9).
      ...(snap ? { viewResult: null, droneInfo: null, stationInfo: null, nisSamples: [], nisTick: -1 } : {}),
      ...(snap && !frame.stats.preview ? { seeks: seeks + 1 } : {}),
    });
    // The run reached its end while a watch area was being drawn: nothing drawn now could be applied,
    // so the drawing stops at once and says why, rather than after it is named and placed (#10).
    if (get().tool !== 'select' && !frame.stats.preview && session !== null && frame.tick >= session.durationTicks) {
      const what = drawing ? 'Watch area' : 'Exercise input';
      set({ drawing: false, tool: 'select' });
      get().showToast(refusedAtEnd(what));
    }
  },
  resetEvents: (events, tick) => {
    const s = get();
    // A new future can make an acknowledged key mean another event: those annunciated after the branch go, by one rule.
    // The same map when nothing goes, so a branch draws nothing for it.
    const left = new Map([...s.acks].filter(([, at]) => at <= tick));
    const kept = left.size === s.acks.size ? s.acks : left;
    // The red toast's losses go by the same rule, so its Acknowledge can store no key past the branch, and a loss the new
    // future holds at the same tick arrives unacknowledged (final review m-1). It closes when none is left; it stays itself
    // when none goes (an input sent as the run plays branches at the tick shown, past the losses it names), drawing nothing.
    const toast = s.alertToast;
    const losses = toast?.entries.filter((x) => ackTick(x.ackKey) <= tick) ?? [];
    const alertToast = toast === null || losses.length === toast.entries.length ? toast : losses.length > 0 ? { ...toast, entries: losses } : null;
    // The branch discards the inputs scheduled after it with the rest of that future, pending and as orders, and the orders
    // refused after it; the input that branched is not scheduled yet (`branchDiscards`).
    set({ events, horizon: tick, pending: s.pending.filter((p) => !branchDiscards(p, tick)), orders: s.orders.filter((o) => !branchDiscards(o, tick)), acks: kept, alertToast });
  },
  epochMs: 0,
  epochIgnored: false,
  setSession: (transport, session, epochMs = Date.now(), epochIgnored = false, replay = []) => {
    // The replayed log's orders, each under an id no pending entry has had: the worker has them scheduled already.
    const orders = replayedOrders(replay, get().pendingSeq);
    // The drape belongs to its tile: kept for a session on the same tile, else freed, its textures and the decoded bitmaps
    // they keep for a context restore (the store owns them).
    const was = get().imagery;
    const imagery = was !== null && was.tileUrl === session.terrain?.url ? was : null;
    if (was !== null && imagery === null) {
      for (const t of was.textures) t.dispose();
      closeImages(was.textures.map((t) => t.image));
    }
    set({ transport, session, epochMs, epochIgnored, error: null, events: [], trails: null, horizon: 0, lens: 'picture', viewDrone: null, viewResult: null, stationInfo: null, pending: [], orders, pendingSeq: get().pendingSeq + orders.length, drawing: false, tool: 'select', landed: null, landedFrame: null, acks: new Map(), alertToast: null, seekTo: null, seekSince: null, context: null, listQuery: '', hover: null, returnTo: null, named: null, alertFocus: null, alertFocusTakes: true, orderReveal: null, attentionNote: null, layers: LAYER_DEFAULTS, basemap: 'relief', imagery, imageryState: 'idle', contourMemory: CONTOUR_MEMORY });
  },
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
    transport?.setRate(rate);
    set({ playing: true });
  },
  pause: () => {
    get().transport?.setRate(0);
    set({ playing: false });
  },
  setRate: (rate) => {
    const { transport, playing } = get();
    if (playing) transport?.setRate(rate);
    set({ rate });
  },
  seek: async (tick) => {
    const { session, seekSince } = get();
    // Where the worker will land: it clamps the target into the run.
    const to = session ? clampTick(tick, session.durationTicks) : tick;
    // Deliberately from the first seek not yet answered, whatever took it over since: a slider drag,
    // a seek sent after the worker landed the last but before its answer came, or one held behind an
    // input. The status (`settleStatus`) says how long the operator has waited, not the latest seek.
    set({ seekTo: to, seekSince: seekSince ?? performance.now() });
    try {
      await get().transport?.seek(tick);
    } finally {
      // A later seek took over this one: its own landing clears it.
      if (get().seekTo === to) set({ seekTo: null, seekSince: null });
    }
  },
  selectSeq: 0,
  select: (selection) => set({ selection: pinned(get(), selection), selectSeq: get().selectSeq + 1, droneInfo: null, stationInfo: null, nisSamples: [], nisTick: -1, returnTo: null }),
  returnTo: null,
  closeCard: () => {
    // The row of what the card showed: the track its number names at the tick shown (`shownSelectionOf`), never another
    // track's row by the identity it shares. With none in the picture, `none`, which no row holds: the focus goes to where
    // the card came from, else the rail (`handBack`).
    const shown = shownSelectionOf(get());
    const had = get().selection !== null;
    get().select(null);
    set({ returnTo: shown ? selectionKey(shown) : had ? 'none' : null });
  },
  focusReturned: () => set({ returnTo: null }),
  listPanel: 'tracks',
  // A request goes with its panel: another panel, or the slot collapsed, never answers it later.
  setListPanel: (listPanel) =>
    set({ listPanel, ...(listPanel !== 'exercise' && get().tool === 'place' ? { tool: 'select' as const } : {}), listQuery: '', ...(listPanel === 'alerts' ? {} : { alertFocus: null, alertFocusTakes: true }), ...(listPanel === 'orders' ? {} : { orderReveal: null }) }),
  alertFocus: null,
  alertFocusTakes: true,
  focusAlert: (alertFocus, opts) => {
    const alertFocusTakes = alertFocus === null || (opts?.take ?? true);
    if (alertFocus !== null && cardInSlot(get().selection)) get().select(null);
    if (alertFocus === null || get().listPanel === 'alerts') set({ alertFocus, alertFocusTakes });
    else set({ alertFocus, alertFocusTakes, listPanel: 'alerts', listQuery: '', orderReveal: null });
  },
  orderReveal: null,
  revealOrder: (orderReveal) => set({ orderReveal }),
  attentionNote: null,
  attentionNoteSeq: 0,
  showAttentionNote: (attentionNote) => set({ attentionNote, attentionNoteSeq: get().attentionNoteSeq + 1 }),
  listQuery: '',
  setListQuery: (listQuery) => set({ listQuery }),
  hover: null,
  setHover: (hover) => {
    const was = get().hover;
    if (hover === was || (hover !== null && sameHover(hover, was))) return;
    set({ hover });
  },
  factorsOpen: { drone: false },
  toggleFactors: (kind) => set({ factorsOpen: { ...get().factorsOpen, [kind]: !get().factorsOpen[kind] } }),
  named: null,
  nameDrones: (ids) => set({ named: ids.length > 0 ? { drones: ids.slice(0, MAX_NAMED), at: performance.now() } : null }),
}));

/**
 * What a switch to `lens` viewing `viewDrone` clears (Task 10 review I-1): the notice line and the drones the last jump
 * named, made in the lens left, whose words are in its names (a station number in Picture would show under View as); and
 * the toast, operator feedback on the lens left, which can name a track by its number (the final review's m-1), and a new
 * Attention entry's note for assistive technology, for the same reason (M1.5c Task 7 review m-9). Cleared
 * directly, not through `showJump`, so a test holding the notices (`holdNotices`) sees the boundary kept too. Nothing when
 * nothing switches, or nothing shows. The red toast (`alertToast`) stays: an alarm is annunciated in every view, and its
 * words, made from the identities it holds, follow the lens (the Lenses constraint; M1.5c Task 8).
 */
function leftLens(s: SkeinState, lens: Lens, viewDrone: number | null): Partial<SkeinState> {
  const switched = lens !== s.lens || viewDrone !== s.viewDrone;
  if (!switched) return {};
  const line = s.jumpNote !== null || s.named !== null ? { jumpNote: null, jumpSeq: s.jumpSeq + 1, named: null } : {};
  // The toast and an Attention entry's note name tracks as the lens left does (Task 7 review m-9): both go.
  const toast = s.toast !== null ? { ...line, toast: null } : line;
  return s.attentionNote !== null ? { ...toast, attentionNote: null } : toast;
}

/** The basemap the map shows: Imagery only once its drape is loaded (E6). */
export const shownBasemap = (s: Pick<SkeinState, 'basemap' | 'imagery'>): Basemap => (s.basemap === 'imagery' && s.imagery !== null ? 'imagery' : 'relief');

/**
 * Whether the drape's loading cue shows (`Loading imagery…`, Q17): while an Imagery load runs and Imagery is the chosen
 * basemap. A load that Relief was chosen again during runs on in the background and says nothing; its failure raises no
 * toast either (`setBasemap`), the Basemap caption alone telling (the final review's m-5). Pure.
 */
export function imageryLoading(s: Pick<SkeinState, 'basemap' | 'imageryState'>): boolean {
  return s.imageryState === 'loading' && s.basemap === 'imagery';
}

/** `next`'s contours, for the basemap it shows, the last shown one's choice remembered (E6); unchanged when the map shows the same. */
function contoursFor(prev: SkeinState, next: Pick<SkeinState, 'basemap' | 'imagery'>): Pick<SkeinState, 'layers' | 'contourMemory'> {
  const [from, to] = [shownBasemap(prev), shownBasemap(next)];
  if (from === to) return { layers: prev.layers, contourMemory: prev.contourMemory };
  const contourMemory = { ...prev.contourMemory, [from]: prev.layers.contours };
  return { contourMemory, layers: { ...prev.layers, contours: contourMemory[to] } };
}

/**
 * How a notice names track `id` (F38; the final review's m-1): in the operator's lenses by its station number, a track
 * selection's own (`number`, the one it names at every tick), else the one the log gave the identity by the tick shown,
 * else its own identity; under View as by its own identity alone, as everything there names a track. The one lens-aware
 * namer (`lensName`, D2), wrapped: it reads the store, and looks the number up at the tick shown, which the pure
 * derivations cannot.
 */
export function noticeTrackName(s: Pick<SkeinState, 'lens' | 'events' | 'curr'>, id: TrackId & { number?: number }): string {
  const own = s.lens === 'view';
  // Under View as no number is looked up: the lens names the identity alone.
  return lensName(own)(id, own ? null : id.number || numberIndex(s.events).at(id, s.curr?.tick ?? 0));
}

/**
 * The selection as the frame shown shows it (`shownSelection`, by the lens): a drone; the track its number names at the tick
 * shown, or null when the picture holds none; a numberless track by its identity. Allocates only when that identity is not
 * the selection's own: React readers select what they need of it, never the object itself.
 */
export function shownSelectionOf(s: Pick<SkeinState, 'selection' | 'curr' | 'lens'>): Selection | null {
  return shownSelection(s.selection, s.curr?.tracks, s.lens === 'view');
}

/** How long a notice stays, ms: one over the stage (`toast`) or the timeline's notice line (`jumpNote`). */
export const NOTICE_MS = 4000;

/** Where the timeline shows the playhead: a seek's target while it settles, else the frame's tick. */
export function timelineTick(s: Pick<SkeinState, 'seekTo' | 'curr'>): number {
  return s.seekTo ?? s.curr?.tick ?? 0;
}

/** A seek on its way says where it is once it has run this long, ms (spec §8.2: a seek shows its progress). */
export const SETTLE_STATUS_MS = 250;
/** …and at once while its target is more than this many ticks past the frame drawn. */
export const SETTLE_STATUS_TICKS = 500;
/** What joins a seek's target to the tick drawn in its status line (`settleStatus`), where the view splits it. */
export const SETTLE_AT = ' · at ';

/**
 * The status line of a seek on its way, `Simulating to T+20:00 · at T+03:20`: its target and the tick
 * of the frame drawn (a preview as it settles), in the clock the view shows. Shown once the seek has
 * run `SETTLE_STATUS_MS`, or while its target is more than `SETTLE_STATUS_TICKS` past the frame
 * drawn; null otherwise, and once the exact frame is drawn. `now` is on `seekSince`'s clock.
 */
export function settleStatus(s: Pick<SkeinState, 'seekTo' | 'seekSince' | 'curr' | 'session'>, now: number): string | null {
  const { seekTo, seekSince, curr } = s;
  if (seekTo === null || seekSince === null || curr === null) return null;
  // Landed: the exact frame is drawn, before the worker's answer clears the seek.
  if (!curr.stats.preview && curr.tick === seekTo) return null;
  if (now - seekSince < SETTLE_STATUS_MS && seekTo - curr.tick <= SETTLE_STATUS_TICKS) return null;
  const hz = s.session?.tickHz ?? 10;
  return `Simulating to ${formatClock(seekTo, hz)}${SETTLE_AT}${formatClock(curr.tick, hz)}`;
}

/**
 * Whether the run has reached its last tick: an input now would be for a tick the run never steps
 * to, which the engine refuses (`InputAfterEnd`). The view refuses what would come to that at once.
 */
export function runEnded(s: Pick<SkeinState, 'curr' | 'session'>): boolean {
  return s.curr !== null && s.session !== null && s.curr.tick >= s.session.durationTicks;
}

/** The notice for an input `what` refused at the run's end, in the operator's words (#10). */
export function refusedAtEnd(what: string): string {
  return `${what} refused: ${RUN_ENDED}`;
}

/**
 * A branch at `tick` (an input after a seek back): the worker sent the event log that remains. The
 * log and the horizon go back to `tick`, and the notice line says the earlier future is discarded
 * (design §4.3: the branch notice is chrome), with the orders it held (notes §4.1: `…, with 2 orders`;
 * nothing of orders when none). The worker branches only for an input behind the
 * horizon (`InputLog.beginLiveInput`), so an input at it (after a seek to it, or after playing past
 * the old horizon) sends no reset; the check here stays, so a reset at the horizon would still show
 * nothing.
 */
export function applyBranch(events: SimEvent[], tick: number): void {
  const s = useStore.getState();
  const discarded = tick < s.horizon;
  // The orders the branch discards, counted before the reset drops them, by the one rule it drops them by (notes §4.1).
  const orders = s.orders.filter((o) => branchDiscards(o, tick)).length;
  s.resetEvents(events, tick);
  const tail = orders === 0 ? '' : `, with ${orders} order${orders === 1 ? '' : 's'}`;
  if (discarded) s.showJump(`Timeline branched at ${formatClock(tick, s.session?.tickHz ?? 10)}; the earlier future is discarded${tail}`);
}

/**
 * Whether a branch at `tick` discards an input sent (a pending entry or an order): one scheduled for a tick after it, or an
 * order refused when sent after it, belongs to the future the branch discards (notes §4.1: "a branch discards the orders
 * after it"; Task 9 review m-1). One not yet scheduled (the input that branched, whose answer comes after the reset) stays,
 * as does a refusal sent at or before the branch's tick, in the timeline kept.
 */
function branchDiscards(x: { tick: number | null; sent: number; refused?: string | null }, tick: number): boolean {
  return x.tick !== null ? x.tick > tick : (x.refused ?? null) !== null && x.sent > tick;
}
