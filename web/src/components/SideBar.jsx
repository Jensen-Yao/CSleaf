import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { parseOutline } from '../lib/latex/analyze.js';
import AiPanel from './AiPanel.jsx';
import HistoryPanel from './HistoryPanel.jsx';
import {
  FileIcon, FolderIcon, ChevronIcon, FilePlusIcon, FolderPlusIcon, UploadIcon,
  ListIcon, BibIcon, TrashIcon, EditIcon, DownloadIcon, CloseIcon, HistoryIcon, SparklesIcon, LinkIcon, MaximizeIcon, MinimizeIcon,
} from './Icons.jsx';
import HelpButton from './HelpButton.jsx';

export default function SideBar({ onClose }) {
  const tab = useStore(s => s.sidebarTab);
  const setTab = useStore(s => s.setSidebarTab);
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const isGuest = useStore(s => s.isGuest);
  const maximized = useStore(s => s.layout.maximize === 'sidebar');
  const tabs = [
    { id: 'files', label: t('files'), Icon: FileIcon },
    { id: 'outline', label: t('outline'), Icon: ListIcon },
    { id: 'bib', label: t('citations'), Icon: BibIcon },
    { id: 'history', label: tr('历史', 'History'), Icon: HistoryIcon },
    ...(!isGuest ? [{ id: 'ai', label: 'AI', Icon: SparklesIcon }] : []),
  ];
  return (
    <>
      <div className="sidebar-tabs">
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} className={`sidebar-tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}
            title={label} aria-label={id === 'ai' ? tr('AI 助手', 'AI assistant') : label} aria-pressed={tab === id}>
            <Icon width={14} height={14} /> {tab === id && <span className="sidebar-tab-label">{label}</span>}
          </button>
        ))}
        <HelpButton context={HELP_FOR_TAB[tab] || 'interface'} size={13} className="sidebar-help" />
        {onClose ? (
          <button className="icon-btn sidebar-max" title={tr('关闭侧栏', 'Close sidebar')} onClick={onClose}><CloseIcon width={14} height={14} /></button>
        ) : (
          <button className="icon-btn sidebar-max" title={maximized ? tr('还原侧栏', 'Restore sidebar') : tr('最大化侧栏', 'Maximize sidebar')}
            onClick={() => useStore.getState().toggleMaximize('sidebar')}>
            {maximized ? <MinimizeIcon width={14} height={14} /> : <MaximizeIcon width={14} height={14} />}
          </button>
        )}
      </div>
      <div className="sidebar-content">
        {tab === 'files' && <FileTreePanel />}
        {tab === 'outline' && <OutlinePanel />}
        {tab === 'bib' && <BibPanel />}
        {tab === 'history' && <HistoryPanel />}
        {tab === 'ai' && <AiPanel />}
      </div>
    </>
  );
}

const HELP_FOR_TAB = { files: 'files', outline: 'write-basic', bib: 'bibliography', history: 'history', ai: 'ai' };

/* ================= file tree ================= */
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
const folderDrop = (dir, setOver) => ({
  onDragOver: (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); },
  onDragLeave: () => setOver(false),
  onDrop: async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const files = [...(e.dataTransfer.files || [])];
    if (files.length) { try { await useStore.getState().uploadFiles(dir, files); } catch (err) { useStore.getState().toast(err.message, 'error'); } }
  },
});

function FileTreePanel() {
  const tree = useStore(s => s.tree);
  const uploadFiles = useStore(s => s.uploadFiles);
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const fileInputRef = React.useRef(null);
  const [uploadDir, setUploadDir] = useState('');
  const [over, setOver] = useState(false);

  if (!tree) return <div className="log-empty">{t('loading')}</div>;

  return (
    <div className={over ? 'tree-drop' : ''} {...folderDrop('', setOver)}
      onContextMenu={e => { if (e.target === e.currentTarget) { e.preventDefault(); } }}>
      <div style={{ display: 'flex', gap: 2, marginBottom: 6, justifyContent: 'flex-end' }}>
        <button className="icon-btn" style={{ width: 25, height: 25 }} title={t('newFile')}
          onClick={() => NewEntryPrompt('file', '')}>
          <FilePlusIcon width={13} height={13} />
        </button>
        <button className="icon-btn" style={{ width: 25, height: 25 }} title={t('newFolder')}
          onClick={() => NewEntryPrompt('folder', '')}>
          <FolderPlusIcon width={13} height={13} />
        </button>
        <button className="icon-btn" style={{ width: 25, height: 25 }} title={t('upload')}
          onClick={() => { setUploadDir(''); fileInputRef.current?.click(); }}>
          <UploadIcon width={13} height={13} />
        </button>
        <input hidden multiple type="file" ref={fileInputRef}
          onChange={e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) uploadFiles(uploadDir, files); }} />
      </div>
      {over && <div className="tree-drop-hint">{tr('松开以上传到项目', 'Drop to upload')}</div>}
      <TreeNode node={tree} depth={0} />
      <div className="panel-hint" style={{ marginTop: 10 }}>{tr('提示：把文件拖到编辑器里可快速插入图片引用 / \\input', 'Tip: drag a file into the editor to insert an image or \\input')}</div>
    </div>
  );
}

async function NewEntryPrompt(type, parentPath) {
  const s = useStore.getState();
  const t = s.t;
  const lang = s.lang;
  s.openDialog({
    kind: 'input',
    title: type === 'file' ? t('newFile') : t('newFolder'),
    label: t('name'),
    placeholder: type === 'file' ? 'new-section.tex' : 'figures',
    okText: lang === 'zh' ? '创建' : 'Create',
    onOk: async (name) => {
      if (!name) return;
      const path = parentPath ? `${parentPath}/${name}` : name;
      try { await s.createEntry(path, type); }
      catch (e) { s.toast(e.message, 'error'); }
    },
  });
}

function fileIconClass(name) {
  if (/\.tex$/i.test(name)) return '#5ec8a0';
  if (/\.bib$/i.test(name)) return '#d8a657';
  if (/\.(png|jpe?g|gif|eps|pdf|svg)$/i.test(name)) return '#7dd3fc';
  return 'var(--text2)';
}

function TreeNode({ node, depth }) {
  const [open, setOpen] = useState(depth < 2);
  const [ctx, setCtx] = useState(null);
  const s = useStore();
  const t = useStore(st => st.t);
  const activePath = useStore(st => st.activePath);
  const isRoot = depth === 0;

  const isDir = node.type === 'folder' || isRoot;

  async function onEntryAction(action, node, parentPath) {
    const st = useStore.getState();
    setCtx(null);
    const lang = st.lang;
    if (action === 'rename') {
      st.openDialog({
        kind: 'input', title: t('rename'), value: node.name, okText: t('rename'),
        onOk: async (newName) => {
          if (!newName || newName === node.name) return;
          try { await st.renameEntry(node.path, newName); }
          catch (e) { st.toast(e.message, 'error'); }
        },
      });
    } else if (action === 'delete') {
      st.openDialog({
        kind: 'confirm', title: t('confirmDelete'), danger: true, okText: t('delete'),
        message: `${t('confirmDeleteMsg')} (${node.path})`,
        onOk: async () => { try { await st.deleteEntry(node.path); } catch (e) { st.toast(e.message, 'error'); } },
      });
    } else if (action === 'newfile') {
      NewEntryPrompt('file', isRoot ? '' : node.path);
    } else if (action === 'newfolder') {
      NewEntryPrompt('folder', isRoot ? '' : node.path);
    } else if (action === 'setmain') {
      await st.setMainFile(node.path);
    }
  }

  const [over, setOver] = useState(false);
  const dirPath = isRoot ? '' : node.path;

  if (isDir) {
    return (
      <div className={over ? 'tree-drop' : ''} {...folderDrop(dirPath, setOver)}>
        <div className={`tree-item ${isRoot ? 'is-main' : ''}`}
          style={{ paddingLeft: 8 + depth * 13 }}
          onClick={() => setOpen(o => !o)}
          onContextMenu={e => { if (isRoot) return; e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, node, action: onEntryAction }); }}>
          {!isRoot && <ChevronIcon className={`tree-caret ${open ? 'open' : ''}`} />}
          <FolderIcon open={open} style={{ color: 'var(--accent)' }} />
          <span className="tree-name">{node.name}</span>
        </div>
        {open && (node.children || []).map(child =>
          <TreeNode key={child.path} node={child} depth={depth + 1} />)}
        {ctx && <TreeContextMenu {...ctx} onClose={() => setCtx(null)} />}
      </div>
    );
  }

  const active = node.path === activePath;
  const isMain = node.path === s.project?.mainFile;

  return (
    <div>
      <div className={`tree-item ${active ? 'active' : ''} ${isMain ? 'is-main' : ''}`}
        draggable
        onDragStart={(e) => { e.dataTransfer.setData('application/x-csleaf-file', node.path); e.dataTransfer.effectAllowed = 'copy'; }}
        style={{ paddingLeft: 8 + depth * 13 }}
        onClick={() => s.openFile(node.path)}
        onContextMenu={e => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, node, action: onEntryAction }); }}>
        <FileIcon style={{ color: fileIconClass(node.name) }} />
        <span className="tree-name">{node.name}</span>
      </div>
      {ctx && <TreeContextMenu {...ctx} onClose={() => setCtx(null)} />}
    </div>
  );
}

function TreeContextMenu({ x, y, node, action, onClose }) {
  const ref = React.useRef(null);
  const t = useStore(st => st.t);
  const isRoot = node.type === 'folder' && !node.path;
  const isTex = /\.tex$/i.test(node.name);

  React.useEffect(() => {
    const onAny = () => onClose();
    const t0 = setTimeout(() => window.addEventListener('mousedown', onAny), 10);
    return () => { clearTimeout(t0); window.removeEventListener('mousedown', onAny); };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps

  const items = isRoot ? [
    ['newfile', <><FilePlusIcon width={13} height={13} /> {t('newFile')}</>],
    ['newfolder', <><FolderPlusIcon width={13} height={13} /> {t('newFolder')}</>],
  ] : [
    ...(node.type === 'folder' ? [
      ['newfile', <><FilePlusIcon width={13} height={13} /> {t('newFile')}</>],
      ['newfolder', <><FolderPlusIcon width={13} height={13} /> {t('newFolder')}</>],
    ] : [
      ...(isTex ? [['setmain', <><StarIcon width={13} height={13} /> {t('mainFile')}</>]] : []),
      ['rename', <><EditIcon width={13} height={13} /> {t('rename')}</>],
    ]),
    ['delete', <><TrashIcon width={13} height={13} /> {t('delete')}</>],
  ];

  return (
    <div className="dropdown-menu" style={{ position: 'fixed', left: x, top: y, zIndex: 300 }}
      onMouseDown={e => e.stopPropagation()}>
      {items.map(([id, label]) => (
        <button key={id} className="dropdown-item" onClick={() => action(id, node, node.path)}>{label}</button>
      ))}
    </div>
  );
}

function StarIcon(p) {
  return <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" /></svg>;
}

/* ================= outline ================= */
function OutlinePanel() {
  const tabs = useStore(s => s.tabs);
  const activePath = useStore(s => s.activePath);
  const goToSource = useStore(s => s.goToSource);
  const t = useStore(s => s.t);

  const activeTab = tabs.find(tb => tb.path === activePath);
  const items = activeTab && !activeTab.binary ? parseOutline(activeTab.content) : [];

  if (!items.length) return <div className="log-empty">{t('noOutline')}</div>;

  return (
    <div>
      {items.map((it, i) => (
        <button type="button" key={i} className={`outline-item lv${Math.min(it.level, 4)}`}
          onClick={() => goToSource(activePath, it.line)}>
          <span className="s"><span className="kind">{it.label}</span> · L{it.line}</span>
          <span className="t">{it.title}</span>
        </button>
      ))}
    </div>
  );
}

/* ================= bibliography ================= */
function BibPanel() {
  const t = useStore(s => s.t);
  const lang = useStore(s => s.lang);
  const project = useStore(s => s.project);
  const tree = useStore(s => s.tree);
  const toast = useStore(s => s.toast);
  const [entries, setEntries] = useState([]);
  const [filter, setFilter] = useState('');
  const [bump, setBump] = useState(0);

  const bibFiles = [];
  (function walk(node) {
    for (const c of node?.children || []) {
      if (c.type === 'file' && /\.bib$/i.test(c.name)) bibFiles.push(c.path);
      else if (c.type === 'folder') walk(c);
    }
  })(tree);

  useEffect(() => {
    let cancel = false;
    (async () => {
      const all = [];
      for (const f of bibFiles) {
        try {
          const { entries: es } = await api.bibEntries(project.id, f);
          if (!cancel) all.push(...es.map(e => ({ ...e, file: f })));
        } catch {}
      }
      if (!cancel) setEntries(all);
    })();
    return () => { cancel = true; };
  }, [tree, project?.id, bump]);

  if (!bibFiles.length) return <div><div className="log-empty">{t('noBib')}</div><BibFetchBox bibFiles={[]} onDone={() => setBump(b => b + 1)} /></div>;

  const q = filter.toLowerCase();
  const shown = q ? entries.filter(e => `${e.key} ${e.title} ${e.author}`.toLowerCase().includes(q)) : entries;

  return (
    <div>
      <BibFetchBox bibFiles={bibFiles} onDone={() => setBump(b => b + 1)} />
      <input placeholder={`${t('citations')}… (${entries.length})`} value={filter}
        onChange={e => setFilter(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
      {shown.map(e => (
        <div key={e.key + e.file} className="bib-entry" title={t('rootlessTitle') + `\\cite{${e.key}}`}
          onClick={() => {
            navigator.clipboard?.writeText(`\\cite{${e.key}}`);
            toast(`\\cite{${e.key}} ${lang === 'zh' ? '已复制到剪贴板' : 'copied'}`, 'success', 1600);
          }}>
          <div className="key">{e.key}</div>
          <div className="title">{e.title || `@${e.type}`}</div>
          <div className="meta">{[e.author?.split(' and ')[0], e.year, e.journal].filter(Boolean).join(' · ')}</div>
        </div>
      ))}
    </div>
  );
}

/** Paste a DOI / arXiv link → the BibTeX entry is fetched and appended to the bibliography. */
function BibFetchBox({ bibFiles, onDone }) {
  const tr = useStore(s => s.tr);
  const project = useStore(s => s.project);
  const toast = useStore(s => s.toast);
  const canWrite = useStore(s => s.collab.isOwner || s.collab.mode !== 'view');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    if (!value.trim()) return;
    setBusy(true);
    try {
      const r = await api.bibFetch(project.id, value.trim(), bibFiles[0] || '');
      toast(r.duplicate
        ? `${tr('参考文献库里已经有', 'Already in the bibliography')}: ${r.key}`
        : `${r.source} → ${r.key} ✓  (${r.target})`, r.duplicate ? 'info' : 'success', 4200);
      setValue('');
      onDone();
    } catch (e) { toast(e.message, 'error', 4200); }
    setBusy(false);
  };

  return (
    <div className="bib-fetch">
      <LinkIcon width={13} height={13} style={{ color: 'var(--text2)', flex: 'none' }} />
      <input value={value} spellCheck={false} disabled={!canWrite || busy}
        placeholder={tr('粘贴 DOI / arXiv 链接 → 自动添加参考文献', 'Paste a DOI / arXiv link → add reference')}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
      <button className="btn small" onClick={go} disabled={!canWrite || busy || !value.trim()}>{busy ? '…' : '+'}</button>
    </div>
  );
}
