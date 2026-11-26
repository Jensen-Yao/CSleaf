import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { useStore } from './lib/store';
import './styles/global.css';

document.documentElement.dataset.theme = useStore.getState().theme;

// Monaco reports cancelled background work (closing a diff, moving the cursor) as unhandled
// "Canceled" rejections; they are harmless noise, so keep them out of the console.
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && e.reason.name === 'Canceled') e.preventDefault();
});

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// debugging handle (also handy for power users)
window.__csleaf = { store: useStore };
