import React, { useEffect, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { registerLatex } from '../lib/latex/language.js';
import { languageOf } from './EditorPane.jsx';
import { HistoryIcon, RotateIcon, CloseIcon, ColumnsIcon } from './Icons.jsx';
import HelpButton from './HelpButton.jsx';

const REASONS = {
  manual: ['手动编译', 'manual compile'], auto: ['自动编译', 'auto compile'], 'before-restore': ['恢复前备份', 'before restore'],
  restore: ['恢复', 'restore'], snapshot: ['手动保存', 'saved'],
};

/** Version history sidebar tab: snapshots, side-by-side diff, restore. */
export default function HistoryPanel() {
  const tr = useStore(s => s.tr);
  const lang = useStore(s => s.lang);
  const history = useStore(s => s.history);
  const isGuest = useStore(s => s.isGuest);
  const [diff, setDiff] = useState(null); // { ts, path }
  const [busy, setBusy] = useState(0);

  useEffect(() => { useStore.getState().loadHistory(); }, []);

  const restore = async (snap) => {
    const st = useStore.getState();
    st.openDialog({
      kind: 'confirm', title: tr('恢复到此版本', 'Restore this version'), danger: true,
      message: tr(`把项目文件恢复到「${fmt(snap.ts, lang)}」的状态？当前状态会先自动备份，可以随时再恢复回来。`,
        `Restore the project to ${fmt(snap.ts, lang)}? The current state is saved first, so you can come back.`),
      okText: tr('恢复', 'Restore'),
      onOk: async () => {
        setBusy(snap.ts);
        try {
          await st.restoreSnapshot(snap.ts, null);
          await st.reloadOpenFiles();
          st.refreshTree();
          st.compile(true);
        } catch (e) { st.toast(e.message, 'error'); }
        setBusy(0);
      },
    });
  };

  return (
    <div className="history-panel">
      <div className="history-top">
        <span className="panel-hint">{tr('每次编译前自动保存快照（内容有变化时）', 'A snapshot is taken before each compile when something changed')}</span>
        {!isGuest && (
          <button className="btn small" onClick={() => useStore.getState().takeSnapshot('snapshot')}>
            <HistoryIcon width={12} height={12} /> {tr('立即保存快照', 'Save snapshot')}
          </button>
        )}
      </div>
      {history.length === 0 && <div className="panel-empty">{tr('还没有快照。编译一次项目即可创建第一个。', 'No snapshots yet — compile the project to create the first one.')}<div style={{ marginTop: 8 }}><HelpButton context="history" size={13} /></div></div>}
      {history.map((snap) => (
        <div key={snap.ts} className="snap-card">
          <div className="snap-row">
            <span className="snap-time" title={new Date(snap.ts).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en')}>{fmt(snap.ts, lang)}</span>
            <span className="badge">{tr(...(REASONS[snap.reason] || REASONS.manual))}</span>
            {snap.ok === false && <span className="badge red">{tr('编译失败', 'failed')}</span>}
          </div>
          <div className="snap-meta">
            {tr('字数', 'words')} {snap.words?.toLocaleString()} · {snap.files} {tr('个文件', 'files')}{snap.engine ? ` · ${snap.engine}` : ''}
          </div>
          <div className="snap-actions">
            <button className="btn small" onClick={() => setDiff({ ts: snap.ts, path: null })}><ColumnsIcon width={12} height={12} /> {tr('对比', 'Compare')}</button>
            {!isGuest && (
              <button className="btn small" disabled={busy === snap.ts} onClick={() => restore(snap)}>
                <RotateIcon width={12} height={12} /> {busy === snap.ts ? tr('恢复中…', 'Restoring…') : tr('恢复', 'Restore')}
              </button>
            )}
          </div>
        </div>
      ))}
      {diff && <DiffModal ts={diff.ts} path={diff.path} onClose={() => { setDiff(null); setTimeout(disposeDiffModels, 50); }} />}
    </div>
  );
}

function fmt(ts, lang) {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return lang === 'zh' ? '刚刚' : 'just now';
  if (m < 60) return lang === 'zh' ? `${m} 分钟前` : `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return lang === 'zh' ? `${h} 小时前` : `${h}h ago`;
  const day = Math.floor(h / 24);
  if (day < 7) return lang === 'zh' ? `${day} 天前` : `${day}d ago`;
  return new Date(ts).toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en', { month: 'short', day: 'numeric' });
}

const DIFF_SCHEME = 'csleaf-diff:';
/** Models outlive the diff editor (it must be disposed first); drop them afterwards. */
function disposeDiffModels() {
  for (const m of monaco.editor.getModels()) if (m.uri.toString().startsWith(DIFF_SCHEME)) m.dispose();
}

/** Side-by-side diff: snapshot (left) vs the file on disk now (right). */
function DiffModal({ ts, path, onClose }) {
  const tr = useStore(s => s.tr);
  const theme = useStore(s => s.theme);
  const project = useStore(s => s.project);
  const [files, setFiles] = useState(null);
  const [current, setCurrent] = useState(path);
  const [original, setOriginal] = useState('');
  const [modified, setModified] = useState('');

  useEffect(() => { registerLatex(monaco); }, []);
  useEffect(() => { api.historyFiles(project.id, ts).then(setFiles).catch(() => setFiles([])); }, [project.id, ts]);
  useEffect(() => {
    if (!files) return;
    const pick = current && files.includes(current) ? current : (files.find((f) => f === project.mainFile) || files[0]);
    setCurrent(pick);
    if (!pick) { setOriginal(''); setModified(''); return; }
    let alive = true;
    (async () => {
      const [a, b] = await Promise.all([api.historyFile(project.id, ts, pick), api.readFile(project.id, pick)]);
      if (!alive) return;
      setOriginal(a.content ?? '');
      setModified(b.binary ? '' : b.content ?? '');
    })();
    return () => { alive = false; };
  }, [files, project.id, ts, current]);

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal diff-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{tr('版本对比', 'Compare versions')} <span className="badge">{fmt(ts, useStore.getState().lang)}</span></h3>
          <select value={current || ''} onChange={(e) => setCurrent(e.target.value)} style={{ maxWidth: 260 }}>
            {(files || []).map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <button className="icon-btn" onClick={onClose}><CloseIcon width={13} height={13} /></button>
        </div>
        <div className="diff-labels">
          <span>← {tr('快照', 'snapshot')}</span><span>{tr('当前', 'now')} →</span>
        </div>
        <div className="diff-host">
          {current ? (
            <DiffEditor original={original} modified={modified} language={languageOf(current)} theme={theme === 'dark' ? 'csleaf-dark' : 'csleaf-light'}
              originalModelPath={`csleaf-diff://${ts}/original/${current}`} modifiedModelPath={`csleaf-diff://now/${current}`}
              keepCurrentOriginalModel keepCurrentModifiedModel
              options={{ readOnly: true, renderSideBySide: true, automaticLayout: true, minimap: { enabled: false }, fontSize: 12.5, lineNumbers: 'on' }} />
          ) : <div className="panel-empty">{tr('此快照没有可对比的文件', 'Nothing to compare')}</div>}
        </div>
      </div>
    </div>
  );
}
