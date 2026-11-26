import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { pathOfModel } from '../lib/markers.js';
import { SparklesIcon, CopyIcon, CheckIcon, WrenchIcon, CloseIcon } from './Icons.jsx';
import HelpButton from './HelpButton.jsx';

/** AI assistant sidebar tab: explains problems, polishes / translates selections, answers questions. */
export default function AiPanel() {
  const lang = useStore(s => s.lang);
  const config = useStore(s => s.ai.config);
  const task = useStore(s => s.ai.task);
  const activePath = useStore(s => s.activePath);
  const isGuest = useStore(s => s.isGuest);
  const tr = (zh, en) => (lang === 'zh' ? zh : en);
  const [question, setQuestion] = useState('');
  const [html, setHtml] = useState('');
  const bodyRef = useRef(null);
  const askRef = useRef(null);
  const aiFocus = useStore(s => s.aiFocus);
  useEffect(() => { if (aiFocus) { askRef.current?.focus(); } }, [aiFocus]);

  useEffect(() => { if (!isGuest && !config) useStore.getState().loadAiConfig(); }, [isGuest, config]);

  // render the answer as markdown (lazy-loaded renderer)
  useEffect(() => {
    if (!task?.text) { setHtml(''); return; }
    let alive = true;
    const timer = setTimeout(() => {
      import('../lib/markdown.js').then((m) => { if (alive) setHtml(m.renderMarkdown(task.text)); }).catch(() => { if (alive) setHtml(`<pre>${task.text}</pre>`); });
    }, 90);
    return () => { alive = false; clearTimeout(timer); };
  }, [task?.text, task?.id]);

  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, [task?.text]);

  if (isGuest) {
    return <div className="panel-empty">{tr('AI 助手仅项目主机可用', 'The AI assistant is only available to the project owner')}</div>;
  }
  if (!config) return <div className="panel-empty">…</div>;
  if (!config.enabled) {
    return (
      <div className="ai-setup">
        <div className="ai-setup-ico"><SparklesIcon width={22} height={22} /></div>
        <div className="ai-setup-title">{tr('连接你的 AI，让排错更轻松', 'Connect an AI to make debugging easier')}</div>
        <p>{tr('配置一次 API Key 后，可以一键解释编译错误、给出修复方法、润色和翻译选中的段落。', 'After adding an API key you can explain compile errors, get fixes, and polish or translate selected text in one click.')}</p>
        <ul>
          <li>{tr('错误精确到命令 + 原因与修改建议', 'Errors pinpointed, with cause and fix')}</li>
          <li>{tr('支持智谱 GLM、DeepSeek、Kimi、通义千问、OpenAI 及本地 Ollama', 'Works with GLM, DeepSeek, Kimi, Qwen, OpenAI or local Ollama')}</li>
          <li>{tr('密钥只保存在你自己的电脑上', 'Your key never leaves this computer')}</li>
        </ul>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn primary" onClick={() => useStore.getState().openSettings('ai')}>
            <WrenchIcon width={14} height={14} /> {tr('去设置', 'Open settings')}
          </button>
          <HelpButton context="ai" size={13} />
        </div>
      </div>
    );
  }

  const st = useStore.getState();
  const ask = () => {
    const q = question.trim();
    if (!q) return;
    const ed = window.__csleaf_editor;
    let selection = '';
    try { selection = ed && pathOfModel(ed.getModel()) === activePath ? ed.getModel().getValueInRange(ed.getSelection()) : ''; } catch { /* ignore */ }
    st.aiStart({ mode: 'ask', title: q.slice(0, 40), target: { path: activePath }, body: { mode: 'ask', instruction: q, selection, path: activePath, projectId: st.project?.id, lang } });
    setQuestion('');
  };
  const copy = () => { navigator.clipboard?.writeText(task?.text || ''); st.toast(tr('已复制', 'Copied'), 'success', 1400); };

  return (
    <div className="ai-panel">
      <div className="ai-body" ref={bodyRef}>
        {!task && (
          <div className="ai-hint">
            <div className="ai-hint-title">{tr('怎么用', 'How to use')}<span style={{ float: 'right', marginTop: -5 }}><HelpButton context="ai" size={12} /></span></div>
            <div>{tr('在「问题」面板点错误旁的 ✨，或在编辑器里右键 → AI 解读 / 润色 / 翻译。', 'Click ✨ next to a problem, or right-click in the editor → AI explain / polish / translate.')}</div>
          </div>
        )}
        {task && (
          <div className={`ai-card ${task.status}`}>
            <div className="ai-card-head">
              <span className="ai-mode">{modeLabel(task.mode, tr)}</span>
              <span className="ai-title">{task.title}</span>
              {task.status === 'streaming'
                ? <button className="icon-btn" style={{ width: 24, height: 24 }} title={tr('停止', 'Stop')} onClick={() => st.aiStop()}><CloseIcon width={12} height={12} /></button>
                : <button className="icon-btn" style={{ width: 24, height: 24 }} title={tr('新对话', 'New')} onClick={() => st.closeAi()}><CloseIcon width={12} height={12} /></button>}
            </div>
            {task.target?.path && <div className="ai-loc">{task.target.path}{task.target.line ? `:${task.target.line}` : ''}</div>}
            <div className="md-body ai-text">
              {task.status === 'streaming' && !task.text && <span className="pulse">{tr('思考中…', 'Thinking…')}</span>}
              {html && task.mode !== 'polish' && task.mode !== 'translate' ? <div dangerouslySetInnerHTML={{ __html: html }} />
                : <pre className="ai-plain">{task.text}</pre>}
              {task.status === 'streaming' && task.text && <span className="ai-caret">▍</span>}
            </div>
            {task.status === 'error' && <div className="ai-error">{tr('请求失败：', 'Request failed: ')}{task.error}</div>}
            {task.status === 'done' && (
              <div className="ai-actions">
                {task.fix && <button className="btn small primary" onClick={() => st.aiApplyFix()}><CheckIcon width={12} height={12} /> {tr('应用修复', 'Apply fix')}</button>}
                {task.target?.range && task.text?.trim() && task.mode !== 'explain-code' && (
                  <button className="btn small primary" onClick={() => st.aiReplaceSelection()}><CheckIcon width={12} height={12} /> {tr('替换选区', 'Replace selection')}</button>
                )}
                {task.text?.trim() && <button className="btn small" onClick={copy}><CopyIcon width={12} height={12} /> {tr('复制', 'Copy')}</button>}
                {['explain-error', 'explain-lint'].includes(task.mode) && <button className="btn small" onClick={() => st.reAskAi()}>{tr('再问一句', 'Ask a follow-up')}</button>}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="ai-ask">
        <input ref={askRef} value={question} placeholder={tr('问 AI：例如“这段引言怎么改更学术？”', 'Ask AI: e.g. "how can I make this intro more academic?"')}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); ask(); } }} />
        <button className="icon-btn" title={tr('发送', 'Send')} onClick={ask}><SparklesIcon width={15} height={15} /></button>
      </div>
    </div>
  );
}

function modeLabel(mode, tr) {
  return {
    'explain-error': tr('错误解读', 'Explain error'), 'explain-lint': tr('问题解读', 'Explain issue'),
    polish: tr('润色', 'Polish'), translate: tr('翻译', 'Translate'), 'explain-code': tr('代码解释', 'Explain code'), ask: tr('提问', 'Ask'),
  }[mode] || 'AI';
}
