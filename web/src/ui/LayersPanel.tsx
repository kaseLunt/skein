import { type FocusEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { useOutlineState } from '../scene/GroupOutlines';
import { imageryCaption } from '../scene/imagery';
import type { HatchDiagonal } from '../scene/radio';
import { type Basemap, useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { FOOTPRINT_OFF, GLOSSARY, GRID_OFF, type LayerToggle, type Swatch, layerGroups, toggleOff } from './layers';
import { TITLES } from './ListPanel';
import { utmFrameOf } from './mgrs';
import { SymbolGlyph, trackInk } from './SymbolGlyph';

/** A row's checkbox's name: `Show pairing line (custody)`, the row's label in sentence case after Show (an acronym kept). */
export function showName(label: string): string {
  return `Show ${/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label}`;
}

/**
 * A hatched swatch's cell and hatch, by the way its layer's hatch runs (`interferenceSegments`), north up: the frame, then
 * parallel strokes south-west to north-east, or the same strokes mirrored, north-west to south-east.
 */
const HATCH_PATHS: Readonly<Record<HatchDiagonal, string>> = {
  'sw-ne': 'M3 2H25V14H3Z M3 10L11 2 M7 14L19 2 M15 14L25 4 M23 14L25 12',
  'nw-se': 'M3 2H25V14H3Z M25 10L17 2 M21 14L9 2 M13 14L3 4 M5 14L3 12',
};

/**
 * A swatch drawn by the map's own code: a symbol from the atlas's shapes in its ink (`SymbolGlyph`, a track's age in the
 * map's two age inks), a line in its layer's style, dashed as the map dashes it, a dash without its round caps as the map's
 * dashes draw (`WideLineStyle.dash`), so the dead-reckoned tail reads dotted here as there; a hatched cell, its hatch its
 * layer's way; the context ground; the wash; a group badge's words on a label's pill.
 */
export function SwatchView({ s }: { s: Swatch }) {
  if (s.kind === 'glyph') return <SymbolGlyph cell={s.cell} ink={typeof s.ink === 'number' ? trackInk(s.ink) : s.ink} />;
  if (s.kind === 'badge')
    return (
      <span className="swatch badge" aria-hidden="true">
        {s.text}
      </span>
    );
  if (s.kind === 'hatch') return (
    <svg className="swatch" width={28} height={16} viewBox="0 0 28 16" aria-hidden="true">
      <path d={HATCH_PATHS[s.diagonal]} fill="none" stroke={s.color} strokeWidth={s.widthPx} strokeOpacity={s.opacity}/>
    </svg>
  );
  if (s.kind === 'line')
    return (
      <svg className="swatch" width={28} height={16} viewBox="0 0 28 16" aria-hidden="true">
        <line
          x1="3"
          y1="8"
          x2="25"
          y2="8"
          stroke={s.color}
          strokeOpacity={s.opacity}
          strokeWidth={s.widthPx}
          strokeLinecap={s.dash ? 'butt' : 'round'}
          strokeDasharray={s.dash ? `${s.dash.on} ${s.dash.gap}` : undefined}
        />
      </svg>
    );
  // The ground and the wash in the colors the terrain's shaders give them (`layerGroups`; `:root` holds no terrain token): the
  // context ring's lit ground; the lit ground beside the same ground under View as's freshest wash, the lighter half.
  if (s.kind === 'ground') return <span className="swatch ground" style={{ background: s.color }} aria-hidden="true" />;
  return <span className="swatch wash" style={{ background: `linear-gradient(90deg, ${s.ground} 50%, ${s.washed} 50%)` }} aria-hidden="true" />;
}

/** Whether the session's terrain has a UTM frame, so an MGRS grid to draw (E7): a synthetic test world has none. */
const hasGridOf = (session: SessionInfo | null): boolean => session !== null && utmFrameOf(session.terrain.header) !== null;

/**
 * A toggled row's checkbox (C13), controlled by the store: `toggleLayer`, or the footprint's own `toggleFootprint`. A toggle
 * that does nothing (`toggleOff`) is `aria-disabled`, keeps the focus, and a press changes nothing: the footprint's under
 * View as, where no footprint is drawn, following the card's Footprint control (SYNC B7 (2)); the MGRS grid's on a terrain
 * with no UTM frame. Its row's caption says why on screen, and is its description (`describedBy`), so a keyboard and a
 * screen reader get the reason, not a pointer alone.
 */
function RowToggle({ label, toggle, describedBy }: { label: string; toggle: LayerToggle | 'footprint'; describedBy: string }) {
  const lens = useStore((s) => s.lens);
  const hasGrid = useStore((s) => hasGridOf(s.session));
  const shown = useStore((s) => (toggle === 'footprint' ? s.showFootprint : s.layers[toggle]));
  const off = toggleOff(toggle, lens, hasGrid);
  return (
    <input
      type="checkbox"
      aria-label={showName(label)}
      checked={shown}
      aria-disabled={off || undefined}
      aria-describedby={off ? describedBy : undefined}
      title={off ? (toggle === 'grid' ? GRID_OFF : FOOTPRINT_OFF) : undefined}
      onChange={() => {
        const s = useStore.getState();
        if (toggleOff(toggle, s.lens, hasGridOf(s.session))) return;
        if (toggle === 'footprint') s.toggleFootprint();
        else s.toggleLayer(toggle);
      }}
    />
  );
}

/** The Basemap control's two choices, in its order: the default first. */
const BASEMAPS: readonly [Basemap, string][] = [
  ['relief', 'Relief'],
  ['imagery', 'Imagery'],
];

/**
 * The Basemap row's control (design §4.11; `B`): Relief or Imagery, a pair of pressed buttons in the segmented style, where a
 * toggled row has its checkbox. It shows the basemap asked for (`basemap`), so Imagery stays pressed while its drape loads,
 * the row's caption saying so; a failed load returns it to Relief. Described by that caption, as a checkbox is by its reason.
 */
function BasemapControl({ describedBy }: { describedBy: string }) {
  const basemap = useStore((s) => s.basemap);
  return (
    <div className="segmented basemap-switch" role="group" aria-label="Basemap" aria-describedby={describedBy}>
      {BASEMAPS.map(([b, name]) => (
        <button key={b} type="button" aria-pressed={basemap === b} onClick={() => useStore.getState().setBasemap(b)}>
          {name}
        </button>
      ))}
    </div>
  );
}

/**
 * The Layers panel (design §4.11, F31), the legend: its head, then the groups the lens shows (`layerGroups`), each under its
 * sticky head, a row each mark the map draws (its swatch, drawn by the map's own code, its 2525 name and a caption), a
 * checkbox where hiding is safe (the Basemap row's Relief or Imagery control in its place), and the group's foot: Basemap's
 * the data's sources, Picture's the simulation note (OD23).
 * The panel's foot is the glossary, `[data-glossary]`: its fixed examples are legend text, not a track's number, so the
 * page-wide View-as check leaves it out by that selector (the Lenses constraint). The operator's in every lens. The focus
 * never falls to the page (design §10.1): a checkbox a lens takes away (Truth's error lines) hands it to the heading.
 */
export function LayersPanel() {
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  // The Basemap row's caption as the drape stands: what Imagery is, what its load is doing, or its date once loaded (E4).
  const drape = useStore((s) => imageryCaption(s.imagery, s.imageryState));
  // A terrain with no UTM frame has no grid: the grid's row says so in its caption's place (E7).
  const hasGrid = useStore((s) => hasGridOf(s.session));
  // Where the out-of-contact outline is drawn now, by its layer's own gate: the group's row says so (Task 16).
  const outlines = useOutlineState();
  // The Comms layer: in Truth, while on, the measured region is not drawn, and its row says so.
  const comms = useStore((s) => s.layers.comms);
  const groups = layerGroups({ lens, viewDrone, outlines, comms });
  const head = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // The control in the panel that holds the focus, while it does.
  const focused = useRef<HTMLElement | null>(null);
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    focused.current = e.target as HTMLElement;
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    // Moved elsewhere on purpose: forgotten. To nothing, it may be a control removed under it: the commit below decides.
    if (e.relatedTarget !== null && !body.current?.contains(e.relatedTarget as Node)) focused.current = null;
  };
  // A press outside the panel (the map, which takes no focus) ends the memory before the focus moves, as the lists do.
  useEffect(() => {
    const press = (e: PointerEvent) => {
      if (focused.current !== null && !(e.target instanceof Node && body.current?.contains(e.target))) focused.current = null;
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, []);
  // After each commit: a focused checkbox the lens removed, its focus fallen to the page, hands it to the heading.
  useLayoutEffect(() => {
    const el = focused.current;
    if (el === null || el.isConnected) return;
    focused.current = null;
    if (document.activeElement === null || document.activeElement === document.body) head.current?.focus();
  });
  return (
    <section className="list-slot layers-panel" data-testid="layers-panel" data-lens={lens} aria-label={TITLES.layers}>
      <div className="list-head">
        <h2 ref={head} tabIndex={-1}>
          {TITLES.layers}
        </h2>
      </div>
      <div ref={body} className="list-body" onFocus={onFocus} onBlur={onBlur}>
        {groups.map((g) => (
          <section key={g.id} className="list-group layer-group" data-group={g.id} aria-labelledby={`layer-group-${g.id}`}>
            <h3 id={`layer-group-${g.id}`}>{g.title}</h3>
            <ul className="layer-rows">
              {g.rows.map((r) => {
                const caption = r.toggle === 'basemap' ? drape : r.toggle === 'grid' && !hasGrid ? GRID_OFF : r.caption;
                return (
                  <li key={r.id} className="layer-row" data-row={r.id}>
                    <SwatchView s={r.swatch} />
                    <span className="layer-text">
                      <span className="layer-label">{r.label}</span>
                      {caption && (
                        <span className="layer-caption" id={`layer-caption-${r.id}`}>
                          {caption}
                        </span>
                      )}
                    </span>
                    {r.toggle === 'basemap' ? (
                      <BasemapControl describedBy={`layer-caption-${r.id}`} />
                    ) : (
                      r.toggle !== null && <RowToggle label={r.label} toggle={r.toggle} describedBy={`layer-caption-${r.id}`} />
                    )}
                  </li>
                );
              })}
            </ul>
            {g.foot && <p className="layer-foot">{g.foot}</p>}
          </section>
        ))}
        <section className="list-group layer-group" data-group="glossary" aria-labelledby="layer-group-glossary">
          <h3 id="layer-group-glossary">Glossary</h3>
          {/* Set in Plex Sans: σ and χ are in its Greek subset, and the shipped Mono covers Latin-1 alone (`fontCoverage.test.ts`). */}
          <dl className="glossary" data-glossary>
            {GLOSSARY.map(([term, what]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </section>
  );
}
