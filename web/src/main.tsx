import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';
import '@fontsource/saira-extra-condensed/600.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Lets the app open without internet. Not while developing, where old copies of
// files would only confuse us.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((error) => console.error('No offline copy:', error));
}
