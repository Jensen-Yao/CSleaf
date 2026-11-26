import React, { useEffect } from 'react';
import { useStore } from './lib/store';
import { live } from './lib/live.js';
import HomePage from './components/HomePage.jsx';
import Workspace from './components/Workspace.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import ShortcutsModal from './components/ShortcutsModal.jsx';
import StatsModal from './components/StatsModal.jsx';
import SearchModal from './components/SearchModal.jsx';
import HelpCenter from './components/HelpCenter.jsx';
import DialogHost from './components/DialogHost.jsx';
import JoinPage, { EndedPage } from './components/JoinPage.jsx';
import { CheckIcon, AlertIcon, WarnIcon } from './components/Icons.jsx';

export default function App() {
  const view = useStore(s => s.view);
  const theme = useStore(s => s.theme);
  const toasts = useStore(s => s.toasts);

  useEffect(() => {
    // F1 opens the Help Center from anywhere. Monaco swallows keydown inside the editor,
    // so listen in the capture phase — before the editor sees it — and claim the key for
    // ourselves (the browser's own F1 page is not useful here).
    const onKey = (e) => {
      if (e.key !== 'F1' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      const s = useStore.getState();
      if (s.modal === 'help') s.closeModal(); else s.openHelp(s.help.page);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    // a share link (#/s/<token>) leads straight to the join page
    if (/^#\/s\/[A-Za-z0-9_-]+/.test(location.hash)) { useStore.setState({ view: 'join' }); return; }
    useStore.getState().initLive();
    live.connect();
    useStore.getState().loadSystem();
    useStore.getState().loadAiConfig();
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  return (
    <>
      {view === 'home' && <HomePage />}
      {view === 'project' && <Workspace />}
      {view === 'join' && <JoinPage />}
      {view === 'ended' && <EndedPage />}
      <GlobalModals />
      <DialogHost />
      <div className="toasts">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === 'success' ? <CheckIcon width={14} height={14} color="var(--accent)" />
              : t.kind === 'error' ? <AlertIcon width={14} height={14} color="var(--danger)" />
              : t.kind === 'warn' ? <WarnIcon width={14} height={14} color="var(--warn)" />
              : null}
            {t.message}
          </div>
        ))}
      </div>
    </>
  );
}

function GlobalModals() {
  const modal = useStore(s => s.modal);
  const closeModal = useStore(s => s.closeModal);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal]);

  return (
    <>
      {modal === 'settings' && <SettingsModal />}
      {modal === 'palette' && <CommandPalette mode="commands" />}
      {modal === 'quickopen' && <CommandPalette mode="files" />}
      {modal === 'shortcuts' && <ShortcutsModal />}
      {modal === 'stats' && <StatsModal />}
      {modal === 'search' && <SearchModal />}
      {modal === 'help' && <HelpCenter />}
    </>
  );
}
