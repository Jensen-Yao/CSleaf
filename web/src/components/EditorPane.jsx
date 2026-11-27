import React, { useEffect, useRef, useState } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { useStore, isPreviewable } from '../lib/store';
import { registerLatex } from '../lib/latex/language.js';
import { countWords, parseOutline } from '../lib/latex/analyze.js';
import { quickFix } from '../lib/diagnostics.js';
import { pathOfModel } from '../lib/markers.js';
import { FileIcon, CloseIcon, MaximizeIcon, MinimizeIcon, EyeIcon, CodeIcon, AlertIcon } from './Icons.jsx';
import { EditorContextMenu, FindReplaceBar, openContextMenu } from './EditorContextMenu.jsx';
import FilePreview, { previewKind } from './FilePreview.jsx';
import { snippetFor } from '../lib/snippets.js';

// bundle monaco locally (offline-friendly, CDN-free)
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
self.MonacoEnvironment = { getWorker: () => new editorWorker() };
loader.config({ monaco });

window.__csleaf_monaco = monaco; // debugging / test handle
let registered = false;
let collabLib = null;
const loadCollab = () => (collabLib ||= import('../lib/collab.js'));

export function languageOf(name) {
  const e = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  if (['tex', 'sty', 'cls', 'tikz', 'ltx', 'dtx', 'cfg', 'def', 'clo', 'fd'].includes(e)) return 'latex';
  if (['md', 'markdown'].includes(e)) return 'markdown';
  if (e === 'json') return 'json';
  if (['yaml', 'yml'].includes(e)) return 'yaml';
  if (['html', 'htm'].includes(e)) return 'html';
  if (e === 'py') return 'python';
  if (e === 'js') return 'javascript';
  if (e === 'ts') return 'typescript';
  if (e === 'css') return 'css';
  if (e === 'xml') return 'xml';
  if (e === 'sh') return 'shell';
  if (e === 'sql') return 'sql';
  return 'plaintext';
}

/** Quick-fix light bulb + AI entry points, registered once. */
function registerActions() {
  monaco.languages.registerCodeActionProvider('latex', {
    provideCodeActions(model, range) {
      const s = useStore.getState();
      const path = pathOfModel(model);
      const src = model.getValue();
      const actions = [];
      for (const m of s.diagnostics.lint[path] || []) {
        if (m.severity === 'hint') continue;
        if ((m.endLine || m.line) < range.startLineNumber || m.line > range.endLineNumber) continue;
        for (const f of quickFix(m, s.tr, src)) {
          if (f.run) {
            actions.push({ title: f.title, kind: 'quickfix', diagnostics: [], run: () => runFix(f.run) });
          } else {
            actions.push({ title: f.title, kind: 'quickfix', diagnostics: [], edit: { edits: f.edits.map((e) => ({ resource: model.uri, textEdit: e })) } });
          }
        }
        if (actions.length) break;
      }
      return { actions: actions.slice(0, 4), dispose() {} };
    },
  });
}

function runFix(run) {
  const s = useStore.getState();
  if (run === 'set-compiler:xelatex') { s.setCompiler('xelatex'); s.toast(s.tr('编译器已切换为 xelatex', 'Compiler switched to xelatex'), 'success'); }
}

/** Number of problems across the project (tab-strip badge). */
const issueCount = (s) => {
  let n = 0;
  for (const arr of Object.values(s.diagnostics.lint)) n += arr.filter((m) => m.severity !== 'hint').length;
  const r = s.compileState.result;
  if (r?.log) n += (r.log.errors?.length || 0);
  return n;
};

export default function EditorPane() {
  const tabs = useStore(s => s.tabs);
  const activePath = useStore(s => s.activePath);
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const closeTab = useStore(s => s.closeTab);
  const moveTab = useStore(s => s.moveTab);
  const setTabView = useStore(s => s.setTabView);
  const toggleMaximize = useStore(s => s.toggleMaximize);
  const collabGen = useStore(s => s.collabGen);
  const maximized = useStore(s => s.layout.maximize === 'editor');
  const issues = useStore(issueCount);
  const [dragPath, setDragPath] = useState(null);
  const [dropIdx, setDropIdx] = useState(null);
  const [fileDrag, setFileDrag] = useState(false);
  const hostRef = useRef(null);

  const activeTab = tabs.find(tb => tb.path === activePath);
  const canToggle = !!activeTab && !activeTab.binary && ['md', 'html', 'csv'].includes(previewKind(activeTab.path));

  const hasPayload = (e) => {
    const types = e.dataTransfer?.types || [];
    return [...types].includes('application/x-csleaf-file') || [...types].includes('Files');
  };
  const onDragOver = (e) => {
    if (!hasPayload(e) || !activeTab || activeTab.binary) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!fileDrag) setFileDrag(true);
  };
  const onDrop = async (e) => {
    if (!hasPayload(e)) return;
    e.preventDefault();
    setFileDrag(false);
    if (!activeTab || activeTab.binary) return;
    const internal = e.dataTransfer.getData('application/x-csleaf-file');
    const files = [...(e.dataTransfer.files || [])];
    const st = useStore.getState();
    if (internal) { insert(activePath, snippetFor(internal)); return; }
    if (files.length) {
      try {
        const saved = await st.uploadFiles('', files);
        for (const p of saved) insert(activePath, snippetFor(p));
      } catch (err) { st.toast(err.message, 'error'); }
    }
  };

  return (
    <>
      <div className="editor-tabs" onDragOver={(e) => { if (dragPath) e.preventDefault(); }}>
        {tabs.map((tb, i) => (
          <div key={tb.path}
            draggable
            onDragStart={(e) => { setDragPath(tb.path); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tb.path); }}
            onDragEnd={() => { setDragPath(null); setDropIdx(null); }}
            onDragOver={(e) => { if (!dragPath) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropIdx !== i) setDropIdx(i); }}
            onDragLeave={() => setDropIdx((d) => (d === i ? null : d))}
            onDrop={(e) => { if (!dragPath) return; e.preventDefault(); e.stopPropagation(); moveTab(dragPath, i); setDragPath(null); setDropIdx(null); }}
            className={`editor-tab ${tb.path === activePath ? 'active' : ''} ${dropIdx === i ? 'drop-target' : ''} ${dragPath === tb.path ? 'dragging' : ''}`}
            onClick={() => useStore.getState().setActive(tb.path)}
            onDoubleClick={() => closeTab(tb.path)}
            onAuxClick={(e) => { if (e.button === 1) closeTab(tb.path); }}>
            <FileIcon className="fileicon" style={{ color: fileIconColor(tb.name) }} />
            <span>{tb.name}</span>
            {tb.dirty && <span className="dot" title={t('unsavedDot')} />}
            {tb.view === 'preview' && <EyeIcon width={11} height={11} style={{ opacity: 0.6 }} />}
            <span className="close" onClick={(e) => { e.stopPropagation(); closeTab(tb.path); }}>
              <CloseIcon />
            </span>
          </div>
        ))}
        <div style={{ flex: 1 }} />
        {issues > 0 && (
          <button className="issues-badge" title={tr('打开问题面板', 'Open the problems panel')}
            onClick={() => useStore.getState().setLayout({ logOpen: true })}>
            <AlertIcon width={12} height={12} /> {issues}
          </button>
        )}
        {canToggle && (
          <div className="seg-toggle" style={{ marginRight: 4 }}>
            <button className={activeTab.view === 'source' ? 'on' : ''} onClick={() => setTabView(activeTab.path, 'source')} title={tr('查看源码', 'Source')}><CodeIcon width={13} height={13} /></button>
            <button className={activeTab.view === 'preview' ? 'on' : ''} onClick={() => setTabView(activeTab.path, 'preview')} title={tr('预览', 'Preview')}><EyeIcon width={13} height={13} /></button>
          </div>
        )}
        <button className="icon-btn" style={{ width: 26, height: 26 }} title={maximized ? tr('还原', 'Restore') : tr('最大化此面板', 'Maximize this pane')} onClick={() => toggleMaximize('editor')}>
          {maximized ? <MinimizeIcon width={13} height={13} /> : <MaximizeIcon width={13} height={13} />}
        </button>
      </div>
      <div className="editor-host" ref={hostRef} onDragOver={onDragOver}
        onDragLeave={(e) => { if (!hostRef.current?.contains(e.relatedTarget)) setFileDrag(false); }} onDrop={onDrop}>
        {activeTab ? (
          activeTab.view === 'preview' ? (
            <FilePreview tab={activeTab} />
          ) : (
            <MonacoForTab key={`${activeTab.path}:${collabGen}`} tab={activeTab} />
          )
        ) : (
          <div className="empty-editor">
            <FileIcon />
            <div>Ctrl+P · {t('quickOpen')}</div>
          </div>
        )}
        {fileDrag && (
          <div className="drop-overlay">
            <div className="drop-overlay-card">
              <span style={{ fontSize: 22 }}>⤵</span>
              {tr('松开：文件拖入 → 在光标处插入引用；外部文件 → 上传到项目', 'Drop: project file → insert a reference at the cursor; external file → upload')}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function insert(path, text) {
  import('../lib/markers.js').then((m) => {
    if (!m.insertAtCursor(path, text)) useStore.getState().toast(useStore.getState().tr('请先在编辑器中放置光标', 'Place the cursor in the editor first'), 'warn');
  });
}

function fileIconColor(name) {
  if (/\.tex$/i.test(name)) return '#5ec8a0';
  if (/\.bib$/i.test(name)) return '#d8a657';
  if (/\.(md|markdown)$/i.test(name)) return '#7dd3fc';
  if (/\.(png|jpe?g|gif|pdf|svg)$/i.test(name)) return '#f472b6';
  return 'var(--text2)';
}

function MonacoForTab({ tab }) {
  const theme = useStore(s => s.theme);
  const editorPrefs = useStore(s => s.editor);
  const collabActive = useStore(s => s.collab.active);
  const viewOnly = useStore(s => !s.collab.isOwner && s.collab.mode === 'view');
  const editorRef = useRef(null);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [findState, setFindState] = useState({ open: false, mode: 'find' });
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(collabActive);
  const cleanupRef = useRef(null);

  useEffect(() => { if (!registered) { registerLatex(monaco); registerActions(); registered = true; } }, []);
  useEffect(() => () => { cleanupRef.current?.(); cleanupRef.current = null; }, []);

  // reveal-line (outline / problems / search)
  useEffect(() => {
    const onReveal = (e) => {
      const ed = editorRef.current;
      if (!ed) return;
      ed.revealLineInCenter(e.detail.line ?? e.detail);
      ed.setPosition({ lineNumber: e.detail.line ?? e.detail, column: e.detail.column || 1 });
      ed.focus();
    };
    window.addEventListener('csleaf:reveal-line', onReveal);
    return () => window.removeEventListener('csleaf:reveal-line', onReveal);
  }, []);

  useEffect(() => {
    const onJump = (e) => {
      if (e.detail.path !== tab.path) {
        useStore.getState().openFile(e.detail.path, true).then(() => {
          setTimeout(() => window.dispatchEvent(new CustomEvent('csleaf:reveal-line', { detail: { line: e.detail.line, column: e.detail.column || 1 } })), 250);
        });
      } else {
        window.dispatchEvent(new CustomEvent('csleaf:reveal-line', { detail: { line: e.detail.line, column: e.detail.column || 1 } }));
      }
    };
    window.addEventListener('csleaf:synctex-jump', onJump);
    return () => window.removeEventListener('csleaf:synctex-jump', onJump);
  }, [tab.path]);

  // read-only when the share is view-only
  useEffect(() => { editorRef.current?.updateOptions({ readOnly: viewOnly }); }, [viewOnly, ready]);

  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <Editor
        path={tab.path}
        keepCurrentModel
        defaultValue={tab.content}
        language={languageOf(tab.name)}
        theme={theme === 'dark' ? 'csleaf-dark' : 'csleaf-light'}
        onMount={(editor) => {
          editorRef.current = editor;
          window.__csleaf_editor = editor;

          editor.updateOptions({ contextmenu: false, readOnly: viewOnly || collabActive });
          try {
            const fc = editor.getContribution('editor.contrib.findController');
            if (fc) fc.start = () => {};   // neutralize built-in Ctrl+F/H widget
          } catch {}
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyF, () => setFindState(s => ({ ...s, open: true, mode: 'find' })));
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyH, () => setFindState(s => ({ ...s, open: true, mode: 'replace' })));
          const dom = editor.getDomNode();
          if (dom) dom.addEventListener('contextmenu', openContextMenu(setCtxMenu, editor));
          useStore.setState({
            findBarApi: {
              open: (mode) => setFindState(s => ({ ...s, open: true, mode })),
              set: setFindState,
            },
          });
          setReady(true);

          editor.onDidChangeCursorPosition((e) => {
            useStore.getState().setCursor({ line: e.position.lineNumber, col: e.position.column });
          });
          editor.onDidChangeModelContent(() => {
            const value = editor.getValue();
            useStore.getState().updateContent(tab.path, value);
            useStore.getState().setOutline(parseOutline(value));
            useStore.getState().setWordCount(countWords(value));
          });
          useStore.getState().setOutline(parseOutline(editor.getValue()));
          useStore.getState().setWordCount(countWords(editor.getValue()));
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => { useStore.getState().compile(); });
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => { useStore.getState().compile(false, { force: true }); });
          editor.addAction({
            id: 'csleaf.forward-sync', label: 'SyncTeX: cursor → PDF',
            keybindings: [monaco.KeyMod.Alt | monaco.KeyCode.KeyS],
            run: () => window.dispatchEvent(new CustomEvent('csleaf:forward-sync')),
          });
          // markers computed while this model was closed
          setTimeout(() => useStore.getState().applyMarkers(), 0);

          if (collabActive && !tab.binary) {
            // collaborative editing: bind the model to the shared document
            let alive = true; let handle = null;
            loadCollab().then((c) => {
              if (!alive) return;
              const st = useStore.getState();
              const session = c.getSession(st.project.id, tab.path);
              const bind = () => {
                if (!alive || !editorRef.current) return;
                handle?.destroy();
                handle = c.bindEditor(session, editor, { readOnly: viewOnly });
                setSyncing(false);
                useStore.getState().updateContent(tab.path, editor.getValue());
                useStore.getState().applyMarkers();
              };
              if (session.synced) bind();
              else setSyncing(true);
              const offSynced = session.on('synced', bind);
              const offStatus = session.on('status', (s) => setSyncing(s !== 'online' && !session.synced));
              cleanupRef.current = () => { alive = false; offSynced(); offStatus(); handle?.destroy(); c.release(session); };
            });
          }
        }}
        options={{
          fontSize: editorPrefs.fontSize,
          fontFamily: 'var(--font-mono)',
          fontLigatures: true,
          wordWrap: editorPrefs.wordWrap ? 'on' : 'off',
          minimap: { enabled: editorPrefs.minimap, scale: 1 },
          lineHeight: 1.7,
          padding: { top: 14, bottom: 40 },
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          renderLineHighlight: 'all',
          scrollBeyondLastLine: true,
          automaticLayout: true,
          tabSize: 2,
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
          stickyScroll: { enabled: false },
          quickSuggestions: { other: true, comments: false, strings: true },
          suggestSelection: 'first',
          snippetsuggest: 'inline',
          lightbulb: { enabled: 'on' },
        }}
      />
      {syncing && (
        <div className="sync-badge"><span className="spin" style={{ width: 12, height: 12, display: 'inline-block' }}>◌</span> {useStore.getState().tr('正在同步协作内容…', 'Syncing…')}</div>
      )}
      <FindReplaceBar state={findState} setState={setFindState} editor={ready ? editorRef.current : null} />
      <EditorContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} editor={ready ? editorRef.current : null} />
    </div>
  );
}
