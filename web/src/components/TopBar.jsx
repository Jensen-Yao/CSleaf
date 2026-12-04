import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import SharePopover from './SharePopover.jsx';
import {
  ArrowLeftIcon, BroomIcon, ChevronIcon, CommandIcon, InfoIcon, KeyboardIcon, LangIcon, LayoutIcon,
  MoonIcon, PlayIcon, RefreshIcon, SearchIcon, SettingsIcon, SidebarIcon, SparklesIcon, StopIcon,
  SunIcon, TerminalIcon, UsersIcon,
} from './Icons.jsx';

const LAYOUTS = [
  ['three', '三栏（文件 · 编辑 · PDF）', 'Three panes (files · editor · PDF)'],
  ['split', '上下（编辑器 · PDF）', 'Stacked (editor · PDF)'],
  ['left', 'PDF 在左', 'PDF on the left'],
  ['editor', '仅编辑器', 'Editor only'],
  ['pdf', '仅 PDF', 'PDF only'],
];

export default function TopBar({ sidebarVisible }) {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const lang = useStore(s => s.lang);
  const project = useStore(s => s.project);
  const theme = useStore(s => s.theme);
  const tree = useStore(s => s.tree);
  const collab = useStore(s => s.collab);
  const isGuest = useStore(s => s.isGuest);
  const layout = useStore(s => s.layout);
  const running = useStore(s => s.compileState.running);
  const phase = useStore(s => s.compileState.phase);
  const [menu, setMenu] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const menuRef = useRef(null);
  const st = useStore.getState;

  useEffect(() => {
    const onClick = (e) => { if (!menuRef.current?.contains(e.target)) setMenu(null); };
    window.addEventListener('pointerdown', onClick);
    return () => window.removeEventListener('pointerdown', onClick);
  }, []);

  if (!project) return <div className="topbar" />;

  const buildOpen = ['build', 'main', 'compiler'].includes(menu);
  const more = tr('更多操作', 'More actions');
  const share = tr('局域网协作', 'LAN collaboration');
  const buildOptions = tr('编译选项', 'Build options');
  const layoutLabel = tr('布局', 'Layout');
  const ai = tr('AI 助手', 'AI assistant');

  const following = (action) => () => {
    setMenu(null);
    Promise.resolve().then(action).catch(error => st().toast(error.message, 'error'));
  };
  const openMenu = (name) => {
    setShareOpen(false);
    setMenu(name);
  };

  return (
    <header className="topbar" ref={menuRef} onKeyDown={(e) => {
      if (e.key === 'Escape' && (menu || shareOpen)) { e.stopPropagation(); setMenu(null); setShareOpen(false); }
    }}>
      {!isGuest && (
        <button className="brand topbar-brand" onClick={st().goHome} title={t('backToProjects')} aria-label={t('backToProjects')}>
          <img src="/leaf.svg" alt="" />
          <span className="name">CS<b>leaf</b></span>
        </button>
      )}
      <div className="project-title">
        <span className="project-name" title={project.name}>{project.name}</span>
        {collab.active && (
          <span className={`badge ${collab.mode === 'view' ? 'yellow' : 'green'}`}
            title={collab.users.map(u => u.name).join(', ')}>
            <UsersIcon width={12} height={12} />
            <span>{isGuest && collab.mode === 'view' ? tr('只读', 'View only') : collab.users.length}</span>
          </span>
        )}
      </div>

      <div className="topbar-tools">
        <button className={`icon-btn ${sidebarVisible ? 'active' : ''}`} title={tr('项目侧栏', 'Project sidebar')}
          aria-expanded={sidebarVisible} aria-controls="project-sidebar" onClick={() => st().togglePanel('sidebar')}>
          <SidebarIcon />
        </button>
        {!isGuest && (
          <button className={`icon-btn ${sidebarVisible && st().sidebarTab === 'ai' ? 'active' : ''}`}
            title={ai} onClick={following(() => st().setSidebarTab('ai'))}><SparklesIcon /></button>
        )}
        <div className="dropdown">
          <button className="icon-btn" title={layoutLabel} aria-expanded={menu === 'layout'}
            onClick={() => openMenu(menu === 'layout' ? null : 'layout')}><LayoutIcon /></button>
          {menu === 'layout' && (
            <div className="dropdown-menu workspace-menu layout-menu">
              <div className="dropdown-label">{layoutLabel}</div>
              {LAYOUTS.map(([id, zh, en], index) => (
                <button key={id} className={`dropdown-item ${layout.preset === id ? 'selected' : ''}`}
                  aria-pressed={layout.preset === id} onClick={following(() => st().setPreset(id))}>
                  {lang === 'zh' ? zh : en} <span className="key">Alt+{index + 1}</span>
                </button>
              ))}
              <div className="dropdown-sep" />
              <button className="dropdown-item" onClick={following(() => st().togglePanel('sidebar'))}>{tr('显示/隐藏侧栏', 'Toggle sidebar')} <span className="key">Ctrl+B</span></button>
              <button className="dropdown-item" onClick={following(() => st().togglePanel('preview'))}>{tr('显示/隐藏 PDF', 'Toggle PDF')} <span className="key">Ctrl+Shift+E</span></button>
              <button className="dropdown-item" onClick={following(() => st().togglePanel('log'))}>{tr('显示/隐藏问题面板', 'Toggle problems')} <span className="key">Ctrl+J</span></button>
              <button className="dropdown-item" onClick={following(st().resetLayout)}>{tr('重置布局与面板大小', 'Reset layout and sizes')}</button>
              <div className="dropdown-sep" />
              <button className="dropdown-item" onClick={following(() => st().openHelp('layouts'))}>{tr('布局与拖放帮助', 'Layout & drag-and-drop help')}</button>
            </div>
          )}
        </div>
      </div>

      <div className="split-btn topbar-build">
        {running ? (
          <button className="btn primary" onClick={st().cancelCompile} title={t('compiling')} disabled={phase === 'cancelling'}>
            <StopIcon width={13} height={13} /> {phase === 'cancelling' ? tr('正在停止', 'Stopping') : tr('停止', 'Stop')}
          </button>
        ) : (
          <button className="btn primary" onClick={following(() => st().compile())} title={`${t('compile')} (Ctrl+Enter)`}>
            <PlayIcon width={13} height={13} /> {t('compile')}
          </button>
        )}
        <div className="dropdown">
          <button className="btn primary build-caret" onClick={() => openMenu(buildOpen ? null : 'build')} title={buildOptions}
            aria-expanded={buildOpen} aria-label={buildOptions}><ChevronIcon width={12} height={12} /></button>
          {buildOpen && (
            <div className="dropdown-menu workspace-menu build-menu">
              {menu !== 'build' && (
                <button className="dropdown-item" onClick={() => setMenu('build')}><ArrowLeftIcon width={13} height={13} />{buildOptions}</button>
              )}
              {menu === 'build' ? (
                <>
                  <div className="dropdown-label">{buildOptions}</div>
                  <button className="dropdown-item" onClick={() => setMenu('main')}>
                    {t('mainFile')} <span className="menu-value">{project.mainFile}</span><ChevronIcon width={12} height={12} />
                  </button>
                  <button className="dropdown-item" onClick={() => setMenu('compiler')}>
                    {t('compiler')} <span className="menu-value">{project.compiler}</span><ChevronIcon width={12} height={12} />
                  </button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={following(() => st().compile(false, { force: true }))}>
                    {running ? tr('排队强制编译', 'Queue rebuild') : tr('强制重新编译', 'Rebuild')} <span className="key">Ctrl+Shift+Enter</span>
                  </button>
                </>
              ) : menu === 'main' ? (
                <>
                  <div className="dropdown-label">{t('mainFile')}</div>
                  {collectTexFiles(tree).map(f => (
                    <button key={f} className={`dropdown-item ${f === project.mainFile ? 'selected' : ''}`} onClick={following(() => st().setMainFile(f))}>
                      <span className="menu-file">{f}</span> <span className="check">✓</span>
                    </button>
                  ))}
                </>
              ) : (
                <>
                  <div className="dropdown-label">{t('compiler')}</div>
                  {[
                    ['latexmk', tr('自动选择引擎与编译轮次', 'Selects the engine and reruns as needed')],
                    ['pdflatex', tr('适合纯英文文档', 'For English-only documents')],
                    ['xelatex', tr('适合中文和系统字体', 'For Chinese and system fonts')],
                    ['lualatex', tr('支持 Lua 和系统字体', 'Supports Lua and system fonts')],
                  ].map(([engine, hint]) => (
                    <button key={engine} className={`dropdown-item ${engine === project.compiler ? 'selected' : ''}`} onClick={following(() => st().setCompiler(engine))}>
                      <span className="menu-engine"><b>{engine}</b><small>{hint}</small></span> <span className="check">✓</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="dropdown">
        <button className="icon-btn" title={more} aria-expanded={menu === 'more'} onClick={() => openMenu(menu === 'more' ? null : 'more')}>
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" /></svg>
        </button>
        {menu === 'more' && (
          <div className="dropdown-menu workspace-menu more-menu">
            <button className="dropdown-item" onClick={following(() => st().openModal('search'))}><SearchIcon /> {tr('全项目搜索', 'Search project')} <span className="key">Ctrl+Shift+F</span></button>
            <button className="dropdown-item" onClick={following(() => st().openModal('quickopen'))}><TerminalIcon /> {t('quickOpen')} <span className="key">Ctrl+P</span></button>
            <button className="dropdown-item" onClick={following(() => st().openModal('palette'))}><CommandIcon /> {t('commandPalette')}</button>
            <button className="dropdown-item" onClick={following(st().refreshTree)}><RefreshIcon /> {tr('刷新文件树', 'Refresh file tree')}</button>
            {!isGuest && <button className="dropdown-item" onClick={following(st().cleanProject)}><BroomIcon /> {t('clean')}</button>}
            <div className="dropdown-sep" />
            {!isGuest && <button className="dropdown-item" onClick={following(() => setShareOpen(true))}><UsersIcon /> {share}</button>}
            <button className="dropdown-item" onClick={following(() => st().openSettings(isGuest ? 'editor' : 'compile'))}><SettingsIcon /> {t('settings')}</button>
            <button className="dropdown-item" onClick={following(st().toggleLang)}><LangIcon /> {lang === 'zh' ? 'Switch to English' : '切换为中文'}</button>
            <button className="dropdown-item" onClick={following(st().toggleTheme)}>{theme === 'dark' ? <SunIcon /> : <MoonIcon />} {t('theme')}</button>
            <button className="dropdown-item" onClick={following(() => st().openHelp('interface'))}><InfoIcon /> {tr('帮助中心', 'Help Center')} <span className="key">F1</span></button>
            <button className="dropdown-item" onClick={following(() => st().openModal('shortcuts'))}><KeyboardIcon /> {t('shortcuts')}</button>
          </div>
        )}
      </div>

      {shareOpen && <div className="popover-anchor"><SharePopover onClose={() => setShareOpen(false)} /></div>}
    </header>
  );
}

function collectTexFiles(node, out = [], prefix = '') {
  for (const child of node?.children || []) {
    const path = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.type !== 'file') collectTexFiles(child, out, path);
    else if (/\.(?:tex|ltx)$/i.test(child.name)) out.push(path);
  }
  return out;
}
