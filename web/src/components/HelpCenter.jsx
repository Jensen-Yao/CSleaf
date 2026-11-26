import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { HELP_PAGES, HELP_GROUPS, helpSearchText, helpIndex } from '../lib/help/content.js';
import { CloseIcon, SearchIcon, ChevronIcon } from './Icons.jsx';

/**
 * In-app Help Center: searchable bilingual documentation.
 * Opened with F1, the top-bar button, or contextually (openHelp('problems')).
 */
export default function HelpCenter() {
  const lang = useStore(s => s.lang);
  const tr = useStore(s => s.tr);
  const closeModal = useStore(s => s.closeModal);
  const helpState = useStore(s => s.help);          // { page, q }
  const openHelp = useStore(s => s.openHelp);
  const [q, setQ] = useState(helpState.q || '');
  const [results, setResults] = useState(null);
  const inputRef = useRef(null);
  const bodyRef = useRef(null);
  const page = helpIndex.get(helpState.page) || HELP_PAGES[0];

  const L = (o) => (lang === 'zh' ? o.zh : o.en);

  // full-text search over both languages
  const index = useMemo(() => HELP_PAGES.map((p) => ({ p, text: helpSearchText(p) })), []);
  useEffect(() => {
    const text = q.trim().toLowerCase();
    if (!text) { setResults(null); return; }
    const terms = text.split(/\s+/);
    const scored = index.map(({ p, text: hay }) => {
      let score = 0;
      const title = (lang === 'zh' ? p.title.zh : p.title.en).toLowerCase();
      for (const t of terms) {
        if (title.includes(t)) score += 8;
        if ((p.tags || []).some((tag) => tag.toLowerCase().includes(t))) score += 5;
        const n = hay.split(t).length - 1;
        score += Math.min(n, 6);
      }
      return { p, score };
    }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
    setResults(scored.map((r) => r.p));
  }, [q, lang, index]);

  // keyboard: open with focus, Esc closes, Ctrl+F inside focuses search
  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select(); }, [helpState.page]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [helpState.page]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !q) { closeModal(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); inputRef.current?.focus(); inputRef.current?.select(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [q, closeModal]);

  const go = (id) => { setQ(''); openHelp(id); };

  return (
    <div className="modal-overlay help-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="help-center" role="dialog" aria-label="帮助中心">
        <aside className="help-nav">
          <div className="help-brand">
            <img src="/leaf.svg" alt="" width="22" height="22" />
            <span>{tr('帮助中心', 'Help Center')}</span>
            <button className="icon-btn" style={{ marginLeft: 'auto', width: 26, height: 26 }} onClick={closeModal} title={tr('关闭 (Esc)', 'Close (Esc)')}><CloseIcon width={13} height={13} /></button>
          </div>
          <div className="help-search">
            <SearchIcon width={14} height={14} style={{ color: 'var(--text2)', flex: 'none' }} />
            <input ref={inputRef} value={q} placeholder={tr('搜索帮助…（Ctrl+F）', 'Search help… (Ctrl+F)')} spellCheck={false}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && results?.[0]) go(results[0].id); }} />
            {q && <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setQ('')}><CloseIcon width={11} height={11} /></button>}
          </div>
          <nav className="help-toc">
            {results ? (
              <>
                <div className="help-toc-group">{tr(`找到 ${results.length} 篇相关内容`, `${results.length} result${results.length === 1 ? '' : 's'}`)}</div>
                {results.map((p) => (
                  <button key={p.id} className={`help-toc-item ${p.id === page.id ? 'active' : ''}`} onClick={() => go(p.id)}>
                    <span className="help-toc-icon">{p.icon}</span>
                    <span className="help-toc-text">{L(p.title)}</span>
                  </button>
                ))}
                {results.length === 0 && <div className="help-toc-empty">{tr('没有找到。换个关键词试试，例如「中文」「报错」「协作」。', 'Nothing found. Try another word, e.g. "Chinese", "error", "share".')}</div>}
              </>
            ) : (
              HELP_GROUPS.map((g) => (
                <div key={g.id} className="help-toc-group-wrap">
                  <div className="help-toc-group">{L(g)}</div>
                  {HELP_PAGES.filter((p) => p.group === g.id).map((p) => (
                    <button key={p.id} className={`help-toc-item ${p.id === page.id ? 'active' : ''}`} onClick={() => go(p.id)} title={L(p.summary)}>
                      <span className="help-toc-icon">{p.icon}</span>
                      <span className="help-toc-text">{L(p.title)}</span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </nav>
          <div className="help-nav-foot">
            <a href="https://github.com/Jensen-Yao/CSleaf/issues" target="_blank" rel="noreferrer">{tr('反馈问题', 'Report an issue')}</a>
            <span>·</span>
            <a href="https://github.com/Jensen-Yao/CSleaf" target="_blank" rel="noreferrer">GitHub</a>
          </div>
        </aside>

        <main className="help-main">
          <article className="help-article" ref={bodyRef}>
            <div className="help-article-head">
              <div className="help-crumb">{L(HELP_GROUPS.find((g) => g.id === page.group))}</div>
              <h1><span className="help-h1-icon">{page.icon}</span>{L(page.title)}</h1>
              <p className="help-summary">{L(page.summary)}</p>
            </div>
            <HelpBody page={page} lang={lang} go={go} />
            <HelpFooter page={page} lang={lang} go={go} />
          </article>
        </main>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// rendering
// ---------------------------------------------------------------------
/**
 * Inline markup: `code`, **bold** (which may itself contain `code`),
 * [label](page:id) links to other help pages and bare <https://…> URLs.
 * A lone backtick quoting a TeX message (File `xxx.sty') is literal text.
 * Returns React nodes.
 */
export function inline(text, lang, keyPrefix = '', go = null) {
  const out = [];
  const re = /(\[[^\]\n]+\]\(page:[a-z0-9-]+\)|<https?:\/\/[^\s>]+>|`[^`\n]+`|\*\*[^*]+\*\*)/g;
  let last = 0; let m; let k = 0;
  while ((m = re.exec(text))) {
    // an opening backtick that has no closing one before the next quote is TeX's own quoting
    if (m[0].length === 1 && m[0] === '`') { re.lastIndex = m.index + 1; continue; }
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const pm = tok.match(/^\[([^\]]+)\]\(page:([a-z0-9-]+)\)$/);
    if (pm) {
      const target = helpIndex.get(pm[2]);
      if (!target) { out.push(pm[1]); }
      else if (go) out.push(<a key={`${keyPrefix}${k++}`} href={`#help-${pm[2]}`} className="help-inlinelink" onClick={(e) => { e.preventDefault(); go(pm[2]); }}>{pm[1]}</a>);
      else out.push(<strong key={`${keyPrefix}${k++}`}>{pm[1]}</strong>);
    } else if (tok.startsWith('<http')) {
      const url = tok.slice(1, -1);
      out.push(<a key={`${keyPrefix}${k++}`} href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>);
    } else if (tok.startsWith('`')) {
      out.push(<code key={`${keyPrefix}${k++}`} className="help-code">{tok.slice(1, -1)}</code>);
    } else {
      out.push(<strong key={`${keyPrefix}${k++}`}>{inline(tok.slice(2, -2), lang, `${keyPrefix}${k - 1}-`, go)}</strong>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length === 1 ? out[0] : out;
}

/** Render helper bound to the current navigation. */
function Inline({ text, lang, go }) { return <>{inline(text, lang, '', go)}</>; }

const L2 = (v, lang) => (Array.isArray(v) ? (lang === 'zh' ? v[0] : v[1]) : v);

/** ["Ctrl", "Enter"] → Ctrl + Enter ; "Alt+S" is split on + automatically. */
function Kbd({ keys }) {
  const parts = (keys || []).flatMap((k) => String(k).split('+'));
  return (
    <span className="keys">
      {parts.map((k, i) => (
        <React.Fragment key={`${k}-${i}`}>
          {i > 0 && <span className="keys-plus">+</span>}
          <kbd>{k}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

function CodeBlock({ language, text }) {
  const tr = useStore(s => s.tr);
  const toast = useStore(s => s.toast);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); toast(tr('已复制到剪贴板', 'Copied to clipboard'), 'success', 1300); setTimeout(() => setCopied(false), 1600); }
    catch { toast(tr('复制失败', 'Copy failed'), 'warn'); }
  };
  return (
    <div className="help-pre">
      <div className="help-pre-bar">
        <span>{language}</span>
        <button className="help-copy" onClick={copy}>{copied ? '✓' : tr('复制', 'Copy')}</button>
      </div>
      <pre><code>{text}</code></pre>
    </div>
  );
}

function HelpBody({ page, lang, go }) {
  const blocks = [];
  let latexPending = null; // a ['latex'] caption applies to the next code block
  page.body.forEach((n, i) => {
    const key = `${page.id}-${i}`;
    const [kind] = n;
    if (kind === 'latex') { latexPending = L2(n.slice(1), lang); return; }
    if (kind === 'p') blocks.push(<p key={key}>{inline(n[lang === 'zh' ? 1 : 2], lang, '', go)}</p>);
    else if (kind === 'h') blocks.push(<h2 key={key}>{inline(n[lang === 'zh' ? 1 : 2], lang, '', go)}</h2>);
    else if (kind === 'ul' || kind === 'ol') {
      const Tag = kind;
      blocks.push(
        <Tag key={key}>
          {n[1].map((it, j) => {
            const lead = Array.isArray(it[0]) ? it[0] : null;
            const [zh, en] = lead ? [it[1], it[2]] : [it[0], it[1]];
            // lead term shapes: ['Alt+S'] / ['双击 PDF'] = a key or gesture → kbd styling;
            // ['红色', 'Red'] = bilingual label; ['`\\cite{`', ''] = language-independent text
            const isKeys = !!lead && lead.length === 1;
            const leadText = !lead ? '' : lead.length === 1 ? lead[0] : (lang === 'zh' ? lead[0] : (lead[1] || lead[0]));
            return (
              <li key={j}>
                {lead && (isKeys
                  ? <Kbd keys={lead} />
                  : <strong className="help-term">{inline(leadText, lang, `${key}-${j}-t-`, go)}</strong>)}
                {inline(lang === 'zh' ? zh : en, lang, `${key}-${j}-`, go)}
              </li>
            );
          })}
        </Tag>
      );
    } else if (kind === 'tip' || kind === 'warn' || kind === 'info') {
      const ICON = { tip: '💡', warn: '⚠️', info: 'ℹ️' };
      blocks.push(<div key={key} className={`help-callout ${kind}`}><span className="help-callout-ico">{ICON[kind]}</span><div>{inline(n[lang === 'zh' ? 1 : 2], lang, '', go)}</div></div>);
    } else if (kind === 'code') {
      const text = n.length === 4 ? (lang === 'zh' ? n[2] : n[3]) : n[2];
      blocks.push(
        <div key={key}>
          {latexPending && <div className="help-pre-caption">{latexPending}</div>}
          <CodeBlock language={n[1]} text={text} />
        </div>
      );
      latexPending = null;
    } else if (kind === 'keys') {
      blocks.push(
        <div key={key} className="help-keys">
          {n[1].map((row, j) => (
            <div key={j} className="help-key-row">
              <Kbd keys={row[0]} />
              <span>{inline(row[lang === 'zh' ? 1 : 2], lang, '', go)}</span>
            </div>
          ))}
        </div>
      );
    } else if (kind === 'table') {
      blocks.push(
        <div key={key} className="help-table-wrap">
          <table className="help-table">
            <thead><tr>{n[1].map((h, j) => <th key={j}>{inline(L2(h, lang), lang, '', go)}</th>)}</tr></thead>
            <tbody>
              {n[2].map((r, j) => (
                <tr key={j}>{r.map((c, k) => <td key={k}>{inline(L2(c, lang), lang, `${key}-${j}-${k}-`, go)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    } else if (kind === 'page') {
      const target = helpIndex.get(n[1]);
      if (target) blocks.push(<button key={key} className="help-pagelink" onClick={() => go(n[1])}><span className="help-toc-icon">{target.icon}</span><span>{inline(n[lang === 'zh' ? 2 : 3], lang, '', go)}</span><ChevronIcon width={14} height={14} /></button>);
    }
  });
  return <div className="help-body">{blocks}</div>;
}

function HelpFooter({ page, lang, go }) {
  const idx = HELP_PAGES.findIndex((p) => p.id === page.id);
  const prev = idx > 0 ? HELP_PAGES[idx - 1] : null;
  const next = idx >= 0 && idx < HELP_PAGES.length - 1 ? HELP_PAGES[idx + 1] : null;
  const T = (p) => (lang === 'zh' ? p.title.zh : p.title.en);
  return (
    <div className="help-footer-nav">
      {prev ? <button className="help-navlink prev" onClick={() => go(prev.id)}><span className="dir">{lang === 'zh' ? '← 上一篇' : '← Previous'}</span><span className="t">{T(prev)}</span></button> : <span />}
      {next ? <button className="help-navlink next" onClick={() => go(next.id)}><span className="dir">{lang === 'zh' ? '下一篇 →' : 'Next →'}</span><span className="t">{T(next)}</span></button> : <span />}
    </div>
  );
}
