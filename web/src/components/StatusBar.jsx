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

  const result = compileState.result;

  return (
    <div className="statusbar">
      <span
        className={`item clickable ${texInfo?.available ? 'green' : ''}`}
        title={texInfo?.version || t('noTexHint')}
        onClick={async () => { if (isGuest) { openSettings('editor'); return; } await reDetectTex(); loadSystem(); }}>
        {texInfo?.available ? `● ${texInfo.distro}` : `○ ${t('noTex')}`}
      </span>
      {result?.engine && <span className="item" title={tr('本次编译使用的引擎', 'engine used for the last compile')}>{result.engine}</span>}
      <span className="item">{project.compiler} · {project.mainFile}</span>
      <span className="spacer" />
      {collab.active && (
        <span className={`item ${collab.status}`} title={tr('协作连接状态', 'collaboration link')}>
          <span className="dot-state" /> {isGuest ? tr('协作', 'collab') : tr('局域网协作', 'LAN sharing')} · {collab.users.length} {tr('人', 'online')}
        </span>
      )}
      {compileState.running && <span className="item pulse green">● {compileState.message || t('compiling')}…</span>}
      {!compileState.running && result && (
        <span className={`item compile-time ${result.skipped ? 'skipped' : ''}`} title={compileTimeTitle(result, tr)}>
          {compileTimeLabel(result, tr)}
        </span>
      )}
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

/** "1.2s" for a build; "up to date" when the compile was skipped because nothing changed. */
function compileTimeLabel(result, tr) {
  if (result.skipped) return tr('已是最新', 'up to date');
  if (result.timedOut) return tr('超时', 'timed out');
  const ms = result.elapsed || 0;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function compileTimeTitle(result, tr) {
  if (result.skipped) {
    return tr('源文件自上次编译后没有变化，已跳过编译。按 Ctrl+Shift+Enter 可强制重新编译。',
      'The sources have not changed since the last compile, so it was skipped. Press Ctrl+Shift+Enter to rebuild.');
  }
  const steps = (result.passes || []).map((p) => {
    const m = /^tex(\d+)$/.exec(p);
    if (m) return tr(`第 ${m[1]} 轮`, `pass ${m[1]}`);
    return p === 'max-passes' ? tr('达到最大轮数', 'pass limit reached') : p;
  });
  const parts = [tr(`编译耗时 ${(result.elapsed / 1000).toFixed(2)} 秒`, `compiled in ${(result.elapsed / 1000).toFixed(2)} s`)];
  if (steps.length) parts.push(tr(`运行步骤：${steps.join(' → ')}`, `steps: ${steps.join(' → ')}`));
  if (result.timedOut) parts.push(tr('编译超时，已中断', 'timed out and was stopped'));
  return parts.join('\n');
}
