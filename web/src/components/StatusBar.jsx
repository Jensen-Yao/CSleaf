import React from 'react';
import { useStore } from '../lib/store';
import { problemCount } from '../lib/diagnostics.js';
import { AlertIcon, CheckIcon, FileIcon, RefreshIcon } from './Icons.jsx';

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
  const issues = useStore(problemCount);
  const saving = useStore(s => s.savingFiles.length > 0);
  const dirty = useStore(s => s.tabs.some(tab => tab.dirty));
  const saveError = useStore(s => s.saveError);
  const saveAll = useStore(s => s.saveAll);

  async function toggleAutoCompile() {
    const next = !serverSettings.autoCompile;
    useStore.setState({ serverSettings: { ...serverSettings, autoCompile: next } });
    if (!isGuest) { try { await useStore.getState().saveServerSettings({ autoCompile: next }); } catch { /* ignore */ } }
  }

  if (!project) return null;

  const result = compileState.result;
  const transientBuild = compileState.phase === 'cancelled' || compileState.phase === 'save-failed';
  const saveLabel = saveError ? tr('重试保存', 'Retry save') : saving ? tr('正在保存', 'Saving') : dirty ? tr('有未保存的修改', 'Unsaved changes') : tr('已保存', 'Saved');
  const SaveIcon = saveError ? AlertIcon : saving ? RefreshIcon : dirty ? FileIcon : CheckIcon;

  return (
    <div className="statusbar">
      <button
        className={`item clickable status-detail ${texInfo?.available ? 'green' : ''}`}
        title={texInfo?.version || t('noTexHint')}
        onClick={async () => { if (isGuest) { openSettings('editor'); return; } await reDetectTex(); loadSystem(); }}>
        {texInfo?.available ? `● ${texInfo.distro}` : `○ ${t('noTex')}`}
      </button>
      {result?.engine && <span className="item status-detail" title={tr('本次编译使用的引擎', 'engine used for the last compile')}>{result.engine}</span>}
      <span className="item status-file status-detail" title={`${project.compiler} · ${project.mainFile}`}>{project.compiler} · {project.mainFile}</span>
      {!collab.active && (
        <button className={`item clickable save-status ${saveError ? 'has-issues' : ''}`} disabled={saving || (!dirty && !saveError)}
          title={saveError || saveLabel} aria-label={saveLabel} onClick={() => saveAll()}>
          <SaveIcon width={12} height={12} /><span role="status" className={saveError || dirty ? '' : 'status-detail'}>{saveLabel}</span>
        </button>
      )}
      <span className="spacer" />
      {collab.active && (
        <span className={`item status-detail ${collab.status}`} title={tr('协作连接状态', 'collaboration link')}>
          <span className="dot-state" /> {isGuest ? tr('协作', 'collab') : tr('局域网协作', 'LAN sharing')} · {collab.users.length} {tr('人', 'online')}
        </span>
      )}
      {compileState.running && <span className="item pulse green status-build" role="status">● {compileState.message || t('compiling')}…</span>}
      {transientBuild && !compileState.running && <span className="item status-build" role="status" title={compileState.message}>{compileState.phase === 'save-failed' ? tr('保存后再编译', 'Save before compiling') : compileState.message}</span>}
      {!transientBuild && !compileState.running && result && (
        <span className={`item compile-time status-build ${result.skipped ? 'skipped' : ''} ${result.ok ? '' : 'has-issues'}`} role="status" title={compileTimeTitle(result, tr)}>
          {compileTimeLabel(result, tr)}
        </span>
      )}
      <button className={`item clickable ${issues ? 'has-issues' : ''}`} onClick={() => useStore.getState().togglePanel('log')}
        aria-label={tr(`问题（${issues}）`, `Problems (${issues})`)} title={tr('问题', 'Problems')}>
        {issues ? `⚠ ${issues}` : '✓'}
      </button>
      <button className="item clickable status-detail" onClick={toggleAutoCompile} title={t('autoCompile')} aria-label={t('autoCompile')} aria-pressed={serverSettings.autoCompile}>
        ⟳ {serverSettings.autoCompile ? 'ON' : 'OFF'}
      </button>
      <button className="item clickable status-detail" title={t('shortcuts')} onClick={() => openModal('shortcuts')}>
        Ln {cursor.line}, Col {cursor.col}
      </button>
      <button className="item clickable" onClick={() => openModal('stats')} title={t('statsTitle')}>
        {t('wordCount')} {lang === 'zh'
          ? `${wordCount.cjk + wordCount.words}`
          : wordCount.cjk ? `${wordCount.cjk} CJK · ${wordCount.words} words` : `${wordCount.words}`}
      </button>
    </div>
  );
}

/** "1.2s" for a build; "up to date" when the compile was skipped because nothing changed. */
function compileTimeLabel(result, tr) {
  if (result.skipped) return tr('已是最新', 'up to date');
  if (result.timedOut) return tr('超时', 'timed out');
  if (!result.ok) return tr('编译失败', 'Compile failed');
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
  const parts = result.message ? [result.message] : [];
  if (Number.isFinite(result.elapsed)) parts.push(tr(`编译耗时 ${(result.elapsed / 1000).toFixed(2)} 秒`, `compiled in ${(result.elapsed / 1000).toFixed(2)} s`));
  if (steps.length) parts.push(tr(`运行步骤：${steps.join(' → ')}`, `steps: ${steps.join(' → ')}`));
  if (result.timedOut) parts.push(tr('编译超时，已中断', 'timed out and was stopped'));
  return parts.join('\n');
}
