import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './state/store';
import './ui/app.css';

// Read-only access for browser tests and debugging.
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
