import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useStore } from '../lib/store';
import SharePopover from './SharePopover.jsx';
import {
  PlayIcon, StopIcon, SettingsIcon, SunIcon, MoonIcon, LangIcon,
  ChevronIcon, RefreshIcon, BroomIcon, CommandIcon, KeyboardIcon, TerminalIcon,
  UsersIcon, LayoutIcon, LinkIcon, SearchIcon,
} from './Icons.jsx';
import HelpButton from './HelpButton.jsx';

const LAYOUTS = [
  ['three', '三栏（文件 · 编辑 · PDF）', 'Three panes (files · editor · PDF)', 'Alt+1'],
  ['split', '上下（编辑器 · PDF）', 'Stacked (editor · PDF)', 'Alt+2'],
  ['left', 'PDF 在左', 'PDF on the left', 'Alt+3'],
  ['editor', '仅编辑器', 'Editor only', 'Alt+4'],
  ['pdf', '仅 PDF', 'PDF only', 'Alt+5'],
];

export default function TopBar() {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const lang = useStore(s => s.lang);
  const project = useStore(s => s.project);
  const theme = useStore(s => s.theme);
  const setTheme = useStore(s => s.setTheme);
  const toggleLang = useStore(s => s.toggleLang);
  const goHome = useStore(s => s.goHome);
  const openModal = useStore(s => s.openModal);
  const compile = useStore(s => s.compile);
  const cancelCompile = useStore(s => s.cancelCompile);
  const compileState = useStore(s => s.compileState);
  const setCompiler = useStore(s => s.setCompiler);
  const setMainFile = useStore(s => s.setMainFile);
  const cleanProject = useStore(s => s.cleanProject);
  const refreshTree = useStore(s => s.refreshTree);
  const tree = useStore(s => s.tree);
  const collab = useStore(s => s.collab);
  const isGuest = useStore(s => s.isGuest);
  const layout = useStore(s => s.layout);
  const [menu, setMenu] = useState(null); // 'compiler' | 'main' | 'layout'
  const [shareOpen, setShareOpen] = useState(false);
  const menuRef = useRef(null);

  const texFiles = useMemo(() => collectTexFiles(tree), [tree]);

  useEffect(() => {
    const onClick = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(null); };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  if (!project) return <div className="topbar" />;

  const running = compileState.running;
  const engineUsed = compileState.result?.engine;

  return (
    <div className="topbar" ref={menuRef}>
      {!isGuest && (
        <>
          <div className="brand" onClick={goHome} title={t('backToProjects')}>
            <img src="/leaf.svg" alt="" />
            <span className="name">CS<b>leaf</b></span>
          </div>
          <div className="divider" />
        </>
      )}
      <div className="project-title">
        <span>{project.name}</span>
        <span className="path">/ {project.mainFile}</span>
        {collab.active && (
          <span className={`badge ${collab.mode === 'view' ? 'yellow' : 'green'}`} title={collab.mode === 'view' ? tr('协作者只能查看', 'Collaborators can only view') : tr('协作者可以编辑', 'Collaborators can edit')}>
            <UsersIcon width={11} height={11} /> {isGuest ? (collab.mode === 'view' ? tr('只读协作', 'view-only') : tr('协作编辑', 'collaborating')) : tr('协作中', 'shared')}
          </span>
        )}
      </div>

      <div style={{ flex: 1 }} />

      {/* online collaborators */}
      {collab.active && collab.users.length > 0 && (
        <div className="presence" title={collab.users.map(u => `${u.name} — ${u.file || ''}`).join('\n')}>
          {[...collab.users].sort((a, b) => Number(b.owner) - Number(a.owner)).slice(0, 5).map(u => (
            <span key={u.id} className="avatar" style={{ background: u.color }} title={`${u.name}${u.file ? ` · ${u.file}` : ''}`}>{u.name.slice(0, 1)}</span>
          ))}
          {collab.users.length > 5 && <span className="avatar more">+{collab.users.length - 5}</span>}
        </div>
      )}

      {/* share */}
      {!isGuest && (
        <button className={`btn small ${collab.active ? 'primary-ghost' : ''}`} onClick={() => setShareOpen(o => !o)} title={tr('局域网协作', 'LAN collaboration')}>
          <UsersIcon width={13} height={13} /> {tr('协作', 'Share')}
        </button>
      )}

      {/* main file selector */}
      <div className="dropdown">
        <button className="btn small" onClick={() => setMenu(menu === 'main' ? null : 'main')} title={t('mainFile')}>
          {project.mainFile.split('/').pop()} <ChevronIcon width={12} height={12} style={{ transform: 'rotate(90deg)' }} />
        </button>
        {menu === 'main' && (
          <div className="dropdown-menu" style={{ left: 0, right: 'auto' }}>
            <div className="dropdown-label">{t('mainFile')}</div>
            {texFiles.map(f => (
              <button key={f} className={`dropdown-item ${f === project.mainFile ? 'selected' : ''}`}
                onClick={() => { setMainFile(f); setMenu(null); }}>
                {f} <span className="check">✓</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* compiler selector with plain-language guidance */}
      <div className="dropdown">
        <button className="btn small" onClick={() => setMenu(menu === 'compiler' ? null : 'compiler')} title={t('compiler')}>
          <span className="compiler-label">{project.compiler}{engineUsed && project.compiler === 'latexmk' ? <small> · {engineUsed}</small> : null}</span>
          <ChevronIcon width={12} height={12} style={{ transform: 'rotate(90deg)' }} />
        </button>
        {menu === 'compiler' && (
          <div className="dropdown-menu compiler-menu">
            <div className="dropdown-label">{t('compiler')}</div>
            {[
              ['latexmk', tr('推荐 · 自动选择引擎、多轮编译、运行参考文献', 'Recommended · picks the engine, reruns, runs BibTeX')],
              ['pdflatex', tr('经典引擎 · 仅纯英文文档', 'Classic engine · English-only documents')],
              ['xelatex', tr('中文论文（使用系统字体）', 'For Chinese documents (system fonts)')],
              ['lualatex', tr('新一代引擎 · 较慢', 'Modern engine · slower')],
            ].map(([c, hint]) => (
              <button key={c} className={`dropdown-item ${c === project.compiler ? 'selected' : ''}`}
                onClick={() => { setCompiler(c); setMenu(null); }}>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: c === project.compiler ? 700 : 500 }}>{c}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--text2)' }}>{hint}</span>
                </span>
                <span className="check">✓</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* compile: the button compiles; the arrow offers a forced rebuild */}
      {running ? (
        <button className="btn primary" onClick={cancelCompile} style={{ minWidth: 96 }}>
          <span className="spin"><StopIcon width={13} height={13} /></span> {t('compiling')}…
        </button>
      ) : (
        <div className="split-btn">
          <button className="btn primary" onClick={() => compile()} title={`${t('compile')} (Ctrl+Enter)`}>
            <PlayIcon width={13} height={13} /> {t('compile')}
          </button>
          <div className="dropdown">
            <button className="btn primary build-caret" onClick={() => setMenu(menu === 'build' ? null : 'build')} title={tr('编译选项', 'Build options')} aria-label={tr('编译选项', 'Build options')}>
              <ChevronIcon width={12} height={12} style={{ transform: 'rotate(90deg)' }} />
            </button>
            {menu === 'build' && (
              <div className="dropdown-menu" style={{ minWidth: 280 }}>
                <div className="dropdown-label">{t('compile')}</div>
                <button className="dropdown-item" onClick={() => { compile(); setMenu(null); }}>
                  {t('compile')} <span className="key">Ctrl+Enter</span>
                </button>
                <button className="dropdown-item" onClick={() => { compile(false, { force: true }); setMenu(null); }}>
                  {tr('强制重新编译', 'Rebuild')} <span className="key">Ctrl+Shift+Enter</span>
                </button>
                <div className="dropdown-hint">
                  {tr('源文件没有变化时会跳过编译，状态栏显示「已是最新」。觉得 PDF 不对时，用强制重新编译。', 'When nothing has changed the compile is skipped ("up to date" in the status bar). If the PDF ever looks wrong, rebuild.')}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <button className="icon-btn" title={`${tr('全项目搜索', 'Search project')} (Ctrl+Shift+F)`} onClick={() => openModal('search')}><SearchIcon /></button>
      <button className="icon-btn" title={t('quickOpen')} onClick={() => openModal('quickopen')}><TerminalIcon /></button>
      <button className="icon-btn" title={t('commandPalette')} onClick={() => openModal('palette')}><CommandIcon /></button>
      {!isGuest && <button className="icon-btn" title={t('clean')} onClick={cleanProject}><BroomIcon /></button>}
      <button className="icon-btn" title={t('files')} onClick={refreshTree}><RefreshIcon /></button>

      {/* layout */}
      <div className="dropdown">
        <button className="icon-btn" title={tr('布局', 'Layout')} onClick={() => setMenu(menu === 'layout' ? null : 'layout')}><LayoutIcon /></button>
        {menu === 'layout' && (
          <div className="dropdown-menu" style={{ width: 260 }}>
            <div className="dropdown-label">{tr('布局', 'Layout')}</div>
            {LAYOUTS.map(([id, zh, en, key]) => (
              <button key={id} className={`dropdown-item ${layout.preset === id ? 'selected' : ''}`} onClick={() => { useStore.getState().setPreset(id); setMenu(null); }}>
                {tr(zh, en)} <span className="key">{key}</span>
              </button>
            ))}
            <div className="dropdown-sep" />
            <button className="dropdown-item" onClick={() => { useStore.getState().togglePanel('sidebar'); }}>{tr('显示/隐藏侧栏', 'Toggle sidebar')} <span className="key">Ctrl+B</span></button>
            <button className="dropdown-item" onClick={() => { useStore.getState().togglePanel('preview'); }}>{tr('显示/隐藏 PDF', 'Toggle PDF')} <span className="key">Ctrl+Shift+E</span></button>
            <button className="dropdown-item" onClick={() => { useStore.getState().togglePanel('log'); }}>{tr('显示/隐藏问题面板', 'Toggle problems')} <span className="key">Ctrl+J</span></button>
            <div className="dropdown-sep" />
            <button className="dropdown-item" onClick={() => { useStore.getState().resetLayout(); setMenu(null); }}>{tr('重置布局与面板大小', 'Reset layout and sizes')}</button>
            <div className="dropdown-sep" />
            <button className="dropdown-item" onClick={() => { setMenu(null); useStore.getState().openHelp('layouts'); }}>{tr('📖 布局与拖放帮助', '📖 Layout & drag-and-drop help')}</button>
          </div>
        )}
      </div>

      <div style={{ width: 1 }} />
      <button className="icon-btn" title={t('language')} onClick={toggleLang}><LangIcon /></button>
      <button className="icon-btn" title={t('theme')} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
      <HelpButton context="interface" size={16} />
      <button className="icon-btn" title={t('settings')} onClick={() => useStore.getState().openSettings('compile')}><SettingsIcon /></button>
      <button className="icon-btn" title={t('shortcuts')} onClick={() => openModal('shortcuts')}><KeyboardIcon /></button>

      {shareOpen && <div className="popover-anchor"><SharePopover onClose={() => setShareOpen(false)} /></div>}
    </div>
  );
}

function collectTexFiles(node, out = [], prefix = '') {
  if (!node) return out;
  for (const c of node.children || []) {
    const p = prefix ? `${prefix}/${c.name}` : c.name;
    if (c.type === 'file') { if (/\.tex$/i.test(c.name)) out.push(p); }
    else collectTexFiles(c, out, p);
  }
  return out;
}
void LinkIcon;
