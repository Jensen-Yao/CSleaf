import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { PANEL_SIZES, PRESETS, SIDEBAR_QUERY, useStore } from '../lib/store';
import TopBar from './TopBar.jsx';
import SideBar from './SideBar.jsx';
import EditorPane from './EditorPane.jsx';
import PdfViewer from './PdfViewer.jsx';
import LogPanel from './LogPanel.jsx';
import StatusBar from './StatusBar.jsx';

const COMPACT_QUERY = '(max-width: 699px)';

function useMedia(query) {
  return useSyncExternalStore(
    React.useCallback((onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }, [query]),
    () => window.matchMedia(query).matches,
  );
}

export default function Workspace() {
  const layout = useStore(s => s.layout);
  const setLayout = useStore(s => s.setLayout);
  const tr = useStore(s => s.tr);
  useStore(s => s.lang);
  const { preset, maximize, sidebarOpen, drawerOpen, previewOpen, logOpen, compactPane } = layout;
  const narrow = useMedia(SIDEBAR_QUERY);
  const compact = useMedia(COMPACT_QUERY);
  const sidebarRef = useRef(null);
  const stageRef = useRef(null);
  const pdfRef = useRef(null);
  const logRef = useRef(null);
  const workspaceRef = useRef(null);

  const useDrawer = narrow || preset === 'editor' || preset === 'pdf';
  const dockedSidebar = !maximize && sidebarOpen && !useDrawer;
  const openDrawer = !maximize && drawerOpen && useDrawer;
  const showSidebar = dockedSidebar || openDrawer || maximize === 'sidebar';
  const pdfEnabled = preset === 'pdf' || (preset !== 'editor' && previewOpen);
  const switchPanes = !maximize && compact && preset !== 'pdf' && pdfEnabled;
  const showEditor = maximize ? maximize === 'editor' : preset !== 'pdf' && (!switchPanes || compactPane === 'editor');
  const showPdf = maximize ? maximize === 'pdf' : pdfEnabled && (!switchPanes || compactPane === 'pdf');
  const split = showEditor && showPdf;
  const stacked = split && preset === 'split';
  const pdfLeft = split && preset === 'left';
  const showLog = logOpen && !maximize;

  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.isComposing) return;
      const s = useStore.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape' && !s.modal && !s.dialog) {
        if (s.layout.maximize) s.maximize(null);
        else if (s.layout.drawerOpen) s.setLayout({ drawerOpen: false });
        return;
      }
      if (e.altKey && !ctrl && /^[1-5]$/.test(e.key)) { e.preventDefault(); s.setPreset(PRESETS[Number(e.key) - 1]); return; }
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
    const onFocus = () => useStore.getState().refreshTree();
    const onUnload = (event) => {
      const { tabs, savingFiles } = useStore.getState();
      if (!savingFiles.length && !tabs.some(tab => tab.dirty)) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('focus', onFocus);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  // Bounds use the current rendered size so dragging starts where the divider is,
  // even when the saved preference was clamped for a smaller window.
  const stageSize = () => stageRef.current.getBoundingClientRect();
  const splitters = {
    sidebarWidth: { ref: sidebarRef, min: 176, max: () => Math.min(520, sidebarRef.current.parentElement.clientWidth - 660),
      sign: 1, label: tr('侧栏宽度', 'Sidebar width'), controls: 'project-sidebar' },
    previewWidth: { ref: pdfRef, min: 300, max: () => stageSize().width - 325,
      sign: pdfLeft ? 1 : -1, label: tr('PDF 宽度', 'PDF width'), controls: 'project-preview' },
    previewHeight: { ref: pdfRef, vertical: true, min: 0, max: () => stageSize().height * 0.55,
      sign: -1, label: tr('PDF 高度', 'PDF height'), controls: 'project-preview' },
    logHeight: { ref: logRef, vertical: true, min: 72, max: () => workspaceRef.current.clientHeight * 0.38,
      sign: -1, label: tr('问题面板高度', 'Problems panel height'), controls: 'project-problems' },
  };

  const splitter = (key) => {
    const { ref, vertical, min, max, sign, label, controls } = splitters[key];
    const axis = vertical ? 'clientY' : 'clientX';
    const size = () => ref.current.getBoundingClientRect()[vertical ? 'height' : 'width'];
    const resize = (value) => setLayout({ [key]: Math.round(Math.max(min, Math.min(max(), value))) });
    const reset = () => setLayout({ [key]: PANEL_SIZES[key] });
    const onPointerDown = (event) => {
      if (event.button !== 0) return;
      const divider = event.currentTarget;
      divider.focus({ preventScroll: true });
      const initial = size();
      const start = event[axis];
      const move = (next) => resize(initial + sign * (next[axis] - start));
      const stop = () => {
        divider.removeEventListener('pointermove', move);
        divider.classList.remove('dragging');
      };
      divider.setPointerCapture(event.pointerId);
      divider.classList.add('dragging');
      divider.addEventListener('pointermove', move);
      divider.addEventListener('lostpointercapture', stop, { once: true });
    };
    const onKeyDown = (event) => {
      const [decrease, increase] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
      if (event.key === 'Home') reset();
      else if (event.key === decrease || event.key === increase) resize(size() + (event.key === decrease ? -1 : 1) * sign * 16);
      else return;
      event.preventDefault();
    };
    return (
      <div className={`splitter ${vertical ? 'h' : ''}`} role="separator" tabIndex={0}
        aria-orientation={vertical ? 'horizontal' : 'vertical'} aria-label={label} aria-controls={controls}
        onPointerDown={onPointerDown} onDoubleClick={reset} onKeyDown={onKeyDown}
        title={tr('拖动或按方向键调整，双击或 Home 复位', 'Drag or use arrow keys to resize, double-click or press Home to reset')}>
        <span className="grip" />
      </div>
    );
  };

  const dismissDrawer = () => setLayout({ drawerOpen: false });

  return (
    <div className="workspace" ref={workspaceRef} style={{ '--log-height': `${layout.logHeight}px` }}>
      <TopBar sidebarVisible={showSidebar} />
      {switchPanes && (
        <div className="workspace-switcher" role="group" aria-label={tr('工作区视图', 'Workspace view')}>
          <button type="button" aria-controls="project-editor" aria-pressed={compactPane === 'editor'} onClick={() => setLayout({ compactPane: 'editor', drawerOpen: false })}>{tr('编辑器', 'Editor')}</button>
          <button type="button" aria-controls="project-preview" aria-pressed={compactPane === 'pdf'} onClick={() => setLayout({ compactPane: 'pdf', drawerOpen: false })}>PDF</button>
        </div>
      )}
      <div className="workspace-body" style={{ '--sidebar-width': `${layout.sidebarWidth}px` }}>
        {openDrawer && <div className="workspace-scrim" onClick={dismissDrawer} aria-hidden="true" />}
        <aside id="project-sidebar" aria-label={tr('项目侧栏', 'Project sidebar')} hidden={!showSidebar} ref={sidebarRef}
          className={`pane sidebar ${openDrawer ? 'sidebar-drawer' : dockedSidebar ? 'sidebar-docked' : 'sidebar-full'}`}>
          <SideBar onClose={openDrawer ? dismissDrawer : undefined} />
        </aside>
        {dockedSidebar && splitter('sidebarWidth')}
        <div ref={stageRef} hidden={maximize === 'sidebar'} inert={openDrawer ? '' : undefined} className={`workspace-stage ${stacked ? 'stage-stacked' : ''} ${pdfLeft ? 'stage-left' : ''}`}
          style={{ '--preview-width': `${layout.previewWidth}px`, '--preview-height': `${layout.previewHeight}px` }}>
          <div id="project-editor" className="pane editor-pane" hidden={!showEditor}><EditorPane /></div>
          {split && splitter(stacked ? 'previewHeight' : 'previewWidth')}
          <div id="project-preview" ref={pdfRef} className={`pane pdf-pane ${split ? 'pdf-split' : 'pdf-full'}`} hidden={!showPdf}><PdfViewer /></div>
        </div>
      </div>
      {showLog && (<>
        {splitter('logHeight')}
        <div id="project-problems" className="log-panel" ref={logRef}><LogPanel /></div>
      </>)}
      <StatusBar />
    </div>
  );
}
