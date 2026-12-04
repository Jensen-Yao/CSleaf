import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import {
  ZoomInIcon, ZoomOutIcon, ArrowLeftIcon, ArrowRightIcon, DownloadIcon, FileIcon,
  CrosshairIcon, AlertIcon, ListIcon, SearchIcon, ChevronsIcon, CloseIcon, MoonIcon, ExternalIcon,
  MaximizeIcon, MinimizeIcon,
} from './Icons.jsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

// render canvases at >= 2x device pixels for crisp text on any display
function renderMultiplier() {
  return Math.max(window.devicePixelRatio || 1, 2);
}

const searchText = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');

function findPageMatches(items, query, viewport, limit) {
  let text = '';
  const runs = [];
  for (const item of items) {
    if (item.str) {
      const start = text.length;
      let chunk = searchText(item.str);
      if (text.endsWith(' ') && chunk.startsWith(' ')) chunk = chunk.slice(1);
      text += chunk;
      if (chunk.trim()) runs.push({ start, end: text.length, item });
    }
    if (item.hasEOL && !text.endsWith(' ')) text += ' ';
  }
  const matches = [];
  let firstRun = 0;
  let start = text.indexOf(query);
  while (start !== -1 && matches.length < limit) {
    const end = start + query.length;
    while (runs[firstRun]?.end <= start) firstRun++;
    const rects = [];
    for (let i = firstRun; i < runs.length && runs[i].start < end; i++) {
      const run = runs[i];
      const item = run.item;
      const length = run.end - run.start;
      const from = (Math.max(start, run.start) - run.start) / length;
      const to = (Math.min(end, run.end) - run.start) / length;
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      rects.push({ left: x + item.width * (item.dir === 'rtl' ? 1 - to : from), top: y - item.height,
        width: Math.max(item.width * (to - from), 2), height: item.height });
    }
    if (rects.length) matches.push(rects);
    start = text.indexOf(query, end);
  }
  return matches;
}

export default function PdfViewer() {
  const lang = useStore(s => s.lang);
  const t = useStore(s => s.t);
  const project = useStore(s => s.project);
  const pdfFile = useStore(s => s.pdfFile);
  const pdfVersion = useStore(s => s.pdfVersion);
  const compileState = useStore(s => s.compileState);
  const prefs = useStore(s => s.prefs);
  const isGuest = useStore(s => s.isGuest);
  const tr = useStore(s => s.tr);
  const maximized = useStore(s => s.layout.maximize === 'pdf');
  const toggleMaximize = useStore(s => s.toggleMaximize);

  const [loaded, setLoaded] = useState(null);
  const [loadFailure, setLoadFailure] = useState(null);
  const [viewport, setViewport] = useState(null);
  const [zoom, setZoom] = useState('width');
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState(null);
  const [thumbsOpen, setThumbsOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [syncMarker, setSyncMarker] = useState(null);
  const [search, setSearch] = useState({ open: false, query: '', matches: [], current: -1, busy: false });

  const scrollRef = useRef(null);
  const optionsRef = useRef(null);
  const optionsButton = useRef(null);
  const markerTimer = useRef(null);
  const pageRefs = useRef({});
  const projectId = project?.id;
  const url = projectId && pdfFile ? api.pdfUrl(projectId, pdfFile, pdfVersion) : null;
  const current = url && loaded?.projectId === projectId && loaded.file === pdfFile ? loaded : null;
  const pdfDoc = current?.doc;
  const numPages = pdfDoc?.numPages || 0;
  const loadFailed = !!url && loadFailure === url;
  const loading = !!url && !loadFailed && current?.url !== url;
  const scale = !current || !viewport ? null : typeof zoom === 'number' ? zoom : Math.min(
    viewport.width / current.size.width,
    zoom === 'page' ? viewport.height / current.size.height : Infinity,
    3,
  );
  const zoomScale = useRef(scale);
  zoomScale.current = scale;

  // Keep the last good preview visible while a new version is being compiled or loaded.
  useEffect(() => {
    if (!url) { setLoaded(null); return; }
    const abort = new AbortController();
    let task;
    let committed = false;
    (async () => {
      try {
        const res = await fetch(url, { signal: abort.signal });
        if (!res.ok) throw new Error('PDF not found');
        const data = await res.arrayBuffer();
        if (abort.signal.aborted) return;
        task = pdfjsLib.getDocument({ data });
        const doc = await task.promise;
        const firstPage = await doc.getPage(1);
        if (abort.signal.aborted) return;
        committed = true;
        setLoaded({ doc, url, projectId, file: pdfFile, size: firstPage.getViewport({ scale: 1 }) });
      } catch {
        if (!abort.signal.aborted) setLoadFailure(url);
      }
    })();
    return () => {
      abort.abort();
      if (!committed) task?.destroy().catch(() => {});
    };
  }, [url, projectId, pdfFile]);
  useEffect(() => () => { loaded?.doc.destroy().catch(() => {}); }, [loaded]);

  // Measure the scroll area after thumbnails, padding and scrollbars take their space.
  useEffect(() => {
    const scroll = scrollRef.current;
    const measure = () => {
      const css = getComputedStyle(scroll);
      const width = scroll.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const height = scroll.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      if (width > 0 && height > 0) {
        setViewport(v => v?.width === width && v.height === height ? v : { width, height });
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!optionsOpen) return;
    const closeOutside = (e) => { if (!optionsRef.current?.contains(e.target)) setOptionsOpen(false); };
    window.addEventListener('pointerdown', closeOutside);
    return () => window.removeEventListener('pointerdown', closeOutside);
  }, [optionsOpen]);

  useEffect(() => {
    setPage(p => Math.min(p, numPages || 1));
  }, [numPages]);

  // track current page while scrolling
  const onScroll = useCallback(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const mid = scroll.scrollTop + scroll.clientHeight * 0.35;
    let current = 1;
    for (const [pg, el] of Object.entries(pageRefs.current)) {
      if (el && el.offsetTop <= mid) current = parseInt(pg, 10);
    }
    setPage(current);
  }, []);

  const goToPage = useCallback((pg) => {
    const n = Math.min(Math.max(pg, 1), numPages || pg);
    const el = pageRefs.current[n];
    if (el && scrollRef.current) scrollRef.current.scrollTo({ top: el.offsetTop - 14, behavior: 'smooth' });
    setPage(n);
  }, [numPages]);

  function movePageInput() {
    if (pageInput && /^\d+$/.test(pageInput)) goToPage(Number(pageInput));
    setPageInput(null);
  }

  function changeZoom(delta) {
    if (scale != null) setZoom(Math.min(4, Math.max(0.1, scale + delta)));
  }

  const markPage = useCallback((marker) => {
    clearTimeout(markerTimer.current);
    setSyncMarker(marker);
    markerTimer.current = setTimeout(() => setSyncMarker(null), 3200);
  }, []);
  useEffect(() => () => clearTimeout(markerTimer.current), []);

  // ---------- forward sync (cursor → PDF) ----------
  useEffect(() => {
    const onForward = async () => {
      const st = useStore.getState();
      if (!st.project || !st.pdfFile || !st.activePath) return;
      const ed = window.__csleaf_editor;
      const pos = ed ? ed.getPosition() : { lineNumber: st.cursor.line, column: st.cursor.col };
      try {
        const r = await api.synctexView(st.project.id, {
          pdf: st.pdfFile, file: st.activePath, line: pos.lineNumber, col: pos.column,
        });
        if (r.available && r.match) {
          const top = r.top * (scale || 1);
          markPage({ page: r.page, line: { top: r.top, height: r.height || 8, left: r.left || 0, width: r.width || 0 } });
          // scroll so the target line sits in the middle of the viewport
          const el = pageRefs.current[r.page];
          if (el && scrollRef.current) {
            scrollRef.current.scrollTo({
              top: el.offsetTop + top - scrollRef.current.clientHeight / 2,
              behavior: 'smooth',
            });
            setPage(r.page);
          } else {
            goToPage(r.page);
          }
        } else if (r.available === false) {
          st.toast(st.tr('此 TeX 发行版没有提供 SyncTeX', 'SyncTeX is unavailable in this TeX distribution'), 'warn');
        }
      } catch {}
    };
    window.addEventListener('csleaf:forward-sync', onForward);
    return () => window.removeEventListener('csleaf:forward-sync', onForward);
  }, [scale, goToPage, markPage]);

  // ---------- PDF text search ----------
  const showMatch = useCallback((match) => {
    const el = pageRefs.current[match.page];
    const scroll = scrollRef.current;
    if (!el || !scroll) { goToPage(match.page); return; }
    const rect = match.rects[0];
    const zoom = zoomScale.current || 1;
    const left = el.offsetLeft + rect.left * zoom;
    scroll.scrollTo({
      top: el.offsetTop + rect.top * zoom - scroll.clientHeight / 3,
      left: left < scroll.scrollLeft || left + rect.width * zoom > scroll.scrollLeft + scroll.clientWidth
        ? Math.max(0, left - scroll.clientWidth / 4) : scroll.scrollLeft,
      behavior: 'smooth',
    });
    setPage(match.page);
  }, [goToPage]);

  useEffect(() => {
    if (!search.open) return;
    const q = searchText(search.query).trim();
    setSearch(s => ({ ...s, matches: [], current: -1, busy: !!q && !!pdfDoc }));
    if (!q || !pdfDoc) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const matches = [];
      for (let pg = 1; !cancelled && pg <= numPages && matches.length < 800; pg++) {
        try {
          const p = await pdfDoc.getPage(pg);
          const tc = await p.getTextContent();
          const vp = p.getViewport({ scale: 1 });
          for (const rects of findPageMatches(tc.items, q, vp, 800 - matches.length)) matches.push({ page: pg, rects });
        } catch {}
      }
      if (cancelled) return;
      setSearch(s => ({ ...s, matches, current: matches.length ? 0 : -1, busy: false }));
      if (matches.length) showMatch(matches[0]);
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search.query, search.open, pdfDoc, numPages, showMatch]);

  function navSearch(dir) {
    if (!search.matches.length) return;
    const current = (search.current + dir + search.matches.length) % search.matches.length;
    setSearch(s => ({ ...s, current }));
    showMatch(search.matches[current]);
  }
  const activeMatch = search.open ? search.matches[search.current] : null;

  function closeOptions(restoreFocus = false) {
    setOptionsOpen(false);
    if (restoreFocus) optionsButton.current?.focus();
  }

  function chooseOption(action) {
    return () => {
      closeOptions(true);
      action();
    };
  }

  function downloadPdf() {
    if (url) {
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfFile;
      a.click();
    }
  }

  // ---------- inverse sync (PDF → source) ----------
  const onPageDblClick = async (e, pageNo, canvas) => {
    const st = useStore.getState();
    if (!st.project || !st.pdfFile || !scale || loading || loadFailed) return;
    const rect = canvas.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / scale;
    const fy = (e.clientY - rect.top) / scale;
    try {
      const r = await api.synctexEdit(st.project.id, { pdf: st.pdfFile, page: pageNo, x: fx, y: fy });
      if (r.match && r.file) {
        await st.goToSource(r.file, r.line, r.column);
      }
    } catch {}
  };

  const running = compileState.running;
  const title = current?.file || pdfFile || 'PDF';
  const failed = !running && !loading && (loadFailed || compileState.phase === 'error' || compileState.result?.ok === false);
  const outdated = failed && (loadFailed || compileState.phase === 'error' || !compileState.result?.pdf);
  const maximizeLabel = maximized ? tr('还原 PDF 面板', 'Restore PDF pane') : tr('最大化 PDF 面板', 'Maximize PDF pane');

  return (
    <>
      <div className="pdf-toolbar" lang={lang}>
        <span className="pdf-title" title={title}>{title}</span>
        {pdfDoc && (
          <div className="pdf-toolbar-controls">
            <div className="pdf-control-group" role="group" aria-label={tr('页码', 'Page navigation')}>
              <button type="button" className="icon-btn" title={tr('上一页', 'Previous page')} onClick={() => goToPage(page - 1)} disabled={page <= 1}><ArrowLeftIcon /></button>
              <input className="page-input" aria-label={tr('跳转页码', 'Go to page')} inputMode="numeric"
                value={pageInput ?? page} onFocus={e => e.target.select()}
                onChange={e => setPageInput(e.target.value)} onBlur={movePageInput}
                onKeyDown={e => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') { e.stopPropagation(); setPageInput(null); }
                }} />
              <span className="page-ind">/ {numPages}</span>
              <button type="button" className="icon-btn" title={tr('下一页', 'Next page')} onClick={() => goToPage(page + 1)} disabled={page >= numPages}><ArrowRightIcon /></button>
            </div>
            <div className="pdf-control-group" role="group" aria-label={tr('缩放', 'Zoom')}>
              <button type="button" className="icon-btn" title={tr('缩小', 'Zoom out')} onClick={() => changeZoom(-0.15)} disabled={scale == null || scale <= 0.1}><ZoomOutIcon /></button>
              <span className="page-ind pdf-zoom-ind">{scale ? Math.round(scale * 100) + '%' : '…'}</span>
              <button type="button" className="icon-btn" title={tr('放大', 'Zoom in')} onClick={() => changeZoom(0.15)} disabled={scale == null || scale >= 4}><ZoomInIcon /></button>
              <button type="button" className={'icon-btn' + (zoom === 'width' ? ' active' : '')} aria-pressed={zoom === 'width'}
                title={t('fitWidth')} onClick={() => setZoom('width')}><ChevronsIcon className="pdf-fit-width-icon" /></button>
            </div>
          </div>
        )}
        <div className="pdf-toolbar-tools">
          {pdfDoc && <>
            <button type="button" className={'icon-btn' + (thumbsOpen ? ' active' : '')} aria-pressed={thumbsOpen}
              title={t('thumbnails')} onClick={() => setThumbsOpen(o => !o)}><ListIcon /></button>
            <button type="button" className={'icon-btn' + (search.open ? ' active' : '')} aria-pressed={search.open}
              title={tr('在 PDF 中搜索', 'Search in PDF')} onClick={() => setSearch(s => ({ ...s, open: !s.open }))}><SearchIcon /></button>
            <div ref={optionsRef} className="pdf-options" onKeyDown={e => {
              if (e.key === 'Escape' && optionsOpen) { e.stopPropagation(); closeOptions(true); }
            }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) closeOptions(); }}>
              <button type="button" ref={optionsButton} className={'icon-btn' + (optionsOpen ? ' active' : '')} aria-expanded={optionsOpen}
                title={tr('PDF 选项', 'PDF options')} onClick={() => setOptionsOpen(open => !open)}>
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>
              </button>
              {optionsOpen && <div className="dropdown-menu pdf-options-menu">
                <button type="button" className={zoom === 'page' ? 'dropdown-item selected' : 'dropdown-item'} aria-pressed={zoom === 'page'}
                  onClick={chooseOption(() => setZoom('page'))}><MaximizeIcon />{t('fitPage')}</button>
                <button type="button" className="dropdown-item" disabled={loading || outdated}
                  onClick={chooseOption(() => window.dispatchEvent(new CustomEvent('csleaf:forward-sync')))}><CrosshairIcon />{t('syncCursor')}</button>
                <button type="button" className={prefs.autoSync ? 'dropdown-item selected' : 'dropdown-item'} aria-pressed={prefs.autoSync}
                  onClick={chooseOption(() => useStore.getState().setPref('autoSync', !prefs.autoSync))}>
                  <CrosshairIcon />{tr('编译后自动定位', 'Sync cursor after compile')}
                </button>
                <button type="button" className={prefs.pdfDark ? 'dropdown-item selected' : 'dropdown-item'} aria-pressed={prefs.pdfDark}
                  onClick={chooseOption(() => useStore.getState().setPref('pdfDark', !prefs.pdfDark))}><MoonIcon />{tr('PDF 夜间模式', 'PDF night mode')}</button>
                <button type="button" className="dropdown-item" onClick={chooseOption(downloadPdf)} disabled={loading || outdated}><DownloadIcon />{t('download')}</button>
                {!isGuest && (
                  <button type="button" className="dropdown-item" disabled={loading || outdated} onClick={chooseOption(() => {
                    api.openPdf(projectId, pdfFile).catch(e => useStore.getState().toast(e.message, 'error'));
                  })}><ExternalIcon />{tr('用系统 PDF 阅读器打开', 'Open in the system PDF viewer')}</button>
                )}
              </div>}
            </div>
          </>}
          <button type="button" className="icon-btn" title={maximizeLabel} onClick={() => toggleMaximize('pdf')}>
            {maximized ? <MinimizeIcon /> : <MaximizeIcon />}
          </button>
        </div>
      </div>

      {pdfDoc && search.open && (
        <div className="pdf-searchbar">
          <SearchIcon width={13} height={13} style={{ color: 'var(--text2)' }} />
          <input autoFocus aria-label={tr('在 PDF 中搜索', 'Search in PDF')} placeholder={t('findPlaceholder')} value={search.query}
            onChange={e => setSearch(s => ({ ...s, query: e.target.value }))}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); navSearch(e.shiftKey ? -1 : 1); }
              if (e.key === 'Escape') { e.stopPropagation(); setSearch(s => ({ ...s, open: false })); }
            }} spellCheck={false} />
          <span className="page-ind" role="status">
            {search.busy ? '…' : search.matches.length
              ? (search.current + 1) + ' / ' + search.matches.length
              : search.query ? t('noMatches') : ''}
          </span>
          <button type="button" className="icon-btn" title={tr('上一个匹配项', 'Previous match')} disabled={!search.matches.length} onClick={() => navSearch(-1)}><ArrowLeftIcon /></button>
          <button type="button" className="icon-btn" title={tr('下一个匹配项', 'Next match')} disabled={!search.matches.length} onClick={() => navSearch(1)}><ArrowRightIcon /></button>
          <button type="button" className="icon-btn" title={tr('关闭 PDF 搜索', 'Close PDF search')} onClick={() => setSearch(s => ({ ...s, open: false }))}><CloseIcon /></button>
        </div>
      )}

      {pdfDoc && (running || loading || failed) && (
        <div className={'pdf-notice' + (failed ? ' is-error' : '')} role="status">
          {running ? t('compilingPdf') : loading ? t('loading') : loadFailed
            ? tr('无法加载新 PDF，正在显示上一次预览。', 'Could not load the new PDF. Showing the previous preview.')
            : outdated ? tr('编译失败，正在显示上一次预览。', 'Compilation failed. Showing the previous preview.') : t('compileWarn')}
        </div>
      )}
      <div className={'pdf-body' + (prefs.pdfDark ? ' dark' : '')}>
        {thumbsOpen && pdfDoc && numPages > 0 && (
          <div className="pdf-thumbs" role="group" aria-label={t('thumbnails')}>
            {Array.from({ length: numPages }, (_, i) => i + 1).map(pg => (
              <PdfThumb key={pg} doc={pdfDoc} pageNo={pg} label={tr('第 ' + pg + ' 页', 'Page ' + pg)}
                active={pg === page} onClick={() => goToPage(pg)} />
            ))}
          </div>
        )}
        <div className="pdf-scroll" ref={scrollRef} onScroll={onScroll}>
          {pdfDoc && scale != null ? (
            Array.from({ length: numPages }, (_, i) => i + 1).map(pg => (
              <PdfPage key={pg} doc={pdfDoc} pageNo={pg} scale={scale} initialSize={current.size}
                lineMarker={syncMarker?.page === pg ? syncMarker.line : null}
                matchRects={activeMatch?.page === pg ? activeMatch.rects : null}
                refFn={el => { pageRefs.current[pg] = el; }}
                onDblClick={onPageDblClick} />
            ))
          ) : (
            <EmptyState t={t} tr={tr} running={running} loading={loading || !!pdfDoc}
              loadFailed={loadFailed} result={compileState.result} />
          )}
        </div>
      </div>
    </>
  );
}


function EmptyState({ t, tr, running, loading, loadFailed, result }) {
  const errors = result?.log?.errors || [];
  return (
    <div className="pdf-empty" role="status">
      {running ? (
        <span className="pulse">{t('compilingPdf')}</span>
      ) : loading ? (
        <span className="pulse">{t('loading')}</span>
      ) : loadFailed || result?.ok === false ? (
        <>
          <AlertIcon />
          <strong>{loadFailed ? tr('无法打开 PDF 预览', 'Could not open the PDF preview') : t('compileFailed')}</strong>
          <div className="pdf-error-list">
            {errors.slice(0, 6).map((e, i) => (
              <div key={i} style={{ marginBottom: 8 }}>
                <div>{e.message}</div>
                {e.file && <div style={{ color: 'var(--text2)', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{e.file}{e.line ? `:${e.line}` : ''}</div>}
              </div>
            ))}
          </div>
          {loadFailed && <button type="button" className="btn small" onClick={() => useStore.getState().compile(false, { force: true })}>
            {tr('重新编译', 'Rebuild')}
          </button>}
        </>
      ) : (
        <>
          <FileIcon />
          <div>{t('noPdf')}</div>
          <kbd>Ctrl+Enter</kbd>
        </>
      )}
    </div>
  );
}

/** Single thumbnail (lazy-rendered). */
function PdfThumb({ doc, pageNo, label, active, onClick }) {
  const ref = React.useRef(null);

  React.useEffect(() => {
    let cancelled = false;
    let renderTask;
    const button = ref.current;
    const observer = new IntersectionObserver(async (entries) => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      try {
        const page = await doc.getPage(pageNo);
        if (cancelled) return;
        const canvas = button.querySelector('canvas');
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 64 * renderMultiplier() / base.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
        await renderTask.promise;
      } catch { /* document replaced or thumbnail no longer visible */ }
    }, { root: button.closest('.pdf-thumbs'), rootMargin: '150px 0px' });
    observer.observe(button);
    return () => { cancelled = true; observer.disconnect(); renderTask?.cancel(); };
  }, [doc, pageNo]);

  return (
    <button type="button" ref={ref} className={`pdf-thumb ${active ? 'active' : ''}`} title={label} aria-current={active ? 'page' : undefined} onClick={onClick}>
      <span className="pdf-thumb-page"><canvas width="1" height="1" /></span>
      <span className="pdf-thumb-num">{pageNo}</span>
    </button>
  );
}

class PdfPage extends React.Component {
  constructor(props) {
    super(props);
    this.canvasRef = React.createRef();
    this.wrapRef = React.createRef();
    this.renderToken = 0;
    this.state = { size: null, measuredDoc: null };
  }

  componentDidMount() {
    this.observer = new IntersectionObserver((entries) => {
      const isNearby = entries.some(e => e.isIntersecting);
      if (isNearby && !this.isNearby) this.renderPage();
      this.isNearby = isNearby;
    }, { root: this.wrapRef.current?.closest('.pdf-scroll'), rootMargin: '700px 0px' });
    this.observer.observe(this.wrapRef.current);
  }

  componentDidUpdate(prevProps) {
    if (this.isNearby && (prevProps.scale !== this.props.scale || prevProps.doc !== this.props.doc)) {
      this.renderPage();
    }
  }

  componentWillUnmount() {
    this.observer.disconnect();
    this.isNearby = false;
    this.renderToken++;
    this.renderTask?.cancel();
  }

  /** Serialize renders: never two pdf.js tasks on the same canvas at once. */
  renderPage() {
    const token = ++this.renderToken;
    this.renderTask?.cancel();
    this._queue = Promise.resolve(this._queue)
      .catch(() => {})
      .then(() => (token === this.renderToken ? this.doRender(token) : null));
    return this._queue;
  }

  async doRender(token) {
    const { doc, pageNo, scale } = this.props;
    try {
      const page = await doc.getPage(pageNo);
      if (token !== this.renderToken) return;
      const canvas = this.canvasRef.current;
      if (!canvas) return;
      if (this.state.measuredDoc !== doc) this.setState({ size: page.getViewport({ scale: 1 }), measuredDoc: doc });
      const viewport = page.getViewport({ scale: scale * renderMultiplier() });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      this.renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await this.renderTask.promise;
    } catch (e) { /* render cancelled */ }
  }

  render() {
    const { doc, initialSize, lineMarker: line, matchRects, scale } = this.props;
    const size = this.state.measuredDoc === doc ? this.state.size : initialSize;
    return (
      <div className="pdf-page-wrap" ref={el => { this.wrapRef.current = el; this.props.refFn(el); }}
        style={{ width: Math.floor(size.width * scale), height: Math.floor(size.height * scale) }}
        onDoubleClick={(e) => {
          if (this.canvasRef.current) this.props.onDblClick(e, this.props.pageNo, this.canvasRef.current);
        }}>
        <canvas ref={this.canvasRef} />
        {line && (
          <div className="sync-marker" style={{
            top: line.top * scale,
            height: Math.max(line.height * scale, 6),
            left: Math.max(line.left * scale - 3, 0),
            width: Math.max(line.width * scale, 90),
          }} />
        )}
        {matchRects?.map((match, i) => (
          <div key={i} className="pdf-match" style={{
            left: match.left * scale, top: match.top * scale,
            width: match.width * scale, height: Math.max(match.height * scale, 8),
          }} />
        ))}
      </div>
    );
  }
}
