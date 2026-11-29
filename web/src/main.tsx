import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startEarlyObservers } from './probe/observe';
import { areaLabels } from './scene/Areas';
import { flight, view } from './scene/CameraRig';
import { outlineProbe } from './scene/GroupOutlines';
import { render } from './scene/demand';
import { imageryLoader } from './scene/imagery';
import { marks } from './scene/marks';
import { sceneStats } from './scene/sceneStats';
import { ATLAS_COLS, ATLAS_SCALE, buildSymbolAtlas } from './scene/symbolAtlas';
import { useRadio } from './state/radio';
import { useStore } from './state/store';
import { figureClock } from './ui/figureClock';
import { labelPlaces, labelSwitches } from './ui/LabelLayer';
import { stageBounds } from './ui/layout';
import './ui/app.css';

// Read-only access for browser tests and debugging: the store, where each symbol is drawn, and the
// mission areas drawn (their labels, and how many are dashed as pending). And the one switch the
// readability suite turns, to measure what the label solver's cover fallback saves; and the visible
// stage, the canvas less the panels docked over it (design §3.1).
(window as unknown as { __skeinRadio: typeof useRadio }).__skeinRadio = useRadio;
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;
(window as unknown as { __skeinMarks: typeof marks }).__skeinMarks = marks;
(window as unknown as { __skeinAreas: typeof areaLabels }).__skeinAreas = areaLabels;
(window as unknown as { __skeinLabelSwitches: typeof labelSwitches }).__skeinLabelSwitches = labelSwitches;
// And, for the tests alone, every place a label could have stood in on the frame last placed and what refused each: the
// swarm gate reads it for an area the map leaves unnamed (design §9 rule 4).
(window as unknown as { __skeinLabelPlaces: typeof labelPlaces }).__skeinLabelPlaces = labelPlaces;
(window as unknown as { __skeinStage: typeof stageBounds }).__skeinStage = stageBounds;
// And what the camera shows: the canvas's footprint on the map, kept inside the context ring (design §4.4 TR6).
(window as unknown as { __skeinView: typeof view }).__skeinView = view;
// And what the scene drew last, for the tests alone: the trail segments, the footprint's loops, the pulses (M1.5b).
(window as unknown as { __skeinSceneStats: typeof sceneStats }).__skeinSceneStats = sceneStats;
// And the camera's moves (F35): the one asked for, the one running, and when the latest ended.
(window as unknown as { __skeinFlight: typeof flight }).__skeinFlight = flight;
// And the frames the canvas draws, on demand (Task 8b): how many, and how to ask for one.
(window as unknown as { __skeinRender: typeof render }).__skeinRender = render;
// Test use only (M1.5d Task 3 fix round, m-4): the Imagery loader, whose per-file bound a smoke test shortens to time out a
// stalled file without waiting `IMAGERY_FETCH_MS`.
(window as unknown as { __skeinImagery: typeof imageryLoader }).__skeinImagery = imageryLoader;
// Test use only (PR #10's CI fix): the label layer's figure clock, which a smoke test lengthens so that a drag on a runner
// drawing in software still lands faster than it, or holds so that only a landing renames a track, and whose ticks it counts.
(window as unknown as { __skeinFigureClock: typeof figureClock }).__skeinFigureClock = figureClock;
// Test use only (Task 13 review m-2): the out-of-contact outline drawn last, projected to the canvas's px, so a capture
// measures the drawn outline, never a rebuild from its constants; null before the layer mounts.
(window as unknown as { __skeinOutlines: () => ReturnType<NonNullable<typeof outlineProbe.drawn>> | null }).__skeinOutlines = () => outlineProbe.drawn?.() ?? null;
// Test use only (notes §9 item 1): the slot maps' sprite check, its module fetched on the first call. The page hands it the
// atlas builder, already in this chunk, so the module imports no three.js and three stays in the main chunk.
(window as unknown as { __skeinSlotSprites: () => Promise<ReturnType<typeof import('./scene/slotSprites').slotSprites>> }).__skeinSlotSprites = () =>
  import('./scene/slotSprites').then((m) => m.slotSprites({ build: buildSymbolAtlas, cols: ATLAS_COLS, scale: ATLAS_SCALE }));

// With `?probe`, record paints, layout shifts, long tasks and visibility from the first moment (the §8.2 probe).
startEarlyObservers(window.location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
