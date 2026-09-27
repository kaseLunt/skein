import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { areaLabels } from './scene/Areas';
import { marks } from './scene/marks';
import { useStore } from './state/store';
import './ui/app.css';

// Read-only access for browser tests and debugging: the store, where each symbol is drawn, and the
// mission areas drawn (their labels, and how many are dashed as pending).
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;
(window as unknown as { __skeinMarks: typeof marks }).__skeinMarks = marks;
(window as unknown as { __skeinAreas: typeof areaLabels }).__skeinAreas = areaLabels;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
