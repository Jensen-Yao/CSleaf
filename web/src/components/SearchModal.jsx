import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { SearchIcon, CloseIcon } from './Icons.jsx';

const KEYS = { r: 'regex', c: 'case', w: 'word' };

export default function SearchModal() {
  const tr = useStore(s => s.tr);
  const project = useStore(s => s.project);
  const closeModal = useStore(s => s.closeModal);
  const goToSource = useStore(s => s.goToSource);
  const [query, setQuery] = useState('');
  const [opts, setOpts] = useState({ regex: false, case: false, word: false });
  const [response, setResponse] = useState(null);
  const [selected, setSelected] = useState(0);
  const listRef = useRef(null);
  const text = query.trim();
  const key = JSON.stringify([project?.id, text, opts]);
  const result = response?.key === key ? response : null;
  const results = result?.items || [];
  const searching = !!text && !result;

  useEffect(() => {
    if (!project?.id || !text) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { results: items } = await api.search(project.id, text, opts, controller.signal);
        if (!controller.signal.aborted) setResponse({ key, items });
      } catch (e) {
        if (!controller.signal.aborted) setResponse({ key, error: e.message });
      }
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, opts, project?.id, text]);

  useEffect(() => setSelected(0), [key]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, result]);

  const go = (row) => {
    if (!row) return;
    closeModal();
    goToSource(row.path, row.line, row.col);
  };
  const onKeyDown = (e) => {
    if (e.isComposing) return;
    const option = KEYS[e.key.toLowerCase()];
    if (e.altKey && option) {
      e.preventDefault();
      setOpts(o => ({ ...o, [option]: !o[option] }));
    } else if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault();
      setSelected(i => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault();
      setSelected(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results.length) {
      e.preventDefault();
      go(results[selected]);
    }
  };

  const groups = new Map();
  results.forEach((item, index) => {
    if (!groups.has(item.path)) groups.set(item.path, []);
    groups.get(item.path).push([item, index]);
  });

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="modal search-modal" role="dialog" aria-modal="true" aria-label={tr('全项目搜索', 'Search project')}>
        <div className="search-bar">
          <SearchIcon width={15} height={15} style={{ color: 'var(--text2)', flex: 'none' }} />
          <input autoFocus value={query} placeholder={tr('在项目中搜索…', 'Search in project…')} spellCheck={false}
            role="combobox" aria-label={tr('搜索关键词', 'Search query')} aria-autocomplete="list" aria-controls="project-search-results"
            aria-expanded={!!results.length} aria-activedescendant={results.length ? 'search-result-' + selected : undefined}
            onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown} />
          {result?.items && <span className="badge">{results.length}{results.length >= 500 ? '+' : ''}</span>}
          <button className="icon-btn" title={tr('关闭搜索', 'Close search')} onClick={closeModal}><CloseIcon width={13} height={13} /></button>
        </div>
        <div className="search-opts">
          {[['regex', '.*', tr('正则', 'Regex'), 'R'], ['case', 'Aa', tr('区分大小写', 'Match case'), 'C'], ['word', '“”', tr('全词', 'Whole word'), 'W']].map(([id, label, title, shortcut]) => (
            <button key={id} className={`opt-chip ${opts[id] ? 'on' : ''}`} aria-pressed={opts[id]}
              title={`${title} (Alt+${shortcut})`} onClick={() => setOpts(o => ({ ...o, [id]: !o[id] }))}>
              {label}<span>{title}</span>
            </button>
          ))}
        </div>
        <div className="search-results" id="project-search-results" ref={listRef} role="listbox"
          aria-label={tr('搜索结果', 'Search results')} aria-busy={searching}>
          {!text && <div className="palette-empty">{tr('输入要在项目文件中查找的内容', 'Enter text to search across project files')}</div>}
          {searching && <div className="palette-empty" role="status">{tr('正在搜索…', 'Searching…')}</div>}
          {result?.error && <div className="palette-empty" role="alert">{result.error}</div>}
          {result?.items?.length === 0 && <div className="palette-empty" role="status">{tr('没有匹配结果', 'No results')}</div>}
          {[...groups].map(([path, rows]) => (
            <div key={path} className="search-group" role="group" aria-label={path}>
              <div className="search-file" title={path}><span>{path}</span><span>{rows.length}</span></div>
              {rows.map(([row, index]) => (
                <button key={index} id={'search-result-' + index} className="search-row" role="option" aria-selected={selected === index}
                  tabIndex={-1} onMouseEnter={() => setSelected(index)} onClick={() => go(row)}>
                  <span className="ln">{row.line}:{row.col}</span>
                  <span className="pv">{row.preview}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
