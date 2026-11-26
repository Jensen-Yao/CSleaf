import React from 'react';
import { useStore } from '../lib/store';
import { lintText, compileHint } from '../lib/diagnostics.js';
const BOX_ONLY = new Set(['overfull', 'underfull', 'rerun', 'hyperref-token', 'hyperref-dest', 'undefined-summary']);
import { AlertIcon, WarnIcon, InfoIcon, CloseIcon, TerminalIcon, SparklesIcon, LightbulbIcon } from './Icons.jsx';
import HelpButton from './HelpButton.jsx';

/**
 * Problems panel: compile errors/warnings together with the rule checker's
 * findings for every file. Click to jump, ✨ to have the AI explain it.
 */
export default function LogPanel() {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const result = useStore(s => s.compileState.result);
  const diagnostics = useStore(s => s.diagnostics);
  const tab = useStore(s => s.logOpenTab);
  const setTab = useStore(s => s.setLogTab);
  const [filter, setFilter] = React.useState('all'); // all | error | warning
  const [showHints, setShowHints] = React.useState(false);
  const isGuest = useStore(s => s.isGuest);

  const errors = result?.log?.errors || [];
  const warnings = result?.log?.warnings || [];
  const lint = [];
  for (const [file, list] of Object.entries(diagnostics.lint)) {
    for (const m of list) lint.push({ ...m, file });
  }
  const keep = (sev, level) => filter === 'all' || (filter === 'error' ? (sev === 'error' || level === 'error') : (sev !== 'error' && level !== 'error'));
  const shownErrors = errors.filter((e) => keep(null, 'error'));
  const boxes = warnings.filter((w) => w.kind === 'overfull' || w.kind === 'underfull');
  const shownWarnings = warnings.filter((w) => !BOX_ONLY.has(w.kind) && keep(null, 'warning'));
  const showBoxes = (showHints || filter !== 'error') && boxes.length > 0 && errors.length === 0;
  const shownLint = lint.filter((m) => m.severity !== 'hint' && keep(m.severity));
  const hints = lint.filter((m) => m.severity === 'hint');
  const total = errors.length + shownWarnings.length + lint.filter((m) => m.severity !== 'hint').length;

  const jumpTo = (file, line, column) => {
    if (!file) return;
    const st = useStore.getState();
    st.openFile(file.replace(/^\.\//, ''), true).then(() => {
      if (line) setTimeout(() => window.dispatchEvent(new CustomEvent('csleaf:reveal-line', { detail: { line, column } })), 160);
    });
  };

  return (
    <>
      <div className="log-tabs">
        <button className={`log-tab ${tab === 'issues' ? 'active' : ''}`} onClick={() => setTab('issues')}>
          {tr('问题', 'Problems')}
          {total > 0 && <span className={`log-count ${errors.length ? 'err' : 'warn'}`}>{total}</span>}
        </button>
        <button className={`log-tab ${tab === 'output' ? 'active' : ''}`} onClick={() => setTab('output')}>
          <TerminalIcon width={12} height={12} /> {t('output')}
        </button>
        {tab === 'issues' && total > 0 && (
          <div className="seg-toggle" style={{ marginLeft: 8 }} onMouseDown={(e) => e.stopPropagation()}>
            {[['all', tr('全部', 'All')], ['error', tr('错误', 'Errors')], ['warning', tr('警告', 'Warnings')]].map(([k, label]) => (
              <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>
            ))}
            {hints.length > 0 && <button className={showHints ? 'on' : ''} onClick={() => setShowHints(v => !v)}>{tr('提示', 'Hints')} {hints.length}</button>}
          </div>
        )}
        {result && (
          <span className="log-count" style={{ marginLeft: 'auto' }}>
            {result.engine ? `${result.engine} · ` : ''}{(result.elapsed / 1000).toFixed(1)}s
          </span>
        )}
        <HelpButton context="diagnostics" size={13} />
        <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => useStore.getState().setLayout({ logOpen: false })}>
          <CloseIcon width={12} height={12} />
        </button>
      </div>
      <div className="log-body">
        {tab === 'issues' ? (
          total === 0 && !showHints && !showBoxes ? (
            <div className="log-empty">{result ? tr('没有错误和警告 🎉（规则检查与编译均已通过）', 'No errors or warnings 🎉 (rules and compile are clean)') : '—'}</div>
          ) : (
            <>
              {shownErrors.map((e, i) => <Issue key={`e${i}`} severity="error" Icon={AlertIcon}
                title={e.message} hint={compileHint(e.kind, tr)} loc={`${e.file || ''}${e.line ? `:${e.line}` : ''}`} page={e.page}
                onClick={() => jumpTo(e.file, e.line, e.col)}
                ai={!isGuest ? () => useStore.getState().aiExplain({ mode: 'explain-error', path: e.file, line: e.line, message: e.message }) : null} />)}
              {shownWarnings.map((w, i) => <Issue key={`w${i}`} severity="warning" Icon={WarnIcon}
                title={w.message} hint={compileHint(w.kind, tr)} loc={`${w.file || ''}${w.line ? `:${w.line}` : ''}`} page={w.page}
                onClick={() => jumpTo(w.file, w.line, w.col)}
                ai={!isGuest ? () => useStore.getState().aiExplain({ mode: 'explain-error', path: w.file, line: w.line, message: w.message }) : null} />)}
              {shownLint.map((m, i) => {
                const { text, hint } = lintText(m, tr);
                return <Issue key={`l${i}`} severity={m.severity} Icon={m.severity === 'error' ? AlertIcon : LightbulbIcon}
                  title={text} hint={hint} loc={`${m.file}:${m.line}`} tag={tr('规则', 'rule')}
                  onClick={() => jumpTo(m.file, m.line, m.col)}
                  ai={!isGuest ? () => useStore.getState().aiExplain({ mode: 'explain-lint', path: m.file, line: m.line, message: text, hint }) : null} />;
              })}
              {showBoxes && (
                <div className="issue-group-title">{tr('排版微调（内容超出边距 / 行距过松）', 'Typesetting nudge (overfull / underfull)')} · {boxes.length}</div>
              )}
              {showBoxes && boxes.map((w, i) => (
                <Issue key={`b${i}`} severity="hint" Icon={InfoIcon} title={w.message}
                  hint={tr(w.kind === 'overfull' ? '这一行的内容超出了页面右边距，PDF 中会看到文字伸出页面。' : '这一行的词间距被拉得过大（内容不足以填满一行）。', 'See the PDF near this line.')}
                  loc={`${w.file || ''}${w.line ? `:${w.line}` : ''}`} page={w.page} onClick={() => jumpTo(w.file, w.line)} />
              ))}
              {showHints && hints.map((m, i) => {
                const { text, hint } = lintText(m, tr);
                return <Issue key={`h${i}`} severity="hint" Icon={InfoIcon} title={text} hint={hint} loc={`${m.file}:${m.line}`} tag={tr('风格', 'style')} onClick={() => jumpTo(m.file, m.line, m.col)} />;
              })}
            </>
          )
        ) : (
          <div className="log-output">{result?.output || '—'}</div>
        )}
      </div>
    </>
  );
}

function Issue({ severity, Icon, title, hint, loc, page, tag, onClick, ai }) {
  const tr = useStore(s => s.tr);
  return (
    <div className={`issue-row ${severity}`} onClick={onClick}>
      <span className="icon"><Icon width={14} height={14} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="msg">{title}</div>
        {hint && <div className="hint">{hint}</div>}
        <div className="loc">
          {tag && <span className="badge" style={{ marginRight: 6 }}>{tag}</span>}
          {loc}{page ? ` · p.${page}` : ''}
        </div>
      </div>
      {ai && (
        <button className="ai-btn" title={tr('AI 解读这个问题', 'Explain with AI')} onClick={(e) => { e.stopPropagation(); ai(); }}>
          <SparklesIcon width={13} height={13} /> AI
        </button>
      )}
    </div>
  );
}
