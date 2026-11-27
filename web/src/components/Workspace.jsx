import React, { useEffect, useRef } from 'react';
import { useStore } from '../lib/store';
import TopBar from './TopBar.jsx';
import SideBar from './SideBar.jsx';
import EditorPane from './EditorPane.jsx';
import PdfViewer from './PdfViewer.jsx';
import LogPanel from './LogPanel.jsx';
import StatusBar from './StatusBar.jsx';

const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));

export default function Workspace() {
  const bodyRef = useRef(null);
  const layout = useStore(s => s.layout);
  const setLayout = useStore(s => s.setLayout);
  const { preset, maximize } = layout;

  // global keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const s = useStore.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape' && s.layout.maximize) { s.maximize(null); return; }
      if (e.altKey && !ctrl && /^([1-5])$/.test(e.key)) { e.preventDefault(); s.setPreset(['three', 'split', 'left', 'editor', 'pdf'][Number(e.key) - 1]); return; }
      if (!ctrl) return;
      const key = e.key.toLowerCase();
      if (key === 's') { e.preventDefault(); s.saveAll(); }
      else if (key === 'enter' && e.shiftKey) { e.preventDefault(); s.compile(false, { force: true }); }
      else if (key === 'enter') { e.preventDefault(); s.compile(); }
      else if (key === 'p' && e.shiftKey) { e.preventDefault(); s.openModal('palette'); }
      else if (key === 'f' && e.shiftKey) { e.preventDefault(); s.openModal('search'); }
      else if (key === 'p') { e.preventDefault(); s.openModal('quickopen'); }
      else if (key === 'b') { e.preventDefault(); s.togglePanel('sidebar'); }
      else if (key === 'e' && e.shiftKey) { e.preventDefault(); s.togglePanel('preview'); }
      else if (key === 'j') { e.preventDefault(); s.togglePanel('log'); }
      else if (key === 'h' && e.shiftKey) { e.preventDefault(); s.setSidebarTab('history'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // refresh the tree when the window regains focus (catch external file changes)
  useEffect(() => {
    const onFocus = () => useStore.getState().refreshTree();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const startDrag = (kind) => (e) => {
    e.preventDefault();
    const body = bodyRef.current;
    if (!body) return;
    const rect = body.getBoundingClientRect();
    const sidebarW = layout.sidebarOpen ? layout.sidebarWidth + 5 : 0;
    const logH = layout.logOpen ? layout.logHeight + 5 : 0;
    const onMove = (ev) => {
      if (kind === 'sidebar') setLayout({ sidebarWidth: clamp(ev.clientX - rect.left, 170, Math.min(520, rect.width - 420)) });
      else if (kind === 'preview') setLayout({ previewWidth: clamp(rect.right - ev.clientX, 300, rect.width - sidebarW - 360) });
      else if (kind === 'preview-left') setLayout({ previewWidth: clamp(ev.clientX - rect.left - sidebarW, 300, rect.width - 360) });
      else if (kind === 'preview-h') setLayout({ previewHeight: clamp(rect.bottom - ev.clientY - logH, 160, rect.height - logH - 180) });
      else if (kind === 'log') setLayout({ logHeight: clamp(rect.bottom - ev.clientY, 100, rect.height - 180) });
    };
    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    document.body.style.cursor = kind === 'preview-h' || kind === 'log' ? 'row-resize' : 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const resetDrag = (kind) => () => {
    if (kind === 'sidebar') setLayout({ sidebarWidth: 250 });
    else if (kind === 'preview' || kind === 'preview-left') setLayout({ previewWidth: 520 });
    else if (kind === 'preview-h') setLayout({ previewHeight: 340 });
    else if (kind === 'log') setLayout({ logHeight: 200 });
  };
  const splitter = (kind) => (
    <div className={`splitter ${kind === 'preview-h' || kind === 'log' ? 'h' : ''}`} onMouseDown={startDrag(kind)} onDoubleClick={resetDrag(kind)} title="拖动调整 · 双击复位">
      <span className="grip" />
    </div>
  );

  if (maximize) {
    const pane = maximize === 'sidebar' ? <div className="pane sidebar" style={{ width: '100%' }}><SideBar /></div>
      : maximize === 'pdf' ? <div className="pane pdf-pane" style={{ width: '100%' }}><PdfViewer /></div>
      : <div className="pane editor-pane" style={{ flex: 1 }}><EditorPane /></div>;
    return (
      <div className="workspace">
        <TopBar />
        <div className="workspace-body">{pane}</div>
        <StatusBar />
      </div>
    );
  }

  const showSidebar = layout.sidebarOpen;
  const showPdf = layout.previewOpen && preset !== 'editor';
  const showEditor = preset !== 'pdf';
  const pdfPane = <div className="pane pdf-pane" style={{ width: '100%', height: '100%' }}><PdfViewer /></div>;
  const editorPane = <div className="pane editor-pane" style={{ flex: 1, minWidth: 0 }}><EditorPane /></div>;

  return (
    <div className="workspace">
      <TopBar />
      <div className="workspace-body" ref={bodyRef}>
        {showSidebar && (
          <>
            <div className="pane sidebar" style={{ width: layout.sidebarWidth, flex: 'none' }}><SideBar /></div>
            {splitter('sidebar')}
          </>
        )}
        {preset === 'left' && showPdf && (
          <>
            <div className="pane pdf-pane" style={{ width: layout.previewWidth, flex: 'none' }}><PdfViewer /></div>
            {splitter('preview-left')}
          </>
        )}
        {preset === 'split' && showPdf && showEditor ? (
          <div className="ws-col">
            <div className="ws-cell" style={{ height: `calc(100% - ${layout.previewHeight}px - 5px)` }}>{editorPane}</div>
            {splitter('preview-h')}
            <div className="ws-cell" style={{ height: layout.previewHeight }}>{pdfPane}</div>
          </div>
        ) : (
          showEditor && editorPane
        )}
        {preset !== 'left' && preset !== 'split' && showPdf && (
          <>
            {splitter('preview')}
            <div className="pane pdf-pane" style={{ width: layout.previewWidth, flex: 'none' }}><PdfViewer /></div>
          </>
        )}
      </div>
      {layout.logOpen && (
        <>
          {splitter('log')}
          <div className="log-panel" style={{ height: layout.logHeight }}>
            <LogPanel />
          </div>
        </>
      )}
      <StatusBar />
    </div>
  );
}
