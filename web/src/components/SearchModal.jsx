import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { SearchIcon, CloseIcon } from './Icons.jsx';

/** Project-wide text search (Ctrl+Shift+F). */
export default function SearchModal() {
  const tr = useStore(s => s.tr);
  const project = useStore(s => s.project);
  const closeModal = useStore(s => s.closeModal);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState({ regex: false, case: false, word: false });
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const seq = useRef(0);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const text = q.trim();
    if (!text) { setResults(null); setError(''); return; }
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const r = await api.search(project.id, text, opts);
        if (id === seq.current) { setResults(r.results); setError(''); }
      } catch (e) { if (id === seq.current) { setError(e.message); setResults([]); } }
    }, 220);
    return () => clearTimeout(timer);
  }, [q, opts]);

  const go = (r) => {
    closeModal();
    (async () => {
      await useStore.getState().openFile(r.path, true);
      setTimeout(() => window.dispatchEvent(new CustomEvent('csleaf:reveal-line', { detail: { line: r.line, column: r.col } })), 120);
    })();
  };
  const groups = {};
  if (results) for (const r of results) (groups[r.path] = groups[r.path] || []).push(r);
  const KEYS = { r: 'regex', c: 'case', w: 'word' };
  const hint = (e) => { const k = KEYS[e.key.toLowerCase()]; if (e.altKey && k) { e.preventDefault(); setOpts((o) => ({ ...o, [k]: !o[k] })); } };

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="modal search-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="search-bar">
          <SearchIcon width={15} height={15} style={{ color: 'var(--text2)', flex: 'none' }} />
          <input ref={inputRef} value={q} placeholder={tr('在项目中搜索…（Alt+R 正则 · Alt+C 区分大小写 · Alt+W 全词）', 'Search in project… (Alt+R regex · Alt+C case · Alt+W word)')} spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') closeModal(); hint(e); }} />
          {results && <span className="badge">{results.length}{results.length >= 500 ? '+' : ''}</span>}
          <button className="icon-btn" onClick={closeModal}><CloseIcon width={13} height={13} /></button>
        </div>
        <div className="search-opts">
          {[['regex', '.*', tr('正则', 'Regex')], ['case', 'Aa', tr('区分大小写', 'Match case')], ['word', '“”', tr('全词', 'Whole word')]].map(([k, label, title]) => (
            <button key={k} className={`opt-chip ${opts[k] ? 'on' : ''}`} title={title} onClick={() => setOpts((o) => ({ ...o, [k]: !o[k] }))}>{label}<span>{title}</span></button>
          ))}
        </div>
        <div className="search-results">
          {error && <div className="palette-empty">{error}</div>}
          {results && !results.length && !error && <div className="palette-empty">{tr('没有匹配结果', 'No results')}</div>}
          {Object.entries(groups).map(([path, list]) => (
            <div key={path} className="search-group">
              <div className="search-file">{path}<span>{list.length}</span></div>
              {list.map((r, i) => (
                <div key={i} className="search-row" onClick={() => go(r)}>
                  <span className="ln">{r.line}:{r.col}</span>
                  <span className="pv">{r.preview}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
