import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import {
  PlayIcon, SettingsIcon, SunIcon, LangIcon, FilePlusIcon, DownloadIcon,
  BroomIcon, HomeIcon, KeyboardIcon, SidebarIcon, PanelRightIcon, FileIcon, CommandIcon, UploadIcon, ChartIcon, AlertIcon,
} from './Icons.jsx';

export default function CommandPalette({ mode }) {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const lang = useStore(s => s.lang);
  const tree = useStore(s => s.tree);
  const activePath = useStore(s => s.activePath);
  const hasPdf = useStore(s => !!s.pdfFile);
  const isGuest = useStore(s => s.isGuest);
  const viewOnly = useStore(s => !s.collab.isOwner && s.collab.mode === 'view');
  const closeModal = useStore(s => s.closeModal);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const commands = useMemo(() => {
    const s = useStore.getState();
    return [
      { id: 'compile', label: t('cmdCompile'), Icon: PlayIcon, run: () => s.compile(), hint: 'Ctrl+Enter' },
      { id: 'recompile', label: t('cmdRecompile'), Icon: PlayIcon, run: () => s.compile(false, { force: true }), hint: 'Ctrl+Shift+Enter' },
      { id: 'saveall', label: t('cmdSaveAll'), Icon: FileIcon, run: () => s.saveAll(), hint: 'Ctrl+S' },
      { id: 'newfile', label: t('cmdNewFile'), Icon: FilePlusIcon, run: () => {
        s.openDialog({
          kind: 'input', title: t('newFile'), label: t('name'), placeholder: 'new-section.tex',
          okText: t('create'),
          onOk: async (name) => {
            if (!name) return;
            try { await useStore.getState().createEntry(name, 'file'); }
            catch (e) { useStore.getState().toast(e.message, 'error'); }
          },
        });
      } },
      { id: 'sidebar', label: t('cmdToggleSidebar'), Icon: SidebarIcon, run: () => s.togglePanel('sidebar'), hint: 'Ctrl+B' },
      { id: 'preview', label: t('cmdTogglePreview'), Icon: PanelRightIcon, run: () => s.togglePanel('preview'), hint: 'Ctrl+Shift+E' },
      { id: 'log', label: t('output'), Icon: FileIcon, run: () => s.togglePanel('log'), hint: 'Ctrl+J' },
      { id: 'theme', label: t('cmdToggleTheme'), Icon: SunIcon, run: () => s.toggleTheme() },
      { id: 'lang', label: t('cmdToggleLang'), Icon: LangIcon, run: () => s.toggleLang() },
      { id: 'exportzip', label: t('cmdExportZip'), Icon: DownloadIcon, run: () => { const a = document.createElement('a'); a.href = `/api/projects/${s.project.id}/export`; a.download = `${s.project.name}.zip`; a.click(); } },
      ...(hasPdf ? [{ id: 'pdf', label: t('cmdDownloadPdf'), Icon: DownloadIcon, run: async () => {
        const { api } = await import('../lib/api.js');
        const current = useStore.getState();
        if (!current.project || !current.pdfFile) return;
        const a = document.createElement('a');
        a.href = api.pdfUrl(current.project.id, current.pdfFile, current.pdfVersion);
        a.download = current.pdfFile;
        a.click();
      } }] : []),
      { id: 'clean', label: t('cmdClean'), Icon: BroomIcon, run: () => s.cleanProject() },
      { id: 'upload', label: t('upload'), Icon: UploadIcon, run: () => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.onchange = async () => { if (input.files.length) await s.uploadFiles('', [...input.files]); await s.refreshTree(); }; input.click(); } },
      { id: 'home', label: t('cmdGoHome'), Icon: HomeIcon, run: () => s.goHome() },
      { id: 'settings', label: t('cmdSettings'), Icon: SettingsIcon, run: () => s.openModal('settings') },
      { id: 'help', label: s.tr('帮助中心', 'Help Center'), Icon: KeyboardIcon, run: () => setTimeout(() => s.openHelp('quickstart'), 0) },
      { id: 'help-diagnose', label: s.tr('帮助：看懂并修复报错', 'Help: understand and fix errors'), Icon: AlertIcon, run: () => setTimeout(() => s.openHelp('diagnostics'), 0) },
      { id: 'help-errors', label: s.tr('帮助：常见报错速查', 'Help: common errors'), Icon: AlertIcon, run: () => setTimeout(() => s.openHelp('common-errors'), 0) },
      { id: 'help-faq', label: s.tr('帮助：常见问题', 'Help: FAQ'), Icon: KeyboardIcon, run: () => setTimeout(() => s.openHelp('faq'), 0) },
      { id: 'stats', label: t('cmdStats'), Icon: ChartIcon, run: () => s.openModal('stats') },
      { id: 'shortcuts', label: t('cmdShortcuts'), Icon: KeyboardIcon, run: () => setTimeout(() => s.openModal('shortcuts'), 0) },
    ].filter(item => !(isGuest && ['home', 'saveall', 'exportzip'].includes(item.id) || viewOnly && ['newfile', 'clean', 'upload'].includes(item.id)));
  }, [t, lang, isGuest, viewOnly, hasPdf]);

  const files = useMemo(() => {
    const out = [];
    (function walk(node, prefix) {
      for (const c of node?.children || []) {
        const p = prefix ? `${prefix}/${c.name}` : c.name;
        if (c.type === 'file') out.push({ path: p, name: c.name });
        else walk(c, p);
      }
    })(tree, '');
    return out;
  }, [tree]);

  const input = query.trim();
  const location = mode === 'files' && input.match(/^(.*?):(\d+)(?::(\d+))?$/);
  const needle = (location ? location[1] : input).toLowerCase();
  const rank = (file) => {
    const name = file.name.toLowerCase();
    if (name === needle) return 0;
    if (name.startsWith(needle)) return 1;
    if (name.includes(needle)) return 2;
    return 3;
  };

  const items = mode === 'commands'
    ? commands.filter(c => c.label.toLowerCase().includes(needle))
    : location && !needle ? files.filter(f => f.path === activePath)
    : files.filter(f => f.path.toLowerCase().includes(needle)).sort((a, b) => rank(a) - rank(b));

  const pick = (item) => {
    closeModal();
    const state = useStore.getState();
    const run = mode === 'commands' ? item.run : location
      ? () => state.goToSource(item.path, Number(location[2]), Number(location[3]) || 1)
      : () => state.openFile(item.path);
    Promise.resolve().then(run).catch(error => state.toast(error.message, 'error'));
  };

  const onKeyDown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') closeModal();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(v => Math.max(0, Math.min(v + 1, items.length - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(v => Math.max(v - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[selected]) pick(items[selected]); }
  };

  useEffect(() => { setSelected(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label={mode === 'commands' ? t('commandPalette') : t('quickOpen')} onMouseDown={e => e.stopPropagation()}>
        <input
          ref={inputRef}
          placeholder={mode === 'commands'
            ? `${t('commandPalette')}…`
            : tr('搜索文件或输入 文件名:行号', 'Find a file or type filename:line')}
          value={query}
          role="combobox" aria-label={mode === 'commands' ? t('commandPalette') : t('quickOpen')}
          aria-autocomplete="list" aria-controls="palette-results" aria-expanded={!!items.length}
          aria-activedescendant={items[selected] ? 'palette-result-' + selected : undefined}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
        />
        <div className="palette-list" ref={listRef} id="palette-results" role="listbox" aria-label={tr('搜索结果', 'Results')}>
          {items.length === 0 && <div className="palette-empty">{tr('没有匹配结果', 'No matches')}</div>}
          {items.map((item, i) => {
            const Icon = mode === 'commands' ? item.Icon : FileIcon;
            return (
              <button key={mode === 'commands' ? item.id : item.path} id={'palette-result-' + i} type="button"
                role="option" aria-selected={i === selected} tabIndex={-1}
                className={`palette-item ${i === selected ? 'selected' : ''}`}
                onMouseEnter={() => setSelected(i)}
                onClick={() => pick(item)}>
                <span className="icon"><Icon width={14} height={14} /></span>
                <span className="palette-label" title={item.path}>{mode === 'commands' ? item.label : location ? `${item.path}:${location[2]}` : item.path}</span>
                {mode === 'commands' && item.hint && <span className="hint"><kbd>{item.hint}</kbd></span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
