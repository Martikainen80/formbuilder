import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { AppErrorBoundary, tryOneTimeChunkReload } from './components/AppErrorBoundary';

// Automatically recover when Vite's module preload hits an outdated chunk hash after a deploy
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  tryOneTimeChunkReload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
