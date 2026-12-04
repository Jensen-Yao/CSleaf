import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { aiSuggestion, useStore } from '../lib/store';
import { sourceDiff } from '../lib/aiReview.js';
import { SparklesIcon, CopyIcon, CheckIcon, CloseIcon, FileIcon, PlusIcon, SettingsIcon, StopIcon } from './Icons.jsx';
import '../styles/ai.css';

export default function AiPanel() {
  const lang = useStore(s => s.lang);
  const { config, configStatus, configError, turns, question, attachment, includeHistory } = useStore(s => s.ai);
  const activeTab = useStore(s => s.tabs.find(t => t.path === s.activePath));
  const isGuest = useStore(s => s.isGuest);
  const tr = useCallback((zh, en) => lang === 'zh' ? zh : en, [lang]);
  const store = useStore.getState();
  const scrollRef = useRef(null);
  const transcriptRef = useRef(null);
  const composerRef = useRef(null);
  const followBottom = useRef(true);
  const [atLatest, setAtLatest] = useState(true);
  const [previewAttachment, setPreviewAttachment] = useState(null);
  const last = turns.at(-1);
  const streaming = last?.status === 'streaming';
  const jumpToLatest = useCallback(() => {
    followBottom.current = true;
    const scroll = scrollRef.current;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
    setAtLatest(true);
  }, []);
  const revealReview = useCallback((review) => {
    const scroll = scrollRef.current;
    if (!scroll || !review) return;
    const bounds = scroll.getBoundingClientRect();
    const target = review.getBoundingClientRect();
    if (target.top < bounds.top || target.bottom > bounds.bottom) {
      followBottom.current = false;
      scroll.scrollTop += target.top - bounds.top - 8;
    }
    review.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!isGuest && configStatus === 'idle') store.loadAiConfig();
  }, [isGuest, configStatus, store.loadAiConfig]);

  useLayoutEffect(() => {
    const container = scrollRef.current;
    const transcript = transcriptRef.current;
    if (!container || !transcript) return;
    const follow = () => {
      if (followBottom.current) container.scrollTop = container.scrollHeight;
    };
    follow();
    const resize = new ResizeObserver(follow);
    resize.observe(transcript);
    return () => resize.disconnect();
  }, [config?.enabled]);

  useLayoutEffect(jumpToLatest, [last?.id, jumpToLatest]);

  if (isGuest) {
    return <div className="panel-empty">{tr('AI 助手仅项目主机可用', 'The AI assistant is available on the host only')}</div>;
  }
  if (configStatus === 'error' && !config) {
    return (
      <section className="ai-setup">
        <h2>{tr('无法读取 AI 设置', 'Could not load AI settings')}</h2>
        <p role="alert">{configError}</p>
        <button className="btn small" onClick={store.loadAiConfig}>{tr('重试', 'Retry')}</button>
      </section>
    );
  }
  if (!config) return <div className="panel-empty" role="status">{tr('正在读取 AI 设置…', 'Loading AI settings…')}</div>;
  if (!config.enabled) {
    return (
      <section className="ai-setup">
        <SparklesIcon width={22} height={22} aria-hidden="true" />
        <h2>{tr('连接 AI 服务', 'Connect an AI provider')}</h2>
        <p>{tr('设置服务地址和模型后，可解读编译问题、润色选区或询问 LaTeX 用法。', 'Set a provider and model to explain compile issues, polish a selection, or ask about LaTeX.')}</p>
        <button className="btn primary small" onClick={() => store.openSettings('ai')}>
          <SettingsIcon width={14} height={14} /> {tr('配置 AI 助手', 'Configure AI assistant')}
        </button>
      </section>
    );
  }

  const canAttach = !!activeTab && !activeTab.binary && activeTab.view === 'source';
  const provider = config.presets?.[config.provider]?.label;
  const hasHistory = turns.some(turn => turn.status === 'done');
  const ask = (event) => {
    event.preventDefault();
    if (streaming || !question.trim()) return;
    store.aiAsk();
    composerRef.current?.focus({ preventScroll: true });
  };
  const trackScroll = () => {
    const scroll = scrollRef.current;
    const nearBottom = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 36;
    followBottom.current = nearBottom;
    setAtLatest(nearBottom);
  };
  const showingAttachment = !!attachment && previewAttachment === attachment;

  return (
    <section className="ai-panel" aria-label={tr('AI 助手', 'AI assistant')}>
      <header className="ai-header">
        <div className="ai-heading">
          <h2>{tr('AI 助手', 'AI assistant')}</h2>
          <span className="ai-model" title={[provider, config.model].filter(Boolean).join(' · ')}>{config.model}</span>
        </div>
        {(turns.length > 0 || question || attachment) &&
          <button className="icon-btn" title={tr('新对话', 'New conversation')} aria-label={tr('新对话', 'New conversation')} onClick={() => { store.closeAi(); composerRef.current?.focus(); }}>
            <PlusIcon width={17} height={17} />
          </button>}
        <button className="icon-btn" title={tr('AI 设置', 'AI settings')} aria-label={tr('AI 设置', 'AI settings')} onClick={() => store.openSettings('ai')}>
          <SettingsIcon width={16} height={16} />
        </button>
      </header>
      <div className="ai-scroll-area">
        <div className="ai-scroll" ref={scrollRef} onScroll={trackScroll} tabIndex={0} aria-label={tr('对话记录', 'Conversation')}>
          <div className="ai-transcript" ref={transcriptRef}>
            {turns.length === 0 &&
              <div className="ai-empty">
                <SparklesIcon width={20} height={20} aria-hidden="true" />
                <h3>{tr('你想处理哪段 LaTeX？', 'What are you working on?')}</h3>
                <p>{tr('可以直接提问。添加编辑器内容后，还可以解释、润色或翻译选区。', 'Ask a question, or attach a selection to explain, polish, or translate it.')}</p>
              </div>}
            {turns.map(turn => <AiTurn key={turn.id} task={turn} isLast={turn === last} tr={tr} revealReview={revealReview} />)}
          </div>
        </div>
        {!atLatest && <button type="button" className="btn small ai-latest" onClick={() => { jumpToLatest(); scrollRef.current?.focus({ preventScroll: true }); }}>
          {tr('↓ 返回最新回复', '↓ Back to latest reply')}
        </button>}
      </div>
      <form className="ai-composer" onSubmit={ask}>
        {attachment ? (
          <div className="ai-attachment">
            <button type="button" className="ai-attachment-preview" aria-expanded={showingAttachment}
              title={tr('预览将发送的源码', 'Preview the source to be sent')}
              onClick={() => setPreviewAttachment(showingAttachment ? null : attachment)}>
              <FileIcon width={13} height={13} aria-hidden="true" />
              {attachment.selection ? tr('选区', 'Selection') : tr('光标附近', 'Around cursor')} · {sourceLabel(attachment)}
            </button>
            <button type="button" className="icon-btn" title={tr('移除源码', 'Remove source')} aria-label={tr('移除源码', 'Remove source')} onClick={store.aiRemoveSource}>
              <CloseIcon width={13} height={13} />
            </button>
          </div>
        ) : canAttach && (
          <div className="ai-source">
            <button type="button" className="btn ghost small" disabled={streaming} onClick={store.aiAttachSource}>
              <PlusIcon width={13} height={13} /> {tr('添加编辑器内容', 'Attach editor text')}
            </button>
          </div>
        )}
        {showingAttachment &&
          <div className="ai-context-preview">
            <div>{tr('将发送的源码', 'Source to be sent')}</div>
            <pre tabIndex={0}>{attachment.selection ?? attachment.context}</pre>
          </div>}
        {attachment?.selection?.trim() &&
          <div className="ai-selection-actions">
            {['explain-code', 'polish', 'translate'].map(mode => (
              <button key={mode} type="button" className="btn small" disabled={streaming}
                onClick={() => store.aiOnSelection(mode, attachment.path, attachment.range, attachment.selection, modeLabel(mode, tr))}>
                {modeLabel(mode, tr)}
              </button>
            ))}
          </div>}
        <textarea ref={composerRef} value={question} rows={2} maxLength={4000}
          aria-label={tr('向 AI 提问', 'Ask AI')}
          placeholder={hasHistory ? tr('继续提问…', 'Ask a follow-up…') : tr('例如，如何设置表格的列宽？', 'E.g. how do I set table column widths?')}
          onChange={(e) => store.setAiQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) ask(e);
          }} />
        <div className="ai-compose-controls">
          {hasHistory && <label className="ai-history-option" title={tr('发送最近三轮已完成的对话', 'Send up to three completed turns')}>
            <input type="checkbox" checked={includeHistory} onChange={store.toggleAiHistory} />
            {tr('带上前文', 'Include prior turns')}
          </label>}
          {streaming
            ? <button type="button" className="btn small" onClick={() => { store.aiStop(); composerRef.current?.focus({ preventScroll: true }); }}><StopIcon width={13} height={13} />{tr('停止', 'Stop')}</button>
            : <button type="submit" className="btn primary small" disabled={!question.trim()}>{tr('发送', 'Send')}</button>}
        </div>
      </form>
    </section>
  );
}

const AiTurn = memo(function AiTurn({ task, isLast, tr, revealReview }) {
  const [review, setReview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState(null);
  const [acceptStructureChange, setAcceptStructureChange] = useState(false);
  const reviewRef = useRef(null);
  const store = useStore.getState();
  const suggestion = aiSuggestion(task);
  const target = task.target;
  const text = task.fix ? task.text.replace(/```(?:fix|json)\s*\r?\n(?:(?!```)[\s\S])*```\s*$/i, '').trimEnd() : task.text;
  const answer = ['polish', 'translate'].includes(task.mode) && suggestion ? suggestion.replacement : text;
  const canCopy = !!answer.trim() && task.status !== 'streaming';
  const configError = [401, 403, 404, 409].includes(task.errorStatus) ||
    ['ai-invalid-url', 'ai-missing-key', 'ai-missing-model', 'ai-redirect', 'ai-provider-error', 'ai-network'].includes(task.errorCode);
  const copy = async (value = answer) => {
    try {
      await navigator.clipboard.writeText(value);
      store.toast(tr('已复制', 'Copied'), 'success', 1400);
    } catch {
      store.toast(tr('无法访问剪贴板，请手动复制', 'Clipboard unavailable. Copy the text manually.'), 'warn');
    }
  };
  const apply = async () => {
    setApplyError(null);
    setApplying(true);
    try {
      if (await store.aiApplyEdit(task.id, acceptStructureChange)) setReview(false);
    } catch (e) {
      setApplyError(e);
    } finally {
      setApplying(false);
    }
  };

  useEffect(() => {
    if (task.status === 'streaming') {
      setReview(false);
      setApplyError(null);
      setAcceptStructureChange(false);
    }
  }, [task.status]);
  useLayoutEffect(() => {
    if (review) revealReview(reviewRef.current);
  }, [review, revealReview]);

  return (
    <article className="ai-turn">
      <div className="ai-request">
        {task.mode !== 'ask' && <div className="ai-mode">{modeLabel(task.mode, tr)}</div>}
        {(task.mode === 'ask' || task.title !== modeLabel(task.mode, tr)) && <div className="ai-request-text">{task.title}</div>}
        {target?.path && <div className="ai-loc" title={target.path}>{sourceLabel(target)}</div>}
      </div>
      <div className="ai-answer">
        {task.status === 'streaming' && !answer && <div className="ai-status" role="status">{tr('等待模型回复…', 'Waiting for model…')}</div>}
        {answer && !(review && suggestion && !task.fix) && <AiAnswer text={answer} markdown={task.status === 'done' && !['polish', 'translate'].includes(task.mode)} />}
        {task.status === 'streaming' && answer && <div className="ai-status" role="status">{tr('生成中…', 'Generating…')}</div>}
        {task.status === 'stopped' && <div className="ai-status" role="status">{tr('已停止生成', 'Generation stopped')}</div>}
        {task.status === 'error' && <div className="ai-error" role="alert">{task.error}</div>}
        {(suggestion || canCopy || task.applied || (isLast && ['error', 'stopped'].includes(task.status))) &&
          <div className="ai-actions">
            {suggestion && <button className="btn small" aria-expanded={review} onClick={() => setReview(!review)}>
              {review ? tr('收起修改', 'Hide changes') : tr('查看修改', 'Review changes')}
            </button>}
            {canCopy && !(review && suggestion) && <button className="btn small ghost" onClick={() => copy()}><CopyIcon width={13} height={13} />{tr('复制回复', 'Copy reply')}</button>}
            {task.applied && <span className="ai-applied"><CheckIcon width={13} height={13} />{tr('已应用 · 可在编辑器中撤销', 'Applied · undo in editor')}</span>}
            {isLast && ['error', 'stopped'].includes(task.status) &&
              <button className="btn small" onClick={store.aiRetry}>{tr('重试', 'Retry')}</button>}
            {task.status === 'error' && configError &&
              <button className="btn small ghost" onClick={() => store.openSettings('ai')}>{tr('检查 AI 设置', 'Check AI settings')}</button>}
          </div>}
        {review && suggestion && (
          <div className="ai-review" ref={reviewRef} tabIndex={-1} aria-label={tr('修改审查', 'Change review')}>
            <AiSourceDiff original={suggestion.original} replacement={suggestion.replacement} line={target.range?.startLineNumber} tr={tr} />
            {suggestion.changes.length > 0 &&
              <div className="ai-structure-notice">
                {tr('检测到 LaTeX 结构变化', 'Detected LaTeX structure changes')}
                <ul>{suggestion.changes.map(change => <li key={change}>{structureName(change, tr)}</li>)}</ul>
                {suggestion.requiresConfirmation && <label>
                  <input type="checkbox" checked={acceptStructureChange} onChange={(e) => setAcceptStructureChange(e.target.checked)} />
                  {tr('已检查这些变化', 'I reviewed these changes')}
                </label>}
              </div>}
            {applyError && <div className="ai-error" role="alert">{applyError.message}</div>}
            <div className="ai-actions">
              {applyError?.code !== 'ai-source-changed' && <button className="btn small primary" onClick={apply}
                disabled={applying || (suggestion.requiresConfirmation && !acceptStructureChange)}>{tr('确认应用', 'Apply change')}</button>}
              {suggestion.replacement && <button className="btn small ghost" onClick={() => copy(suggestion.replacement)}>{tr('复制建议', 'Copy change')}</button>}
              <button className="btn small ghost" onClick={() => store.goToSource(target.path, target.line, target.range?.startColumn)}>{tr('打开源码', 'Open source')}</button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
});

function AiSourceDiff({ original, replacement, line, tr }) {
  const rows = useMemo(() => sourceDiff(original, replacement, line), [original, replacement, line]);
  const [showContext, setShowContext] = useState(false);
  const [visibleCount, setVisibleCount] = useState(80);
  const removed = rows.filter(row => row.kind === 'remove').length;
  const added = rows.filter(row => row.kind === 'add').length;
  const context = rows.length - removed - added;
  const visible = useMemo(() => showContext ? rows : foldDiff(rows), [rows, showContext]);
  return (
    <div className="ai-diff">
      <div className="ai-diff-header">
        <strong>{tr('源码差异', 'Source diff')}</strong>
        <span className="ai-diff-add" title={tr('新增行', 'Added lines')}>+{added}</span>
        <span className="ai-diff-remove" title={tr('删除行', 'Removed lines')}>−{removed}</span>
      </div>
      <ol className="ai-diff-lines" aria-label={tr('源码修改预览', 'Source change preview')} tabIndex={0}>
        {visible.slice(0, visibleCount).map((row, index) => row.kind === 'fold'
          ? <li className="ai-diff-fold" key={index}>{tr(`… ${row.count} 行未改动`, `… ${row.count} unchanged lines`)}</li>
          : <li className={`ai-diff-line ${row.kind}`} key={index}>
            <span className="ai-diff-line-number" title={line ? tr('文件行号', 'File line') : tr('片段内行号', 'Snippet line')}>{row.line}</span>
            <span className="ai-diff-sign" aria-label={row.kind === 'add' ? tr('新增', 'Added') : row.kind === 'remove' ? tr('删除', 'Removed') : undefined}>
              {row.kind === 'add' ? '+' : row.kind === 'remove' ? '−' : ' '}
            </span>
            <code>{row.parts ? <>{row.parts[0]}<mark>{row.parts[1]}</mark>{row.parts[2]}</> : row.text || ' '}</code>
          </li>)}
      </ol>
      <div className="ai-actions">
        {(context > 0 && (showContext || visible.some(row => row.kind === 'fold'))) &&
          <button className="btn small ghost" aria-pressed={showContext} onClick={() => { setShowContext(!showContext); setVisibleCount(80); }}>
            {showContext ? tr('折叠未改动行', 'Fold unchanged lines') : tr('显示未改动行', 'Show unchanged lines')}
          </button>}
        {visible.length > visibleCount && <button className="btn small ghost" onClick={() => setVisibleCount(visibleCount + 80)}>
          {tr(`再显示 ${Math.min(80, visible.length - visibleCount)} 行`, `Show ${Math.min(80, visible.length - visibleCount)} more lines`)}
        </button>}
      </div>
    </div>
  );
}

function foldDiff(rows) {
  const visible = [];
  for (let start = 0; start < rows.length;) {
    if (rows[start].kind !== 'same') {
      visible.push(rows[start++]);
      continue;
    }
    let end = start + 1;
    while (end < rows.length && rows[end].kind === 'same') end++;
    const leadingContext = start > 0 ? 2 : 0;
    const trailingContext = end < rows.length ? 2 : 0;
    const hiddenCount = end - start - leadingContext - trailingContext;
    if (hiddenCount > 1) {
      visible.push(
        ...rows.slice(start, start + leadingContext),
        { kind: 'fold', count: hiddenCount },
        ...rows.slice(end - trailingContext, end),
      );
    } else {
      visible.push(...rows.slice(start, end));
    }
    start = end;
  }
  return visible;
}

function structureName(kind, tr) {
  return {
    math: tr('公式', 'Math'),
    reference: tr('引用或标签', 'Citations or labels'),
    environment: tr('环境', 'Environments'),
    command: tr('命令或分组符号', 'Commands or grouping'),
    comment: tr('注释', 'Comments'),
  }[kind];
}

function AiAnswer({ text, markdown }) {
  const [rendered, setRendered] = useState(null);
  useEffect(() => {
    if (!markdown) return;
    let current = true;
    import('../lib/markdown.js').then(({ renderMarkdown }) => {
      if (current) setRendered({ source: text, html: renderMarkdown(text, { allowImages: false }) });
    }).catch(() => {});
    return () => { current = false; };
  }, [text, markdown]);

  return markdown && rendered?.source === text
    ? <div className="md-body ai-markdown" dangerouslySetInnerHTML={{ __html: rendered.html }} />
    : <pre className="ai-plain">{text}</pre>;
}

function sourceLabel({ path, line, endLine, from }) {
  const first = from || line;
  return first ? `${path}:${first}${endLine && endLine > first ? `–${endLine}` : ''}` : path;
}

function modeLabel(mode, tr) {
  return {
    'explain-error': tr('错误解读', 'Explain error'),
    'explain-lint': tr('问题解读', 'Explain issue'),
    'explain-code': tr('解释代码', 'Explain code'),
    polish: tr('润色', 'Polish'),
    translate: tr('翻译', 'Translate'),
  }[mode];
}
