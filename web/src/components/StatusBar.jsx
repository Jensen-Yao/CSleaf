import React from 'react';
import { useStore } from '../lib/store';

export default function StatusBar() {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const texInfo = useStore(s => s.texInfo);
  const cursor = useStore(s => s.cursor);
  const wordCount = useStore(s => s.wordCount);
  const lang = useStore(s => s.lang);
  const project = useStore(s => s.project);
  const serverSettings = useStore(s => s.serverSettings);
  const compileState = useStore(s => s.compileState);
  const reDetectTex = useStore(s => s.reDetectTex);
  const loadSystem = useStore(s => s.loadSystem);
  const openModal = useStore(s => s.openModal);
  const openSettings = useStore(s => s.openSettings);
  const collab = useStore(s => s.collab);
  const isGuest = useStore(s => s.isGuest);
  const issues = useStore(s => {
    let n = 0;
    for (const arr of Object.values(s.diagnostics.lint)) n += arr.filter((m) => m.severity !== 'hint').length;
    return n + (s.compileState.result?.log?.errors?.length || 0);
  });

  async function toggleAutoCompile() {
    const next = !serverSettings.autoCompile;
    useStore.setState({ serverSettings: { ...serverSettings, autoCompile: next } });
    if (!isGuest) { try { await useStore.getState().saveServerSettings({ autoCompile: next }); } catch { /* ignore */ } }
  }

  if (!project) return null;

  return (
    <div className="statusbar">
      <span
        className={`item clickable ${texInfo?.available ? 'green' : ''}`}
        title={texInfo?.version || t('noTexHint')}
        onClick={async () => { if (isGuest) { openSettings('editor'); return; } await reDetectTex(); loadSystem(); }}>
        {texInfo?.available ? `● ${texInfo.distro}` : `○ ${t('noTex')}`}
      </span>
      {compileState.result?.engine && <span className="item" title={tr('本次编译使用的引擎', 'engine used for the last compile')}>{compileState.result.engine}</span>}
      <span className="item">{project.compiler} · {project.mainFile}</span>
      <span className="spacer" />
      {collab.active && (
        <span className={`item ${collab.status}`} title={tr('协作连接状态', 'collaboration link')}>
          <span className="dot-state" /> {isGuest ? tr('协作', 'collab') : tr('局域网协作', 'LAN sharing')} · {collab.users.length} {tr('人', 'online')}
        </span>
      )}
      {compileState.running && <span className="item pulse green">● {compileState.message || t('compiling')}…</span>}
      <span className={`item clickable ${issues ? 'has-issues' : ''}`} onClick={() => useStore.getState().setLayout({ logOpen: true })} title={tr('问题', 'Problems')}>
        {issues ? `⚠ ${issues}` : '✓'}
      </span>
      <span className="item clickable" onClick={toggleAutoCompile} title={t('autoCompile')}>
        ⟳ {serverSettings.autoCompile ? 'ON' : 'OFF'}
      </span>
      <span className="item" onClick={() => openModal('shortcuts')} style={{ cursor: 'pointer' }}>
        Ln {cursor.line}, Col {cursor.col}
      </span>
      <span className="item clickable" onClick={() => openModal('stats')} title={t('statsTitle')}>
        {t('wordCount')} {lang === 'zh'
          ? `${wordCount.cjk + wordCount.words}`
          : wordCount.cjk ? `${wordCount.cjk} CJK · ${wordCount.words} words` : `${wordCount.words}`}
      </span>
    </div>
  );
}
