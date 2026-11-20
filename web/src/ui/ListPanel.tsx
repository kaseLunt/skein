import { type FocusEvent, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PENDING_DASH_PX } from '../scene/Areas';
import { flyTo } from '../scene/CameraRig';
import type { Square } from '../scene/contextRing';
import type { FlyGoal } from '../scene/flight';
import { type FrameCache, frameCache } from '../scene/frameCache';
import { LINE_PX } from '../scene/lineWidths';
import { sameSelection, selectionKey, showsTrack } from '../state/selection';
import { type Lens, type Selection, type SkeinState, useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { alertLog } from './alerts';
import { type AreaFigures, areaFigures, areaFiguresVersion, figuresReady, frameShows, subscribeAreaFigures } from './areaFigures';
import { exampleRef, exerciseArea, parseGridRef } from './gridRef';
import { CenterOnIcon, SearchIcon } from './icons';
import { type ListModel, type ListPanel, type ListRow, type RowIcon, type SlotPanel, TRACK_AGE_TITLE, areaModel, droneModel, focusAfter, isGhost, isLost, trackModel } from './lists';
import { type UtmFrame, utmFrameOf } from './mgrs';
import { LIST_HZ } from './rates';
import { filterGroups } from './search';
import { SymbolGlyph, trackInk } from './SymbolGlyph';
import { numberIndex } from './trackNames';
import { useSampled } from './useSampled';

/** Each slot panel's title (design §3.1, §4.8): its heading, its rail button's name and the slot card's back control's. */
export const TITLES: Record<SlotPanel, string> = { tracks: 'Tracks', drones: 'Drones', areas: 'Areas', alerts: 'Alerts', orders: 'Orders', layers: 'Layers', exercise: 'Exercise control' };

/** The rail's button for panel `p` (`ToolRail`'s `data-panel`): never by its label, which a badge changes (`Alerts: 2 unacknowledged`). */
export function railButtonOf(p: SlotPanel): string {
  return `.tool-rail button[data-panel="${p}"]`;
}
/**
 * What each list's search finds, in the forms the lens writes (`rowMatches`): a station number, or an identity as the card's
 * Origin fact and View as's rows write it (the M1 form, `T12.26`, still matches but is shown nowhere); a drone; an area's
 * name. Under View as tracks are named by identity alone, and no station number shows (the Lenses constraint; Task 13
 * review I-2): the placeholder offers the identity's form only. Each leads with a verb, so in the muted ink it reads as a
 * hint, never as a value already typed (Task 12c item 6); the field's name is its own `aria-label`, not this. Pure.
 */
export function placeholderOf(panel: ListPanel, lens: Lens): string {
  if (panel === 'tracks') return lens === 'view' ? 'Find D12·#26' : 'Find T039 or D12·#26';
  return panel === 'drones' ? 'Find D12' : 'Find an area';
}
/**
 * The search's tooltip (E8): the forms it reads, as the placeholder offers them, and a grid reference such as `example`, the
 * map's own (`exampleRef`); with no UTM frame (`example` null: a synthetic test world) it reads none and offers none. Under
 * View as no station number, as the placeholder (the Lenses constraint). Pure.
 */
export function titleOf(panel: ListPanel, lens: Lens, example: string | null): string {
  const forms = panel === 'tracks' ? (lens === 'view' ? ['D12·#26'] : ['T039', 'D12·#26']) : panel === 'drones' ? ['D12'] : ["An area's name"];
  if (example !== null) forms.push(`a grid reference such as ${example}`);
  return forms.length === 1 ? forms[0] : `${forms.slice(0, -1).join(', ')} or ${forms[forms.length - 1]}`;
}

/** The Go to row's words before the reference. */
const GO_TO = 'Go to ';
/** The search's Go to row (E8): the label, where it flies (null for a reference refused), and why it was refused. */
export interface GoRow {
  label: string;
  go: Extract<FlyGoal, { kind: 'point' | 'box' }> | null;
  refused: string | null;
}

/**
 * What a grid reference typed into the search adds above the rows (E8; Review Focus 4): Go to the square it names in `area`,
 * the exercise area (`exerciseArea`), a point at a finer square's centre or a box framing a square of 1 km or more; for a
 * reference with no square there, the operator's words and why; for anything else, or a tile with no UTM frame, nothing.
 * Pure.
 */
export function goRow(query: string, frame: UtmFrame | null, area: Square): GoRow | null {
  const r = frame === null ? null : parseGridRef(query, frame, area);
  if (r === null) return null;
  if ('refused' in r) return { label: r.text, go: null, refused: r.refused };
  const go: GoRow['go'] = r.kind === 'point' ? { kind: 'point', e: r.e, n: r.n } : { kind: 'box', e0: r.e0, n0: r.n0, e1: r.e1, n1: r.n1 };
  return { label: `${GO_TO}${r.text}`, go, refused: null };
}
/**
 * The one element that says what a track row's age measures, which each such row names as its description (Task 12e+12f
 * review m7): the age's `title` reaches the pointer alone, never the keyboard, touch or a screen reader.
 */
const AGE_ID = 'list-age-title';
/** How many animation frames a lens switch, or a seek landed, waits for the scene to draw the display frame it shows (M3). */
const LENS_WAIT_FRAMES = 60;
/** The keys that move the focus among a list's rows, the rail's buttons, or a slot card's entities (design §5). */
export const MOVE_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

const EMPTY: ListModel = { count: 0, groups: [], note: null };
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Every list but the Areas follows no area figures (`useSyncExternalStore`'s subscribe and snapshot for those). */
const noFollow = () => () => {};
const noVersion = () => 0;

/** What the lists read from the store: these alone, so no row can take a card's answer (`droneInfo`, M16). */
export type ListStore = Pick<SkeinState, 'curr' | 'events' | 'lens' | 'viewDrone' | 'pending' | 'viewResult' | 'acks'>;
/** What the lists read from the session. */
export type ListSession = Pick<SessionInfo, 'tickHz' | 'vehicles'> & { scenario: Pick<SessionInfo['scenario'], 'areas'> };

/**
 * A panel's rows (design §4.8), read from display frame `c`, which the lens filled (`frameCache`), so the lenses drive them
 * (F37, R12); and from the store as the lens allows. The log's numbers name the operator's tracks, and its alert entries
 * group them, with the unacknowledged losses (under View as `trackModel` reads neither); its clearance guards mark the
 * drones in Picture and Truth, and none under View as: the engine logs a guard from the world's kinematics, and the
 * drone's query holds none (review I-1; a drone-side source waits for M2a's heartbeat). The areas are those the lens draws
 * (`stageAreas`: under View as the drone's own copy of the intent), with the drones inside each, both as the area figures'
 * one owner last read them for the area labels (`figures`; Task 12d fix I1), so a row and its label never disagree. The
 * store's part is typed to what it reads, so no list can show `DroneInfo.numbers`, the station's knowledge (M16);
 * `viewLens.test.ts` poisons the rest, through this function, in every lens.
 */
export function modelOf(panel: ListPanel, s: ListStore, session: ListSession, c: FrameCache = frameCache, figures: Pick<AreaFigures, 'shown' | 'counts'> = areaFigures): ListModel {
  const tick = s.curr?.tick ?? 0;
  if (panel === 'tracks') return trackModel(c, tick, session.tickHz, numberIndex(s.events), s.lens, s.viewDrone, session.vehicles, { log: alertLog(s.events, session.tickHz), acks: s.acks });
  if (panel === 'drones') return droneModel(c, s.lens === 'view' ? [] : s.events, tick, session.tickHz, s.lens);
  return areaModel(figures.shown, figures.counts);
}

/**
 * Whether display frame `c` gives the lists their rows for the store's lens `s` (M3; Task 12f): drawn for the lens and the
 * drone it views, and under View as holding that drone's answer (`figuresReady`), since its tracks and its fleet are that
 * drone's alone, from its query, and empty until the answer lands, after a switch or a landing alike. Until then a list keeps
 * what it showed: no row and no count after a switch (Task 12e saw `Known to D39` stand empty, a read of none yet, until the
 * next 1 Hz read), and the rows it read before a landing. The Areas rows wait for the area figures instead. Pure.
 */
export function frameGivesRows(c: Pick<FrameCache, 'lens' | 'viewDrone' | 'fleetCount'>, s: Pick<SkeinState, 'lens' | 'viewDrone'>): boolean {
  return c.lens === s.lens && c.viewDrone === s.viewDrone && figuresReady(c);
}

/**
 * Whether display frame `c` gives the rows of the tick a seek or a jump landed on (the final review's m-2): it shows what the
 * store shows (`frameShows`), and gives the lists their rows (`frameGivesRows`): under View as, once it holds the viewed
 * drone's answer for that tick, which the store dropped with the old one (Task 12f). Pure.
 */
export function frameGivesLanding(c: Pick<FrameCache, 'lens' | 'viewDrone' | 'tick' | 'fleetCount'>, s: Pick<SkeinState, 'lens' | 'viewDrone' | 'curr'>): boolean {
  return frameShows(c, s) && frameGivesRows(c, s);
}

/**
 * The header's count (design §4.8): the panel's entities, `count`, and under a search how many of them its rows hold. Truth's
 * ghosts ("Not in the picture") are no tracks (review m-6), nor is a lost row, a track the station dropped (Task 6 review
 * m-8), so the count found never passes the tracks. Pure.
 */
export function countText(rows: ListRow[], count: number, query: string): string {
  return query.trim() ? `${rows.filter((r) => !isGhost(r) && !isLost(r)).length} of ${count}` : String(count);
}

/**
 * The key of the row of `rows` that shows `selection`, or null while no row read holds it: a drone's row, or the track row the
 * one rule names (`showsTrack`): the row holding a track selection's station number, whatever identity it holds; under View
 * as (`own`), whose rows are the drone's own and number nothing, the row of its identity. Pure.
 */
export function selectedKeyOf(rows: Pick<ListRow, 'key' | 'select' | 'number'>[], selection: Selection | null, own = false): string | null {
  const shows = (r: (typeof rows)[number]): boolean =>
    r.select !== null && (r.select.kind === 'track' && selection?.kind === 'track' ? showsTrack(selection, r.select.origin, r.select.seq, r.number ?? 0, own) : sameSelection(r.select, selection));
  return rows.find(shows)?.key ?? null;
}

/** A model and the lens it was read for (`lens:viewDrone`): the list shows no row of another lens's frame (M3). */
interface Shown {
  lens: string;
  model: ListModel;
}

/**
 * Move the focus among `container`'s `selector` elements on ↑ ↓ Home End (design §5): only while one of them, or the
 * container, has it, so the keys act only while the list or the rail is focused. Whether the key was one of those.
 */
export function moveFocusIn(container: HTMLElement, selector: string, e: KeyboardEvent): boolean {
  if (!MOVE_KEYS.has(e.key)) return false;
  const items = [...container.querySelectorAll<HTMLElement>(selector)];
  if (items.length === 0) return false;
  const i = items.indexOf(document.activeElement as HTMLElement);
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? i + 1 : i - 1;
  e.preventDefault();
  items[Math.max(0, Math.min(items.length - 1, to))].focus();
  return true;
}

/**
 * The list slot (design §3.1, §4.8; notes §4.1): a panel's header and count, its search, and its rows in sticky groups,
 * a listbox of options. The rows are read at most once a second (`LIST_HZ`) from the display frame, so the list costs
 * the canvas no frame; a hover or a focus rings the entity on the map (R8), a ghost in Truth or an area's outline (E9), with
 * a quiet chevron at the stage's edge while it is out of sight (`HoverChevron`); a click or Enter selects it and flies to it.
 * ↑ ↓ Home End move the focus among the rows, Esc in the search clears it, and ↓ there reaches the first row.
 */
export function ListSlot({ panel }: { panel: ListPanel }) {
  const session = useStore((s) => s.session)!;
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const selection = useStore((s) => s.selection);
  const query = useStore((s) => s.listQuery);
  const setQuery = useStore((s) => s.setListQuery);
  const body = useRef<HTMLDivElement>(null);
  // A grid reference in the search (E8): its Go to row, read from the query alone, so it stands at once and in every lens;
  // read in the exercise area, which the camera can centre, never the context ring (Task 6 review I-1).
  const header = session.terrain.header;
  const frame = useMemo(() => utmFrameOf(header), [header]);
  const area = useMemo(() => exerciseArea(header), [header]);
  const example = useMemo(() => (frame ? exampleRef(frame, area) : null), [frame, area]);
  const go = useMemo(() => goRow(query, frame, area), [query, frame, area]);
  const goButton = useRef<HTMLButtonElement>(null);
  // Whether the Go to button holds the focus: set by its focus, cleared when the focus or a press goes elsewhere.
  const goFocused = useRef(false);
  const lensKey = `${lens}:${viewDrone}`;
  // The display frame is the old lens's until the scene draws for the new one (FrameDriver stamps it), and under View as it
  // holds no row until the viewed drone's answer lands: the rows wait for both (`frameGivesRows`; Task 12f). The Areas rows
  // are the area figures' (`areaFigures`, the label layer's one owner): they wait for figures read in the lens.
  const shown = useRef<Shown>({ lens: '', model: EMPTY });
  const read = (): Shown => {
    const s = useStore.getState();
    if (panel === 'areas' ? areaFigures.lens !== `${s.lens}:${s.viewDrone}` : !frameGivesRows(frameCache, s)) return shown.current;
    shown.current = { lens: `${s.lens}:${s.viewDrone}`, model: modelOf(panel, s, session) };
    return shown.current;
  };
  const [drawnKey, setDrawnKey] = useState('');
  // The seeks landed (`seeks`) that the display frame has shown: a seek or a jump reads the rows again, as a lens does.
  const seeks = useStore((s) => s.seeks);
  const [landedKey, setLandedKey] = useState(seeks);
  // An acknowledged loss leaves its row at once, not at the next 1 Hz read: the acknowledgments only grow between branches,
  // and a branch replaces the log, which the landed tick follows.
  const acks = useStore((s) => s.acks);
  // The Areas rows read again on each new version of the area figures, before the frame that published it is painted (the
  // update commits in that frame's microtask): a row's count and status change on the frame its label's do (Task 12d fix I1).
  const figuresVersion = useSyncExternalStore(panel === 'areas' ? subscribeAreaFigures : noFollow, panel === 'areas' ? areaFiguresVersion : noVersion);
  const current = useSampled(read, LIST_HZ, sameJson, `${drawnKey}|${landedKey}|${acks.size}|${figuresVersion}`);
  useEffect(() => {
    // Read again on the frame the scene draws for the new lens, under View as the first that holds the viewed drone's answer
    // (`frameGivesRows`), at most a second of frames on: the 1 Hz read covers the rest.
    let [raf, frames] = [0, 0];
    const check = () => {
      if (frameGivesRows(frameCache, { lens, viewDrone })) setDrawnKey(lensKey);
      else if (++frames < LENS_WAIT_FRAMES) raf = requestAnimationFrame(check);
    };
    check();
    return () => cancelAnimationFrame(raf);
  }, [lens, viewDrone, lensKey]);
  useEffect(() => {
    // Read again on the frame the scene draws for the tick a seek landed on, so far and no farther: during play the rows
    // still change once a second (`LIST_HZ`), and re-sort no faster. Under View as, the first such frame that holds the
    // viewed drone's answer for the tick, which the store dropped with the old one (`frameGivesLanding`; Task 12f).
    let [raf, frames] = [0, 0];
    const check = () => {
      if (frameGivesLanding(frameCache, useStore.getState())) setLandedKey(seeks);
      else if (++frames < LENS_WAIT_FRAMES) raf = requestAnimationFrame(check);
    };
    check();
    return () => cancelAnimationFrame(raf);
  }, [seeks]);
  const pending = current.lens !== lensKey;
  const model = pending ? EMPTY : current.model;
  const groups = filterGroups(model.groups, query);
  const rows = groups.flatMap((g) => g.rows);
  // One tab stop in the listbox: the row last focused, else the selected one, else the first.
  const [active, setActive] = useState<string | null>(null);
  const selectedKey = selectedKeyOf(rows, selection, lens === 'view');
  const tabStop = rows.some((r) => r.key === active) ? active : (selectedKey ?? rows[0]?.key ?? null);
  // A selection made elsewhere (the map, a label, a jump) brings its row into view (notes §4.1), and so does its row's
  // arrival at a later read: a jump to a track the last read held no row for (the final review's m-2).
  useEffect(() => {
    if (selectedKey === null) return;
    body.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selection, selectedKey]);

  // The ring on the map (R8): what the row the operator moved to last rings, by the pointer or the keyboard; when the pointer
  // leaves, the focused row's (review m-3); else none. A row's hover is its entity, a ghost in Truth or an area (E9).
  const rowsNow = useRef<ListRow[]>(rows);
  const pointer = useRef<string | null>(null);
  const lead = useRef<'pointer' | 'focus'>('focus');
  // The row with the keyboard focus: its key, its place among the rows, and its element (review I-2).
  const focused = useRef<{ key: string; index: number; el: HTMLElement } | null>(null);
  const ring = () => {
    const ringOf = (row: ListRow | undefined) => (row ? (row.hover ?? row.select) : null);
    const of = (key: string | null | undefined) => (key ? ringOf(rowsNow.current.find((r) => r.key === key)) : null);
    const [p, f] = [of(pointer.current), of(focused.current?.key)];
    useStore.getState().setHover(lead.current === 'pointer' ? (p ?? f) : (f ?? p));
  };
  // After every change to the rows: a focused row that moved to another group was mounted again there, and the focus
  // fell to the page. It goes back to that row, else to the row now in its place, else to the list itself. Then the ring
  // follows what stands now, so a row gone (a search, a drop) takes its ring off the map.
  useLayoutEffect(() => {
    rowsNow.current = rows;
    const f = focused.current;
    const fell = document.activeElement === null || document.activeElement === document.body;
    // The Go to row gone from under the focus (Esc cleared the search): the focus goes to the list's body (R1).
    if (goFocused.current && goButton.current === null) {
      goFocused.current = false;
      if (fell) body.current?.focus();
    }
    if (f && !f.el.isConnected && fell) {
      const to = focusAfter(rows.map((r) => r.key), f.key, f.index);
      const el = to === null ? null : body.current?.querySelector<HTMLElement>(`.list-row[data-key="${to}"]`);
      if (el) el.focus();
      else {
        focused.current = null;
        body.current?.focus();
      }
    }
    ring();
  });
  const onFocusRow = (row: ListRow, el: HTMLElement) => {
    focused.current = { key: row.key, index: rows.findIndex((r) => r.key === row.key), el };
    lead.current = 'focus';
    setActive(row.key);
    ring();
  };
  /** The focus has left the list for good: nothing to restore, and the ring follows the pointer alone. */
  const leave = () => {
    focused.current = null;
    ring();
  };
  const onBlurRow = (e: FocusEvent<HTMLElement>) => {
    const to = e.relatedTarget;
    // To another row: its focus moves the ring, in one step and one frame (review m-2).
    if (to instanceof HTMLElement && to.classList.contains('list-row') && body.current?.contains(to)) return;
    const el = e.currentTarget;
    // To anything else that takes the focus (the search, the rail, the card): left at once (review n-1).
    if (to !== null) {
      if (focused.current?.el === el) leave();
      return;
    }
    // To nothing: a row mounted again elsewhere (refocused above), or a press on ground that takes no focus, which the
    // press below already counted; left for good once the row still stands a frame on.
    requestAnimationFrame(() => {
      if (focused.current?.el === el && el.isConnected) leave();
    });
  };
  // A press outside the rows ends the focus memory before the focus moves, so a row that regroups in the next frame never
  // pulls the focus back from the map (review n-1). The list gone (collapsed, or a card in its place below 1500 px), its
  // ring goes with it: `hover` is drawn, so its going asks the one frame that clears it (review N-1).
  useEffect(() => {
    const press = (e: PointerEvent) => {
      if (!(e.target instanceof Node && goButton.current?.contains(e.target))) goFocused.current = false;
      if (focused.current !== null && !(e.target instanceof Node && body.current?.contains(e.target))) leave();
    };
    document.addEventListener('pointerdown', press, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      useStore.getState().setHover(null);
    };
    // Mounted once: `leave` and `ring` read only refs and the store.
  }, []);
  const title = TITLES[panel];
  return (
    <section className="list-slot" data-testid="list-slot" data-panel={panel} data-lens={lens} aria-label={title}>
      <div className="list-head">
        <h2>{title}</h2>
        <span data-testid="list-count">{pending ? '' : countText(rows, model.count, query)}</span>
      </div>
      <label className="list-search">
        <SearchIcon />
        <input
          type="search"
          data-testid="list-search"
          aria-label={`Search ${title.toLowerCase()}`}
          aria-controls="list-body"
          placeholder={placeholderOf(panel, lens)}
          title={titleOf(panel, lens, example)}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setQuery('');
              e.currentTarget.blur();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              body.current?.querySelector<HTMLElement>('.list-row')?.focus();
            } else if (e.key === 'Enter' && go?.go) {
              // Go to, as the row's click: the query, the lens and the selection stay as they are (the Lenses constraint).
              e.preventDefault();
              flyTo(go.go);
            }
          }}
        />
      </label>
      {/*
       * Above the groups, outside the listbox (which owns options alone): Go to, with the navigation arrow, never a marker on
       * the map (F7); or, muted, the reference read back and why it names no square here (Review Focus 4).
       */}
      {go?.go ? (
        <button
          ref={goButton}
          type="button"
          className="grid-goto"
          data-testid="grid-goto"
          aria-label={go.label}
          title={go.label}
          onClick={() => flyTo(go.go!)}
          onFocus={() => (goFocused.current = true)}
          onBlur={(e) => {
            if (e.relatedTarget !== null) goFocused.current = false;
          }}
        >
          <CenterOnIcon />
          <span className="grid-goto-text">
            {GO_TO}
            <span className="mono">{go.label.slice(GO_TO.length)}</span>
          </span>
        </button>
      ) : (
        go && (
          <p className="grid-goto-refused" data-testid="grid-goto">
            <span className="mono">{go.label}</span>: {go.refused}
          </p>
        )
      )}
      <div
        ref={body}
        id="list-body"
        className="list-body"
        role="listbox"
        aria-label={title}
        aria-busy={pending || undefined}
        tabIndex={-1}
        onKeyDown={(e) => moveFocusIn(e.currentTarget, '.list-row', e)}
      >
        {groups.map((g) => (
          <div key={g.id} className="list-group" role="group" aria-labelledby={`list-group-${g.id}`}>
            {/* Inside a listbox a group's label is no heading (ARIA: a group owns options alone). */}
            <h3 id={`list-group-${g.id}`} role="presentation">
              {g.title} <span>{g.rows.length}</span>
            </h3>
            {g.rows.map((r) => (
              <Row
                key={r.key}
                row={r}
                selected={r.key === selectedKey}
                tabStop={r.key === tabStop}
                onFocus={onFocusRow}
                onBlur={onBlurRow}
                onPointer={(over) => {
                  pointer.current = over ? r.key : null;
                  lead.current = over ? 'pointer' : 'focus';
                  ring();
                }}
              />
            ))}
          </div>
        ))}
      </div>
      {model.note && <p className="list-note">{model.note}</p>}
      {/* Hidden from everyone, heard only as the description of each row with an age (`aria-describedby`). */}
      <span id={AGE_ID} hidden>
        {TRACK_AGE_TITLE}
      </span>
    </section>
  );
}

/**
 * A row (design §4.8): its mark, name, status and age, and in Truth the evaluator's column (R12). An option of the listbox:
 * a click or Enter selects it and flies to it; a row with nothing to fly to (a drone the station never heard, OD28) selects
 * without flying, its tooltip saying why (`flyNote`), and its chip (`NO REPORT`) stands in the status's place. Space plays
 * and pauses here, as everywhere outside a text field, and selects nothing: the play key prevents the button's own press
 * (`useShortcuts`, `routeKey`; the owner's ruling, 2026-10-09). A track row's age says what it measures to the pointer (its
 * `title`) and, as the row's description, to the keyboard and a screen reader (`AGE_ID`; Task 12e+12f review m7).
 */
function Row({
  row,
  selected,
  tabStop,
  onFocus,
  onBlur,
  onPointer,
}: {
  row: ListRow;
  selected: boolean;
  tabStop: boolean;
  onFocus: (row: ListRow, el: HTMLElement) => void;
  onBlur: (e: FocusEvent<HTMLElement>) => void;
  onPointer: (over: boolean) => void;
}) {
  const select = useStore((s) => s.select);
  return (
    <button
      type="button"
      role="option"
      className="list-row"
      data-key={row.key}
      data-sel={row.select ? selectionKey(row.select) : undefined}
      aria-selected={selected}
      aria-describedby={row.asideTitle === TRACK_AGE_TITLE ? AGE_ID : undefined}
      tabIndex={tabStop ? 0 : -1}
      title={row.flyNote}
      onClick={() => {
        if (row.select) select(row.select);
        if (row.go !== null) flyTo(row.select ? { kind: 'selection' } : row.go);
      }}
      onPointerEnter={() => onPointer(true)}
      onPointerLeave={() => onPointer(false)}
      onFocus={(e) => onFocus(row, e.currentTarget)}
      onBlur={onBlur}
    >
      <RowMark icon={row.icon} />
      <span className={row.mono ? 'name mono' : 'name'}>{row.name}</span>
      {/*
       * A guard's reason comes first, so the narrow list cuts the task the glyph also shows. An attention row carries its
       * whole status as a title: the pointer's tooltip, and the line a keyboard focus shows below a Drones row (review m-2).
       * A chip (`NO REPORT`) stands in the status's place.
       */}
      {row.chip !== undefined ? (
        <span className="chip neutral" data-testid="row-chip">
          {row.chip}
        </span>
      ) : (
        <span className={row.attention ? 'status attention' : 'status'} title={row.attention ? row.status : undefined}>
          {row.status}
        </span>
      )}
      {row.truth !== null && <span className="evaluator">{row.truth}</span>}
      <span className="aside" title={row.asideTitle}>
        {row.aside}
      </span>
    </button>
  );
}

/**
 * A row's mark, drawn by the map's own code: a symbol from the atlas's shapes (`SymbolGlyph`), a track's in the map's
 * age ink; or an area's outline, in the intent token at the map's widths, dashed as the map dashes a pending one.
 */
function RowMark({ icon }: { icon: RowIcon }) {
  if ('cell' in icon) return <SymbolGlyph cell={icon.cell} ink={typeof icon.ink === 'number' ? trackInk(icon.ink) : icon.ink} />;
  return (
    <svg className="swatch" width={20} height={20} viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M3 15 9 5l8 6"
        fill="none"
        stroke="currentColor"
        strokeWidth={icon.weight >= 2 ? LINE_PX.areaHighOutline : LINE_PX.areaOutline}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={icon.pending ? `${PENDING_DASH_PX.on} ${PENDING_DASH_PX.gap}` : undefined}
      />
    </svg>
  );
}
