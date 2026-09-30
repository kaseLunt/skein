import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startEarlyObservers } from './probe/observe';
import { areaLabels } from './scene/Areas';
import { marks } from './scene/marks';
import { useStore } from './state/store';
import { labelSwitches } from './ui/LabelLayer';
import { stageBounds } from './ui/layout';
import './ui/app.css';

// Read-only access for browser tests and debugging: the store, where each symbol is drawn, and the
// mission areas drawn (their labels, and how many are dashed as pending). And the one switch the
// readability suite turns, to measure what the label solver's cover fallback saves; and the visible
// stage, the canvas less the panels docked over it (design §3.1).
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;
(window as unknown as { __skeinMarks: typeof marks }).__skeinMarks = marks;
(window as unknown as { __skeinAreas: typeof areaLabels }).__skeinAreas = areaLabels;
(window as unknown as { __skeinLabelSwitches: typeof labelSwitches }).__skeinLabelSwitches = labelSwitches;
(window as unknown as { __skeinStage: typeof stageBounds }).__skeinStage = stageBounds;

// With `?probe`, record paints, layout shifts, long tasks and visibility from the first moment (the §8.2 probe).
startEarlyObservers(window.location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
