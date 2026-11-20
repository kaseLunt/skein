import { type KeyboardEvent, useEffect, useRef } from 'react';
import { SOURCE_URL } from './links';
import { useGuide } from './state';
import { stepUrl } from './url';

/*
 * About (docs/specs/2026-11-20-guide-and-tour.md): what the model is, what is simulated and what is not, the limits, the
 * content boundary, the data and font credits, and the links. Every figure is a committed measurement, named beside it
 * here; nothing claims what is not built.
 */

/** What the model simulates, in a newcomer's words. */
const SIMULATED: readonly [string, string][] = [
  // docs/study/m1a-sense-and-track.md §4: line of sight over the terrain, range 1,500 m, positions only, no identity.
  ['Sensing', 'Each drone has a simple camera model. It sees a vehicle only with a clear line of sight over the terrain and within 1,500 m, less reliably with distance. It gets a position with some error, never an identity.'],
  ['Tracking', 'Each drone estimates where every vehicle it has seen is and how fast it moves, and shares that twice a second; whoever hears it merges it with what they know. The ground station does the same from the reports that reach it. That is the operator’s picture.'],
  // docs/study/m1b-search-and-custody.md §4–§5: 1 Hz rounds, a forecast 20 s ahead along the roads, make-before-break.
  ['Coordination', 'There is no central controller. Once a second the drones bid for each vehicle, looking 20 s ahead along the roads and over the terrain. A drone about to lose sight is outbid first, and keeps watching until its successor reports.'],
  ['Communications', 'Radio links are worked out from the distance and the terrain between two antennas. A scenario can script a source of interference, a break in the network or a raised antenna mast. A drone that hears nothing carries on with the instructions it last received.'],
  ['Supervision', 'The operator can draw priority watch areas and mark a track high priority. Every drone’s card says what it is doing, why, and what else it weighed. Three views: the operator’s picture, Truth (the simulator’s own state, for checking) and View as one drone.'],
];

/** The limits (docs/releases/m2b-jamming.md "Limits", m2a-radio-engine.md and m2a-ui.md "Honest limits"). */
const LIMITS: readonly string[] = [
  // tools/parity/parity.sh: native and WebAssembly digests agree on 10 of 10 cases.
  'It is a model, not a prediction. The software is checked against itself: the same run gives the same result natively and in the browser, on 10 of 10 test cases. It has not been compared with real radios or field data.',
  'The radio model is simple: loss over distance and over one terrain edge, with no fading and no limit on how much a link can carry.',
  'The tracker can merge or swap two vehicles that pass close together, and is overconfident while a vehicle turns.',
  'The measured interference region shows where radios suffer. It never locates the source.',
  'Not built yet: a drone climbing to relay for others, and sending the operator’s instructions again after a break heals.',
  // docs/perf/m2b/scale-200.json: 18.906 ms a tick at 200 drones, against the 3 ms budget.
  'The scenes here fly 50 drones or fewer. At 200, one step of the simulation takes 18.9 ms against a budget of 3 ms; larger teams are future work.',
];

/** The data and the type the app shows (scenarios/tiles/valley-of-fire/tile.json `provenance`; web/src/fonts/README.md). */
const CREDITS: readonly string[] = [
  'Terrain: USGS 3DEP elevation, 1/3 arc-second, public domain. The place is Valley of Fire, Nevada.',
  'Roads: US Census TIGER/Line, public domain.',
  'Imagery (the B key): USDA NAIP, 2022, public domain, shown in gray.',
  'Type: IBM Plex Sans and IBM Plex Mono, © IBM Corp., under the SIL Open Font License 1.1.',
  'Map symbols follow the frame shapes of MIL-STD-2525D.',
];

/** The controls Tab moves through inside the dialog. */
const TABBABLE = 'button, a[href]';

/**
 * About, a modal dialog as the keys list is: the focus moves into it as it opens, Tab stays inside it, and the focus
 * goes back where it was when it closes, by Esc (`keys.ts`), its Close button or a press outside it. While it is open no
 * other key acts (`shortcutFor`).
 */
export function About() {
  const dialog = useRef<HTMLDivElement>(null);
  const close = () => useGuide.getState().setAbout(false);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);
  // Tab and Shift+Tab go round the dialog's own controls, never out to the page behind it.
  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
  };
  return (
    <>
      <div className="about-scrim" data-testid="about-scrim" onClick={close} />
      <div ref={dialog} className="about" role="dialog" aria-modal="true" aria-labelledby="about-title" data-testid="about" tabIndex={-1} onKeyDown={trapTab}>
        <div className="about-head">
          <h2 id="about-title">About Skein</h2>
          <button type="button" data-testid="about-close" onClick={close}>
            Close
          </button>
        </div>
        <p>
          Skein is a simulation of a team of small drones that searches about 10 by 10 km of desert for vehicles and keeps the ones it finds in view, together with the console one person would use to supervise it. It is a
          software project about how such a team can share the work with no central controller and still explain every choice. Nothing in it is real: no aircraft, no vehicles, no live or recorded feeds.
        </p>
        <h3>What is simulated</h3>
        <dl>
          {SIMULATED.map(([term, words]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{words}</dd>
            </div>
          ))}
        </dl>
        <h3>What it is not, and its limits</h3>
        <ul>
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <h3>What it covers</h3>
        <p>Skein covers sensing, tracking, communications, coordination and human supervision, and nothing else. The vehicles are of unknown affiliation: the team finds them and keeps them in view, and that is all it does.</p>
        <h3>Data and credits</h3>
        <ul>
          {CREDITS.map((c) => (
            <li key={c}>{c}</li>
          ))}
          <li>The green banner at the top and bottom is a convention of consoles like this one, not a status: this is an independent project on public data.</li>
        </ul>
        <h3>Links</h3>
        <ul className="about-links">
          <li>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">
              Source code
            </a>
          </li>
          <li>
            <a href={stepUrl(1, window.location)}>Take the tour</a>
          </li>
        </ul>
        <p className="muted">Esc closes this</p>
      </div>
    </>
  );
}
