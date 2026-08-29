import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

// App has its own boundary around the screen area, which keeps the menu usable.
// This one is the backstop for the rare fault in the menu itself, where there
// is nothing left to navigate with and reloading is the only way on.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
