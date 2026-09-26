import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { marks } from './scene/marks';
import { useStore } from './state/store';
import './ui/app.css';

// Read-only access for browser tests and debugging: the store, and where each symbol is drawn.
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;
(window as unknown as { __skeinMarks: typeof marks }).__skeinMarks = marks;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
