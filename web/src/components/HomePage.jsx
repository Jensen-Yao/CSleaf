import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import TemplateDetailModal from './TemplateDetailModal.jsx';
import Onboarding from './Onboarding.jsx';
import {
  PlusIcon, UploadIcon, TrashIcon, CopyIcon, EditIcon, DownloadIcon,
  SettingsIcon, SunIcon, MoonIcon, LangIcon, FolderIcon, SearchIcon, RefreshIcon,
  CheckIcon, AlertIcon, BookmarkIcon,
} from './Icons.jsx';
import HelpButton from './HelpButton.jsx';
import '../styles/library.css';

// per-template cover: single letter + gradient
export const TPL_STYLE = {
  blank: { letter: 'λ', g: 'linear-gradient(135deg,#64748b,#334155)' },
  article: { letter: 'A', g: 'linear-gradient(135deg,#34d399,#059669)' },
  'article-zh': { letter: '文', g: 'linear-gradient(135deg,#f87171,#dc2626)' },
  'ieee-conference': { letter: 'IEEE', g: 'linear-gradient(135deg,#60a5fa,#2563eb)' },
  'ieee-journal': { letter: 'IEEE', g: 'linear-gradient(135deg,#818cf8,#4f46e5)' },
  'acm-conf': { letter: 'ACM', g: 'linear-gradient(135deg,#38bdf8,#0284c7)' },
  'springer-lncs': { letter: 'LNCS', g: 'linear-gradient(135deg,#2dd4bf,#0d9488)' },
  elsevier: { letter: 'EV', g: 'linear-gradient(135deg,#fb923c,#ea580c)' },
  beamer: { letter: '▶', g: 'linear-gradient(135deg,#a78bfa,#7c3aed)' },
  'beamer-zh': { letter: '▶', g: 'linear-gradient(135deg,#e879f9,#c026d3)' },
  'thesis-zh': { letter: '论', g: 'linear-gradient(135deg,#fbbf24,#d97706)' },
  'thesis-en': { letter: 'PhD', g: 'linear-gradient(135deg,#22d3ee,#0891b2)' },
  'lab-report-zh': { letter: '实', g: 'linear-gradient(135deg,#a3e635,#65a30d)' },
  'group-meeting-zh': { letter: '组', g: 'linear-gradient(135deg,#fb7185,#e11d48)' },
  'review-response': { letter: 'R', g: 'linear-gradient(135deg,#4ade80,#16a34a)' },
  homework: { letter: 'HW', g: 'linear-gradient(135deg,#facc15,#ca8a04)' },
  poster: { letter: 'P', g: 'linear-gradient(135deg,#f472b6,#db2777)' },
  cv: { letter: 'CV', g: 'linear-gradient(135deg,#94a3b8,#475569)' },
  'math-notes': { letter: '∑', g: 'linear-gradient(135deg,#c084fc,#7e22ce)' },
};
export const cover = (id) => TPL_STYLE[id] || { letter: '★', g: 'linear-gradient(135deg,#94a3b8,#475569)' };
const INVALID_NAME = /[\\/:*?"<>|]/;

function fmtRel(ts, lang) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return lang === 'zh' ? '刚刚' : 'just now';
  if (m < 60) return lang === 'zh' ? `${m} 分钟前` : `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return lang === 'zh' ? `${h} 小时前` : `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return lang === 'zh' ? `${d} 天前` : `${d}d ago`;
  return new Date(ts).toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en', { month: 'short', day: 'numeric' });
}

function matchesQuery(query, ...fields) {
  const words = query.normalize('NFKC').toLowerCase().trim().split(/\s+/u);
  const text = fields.filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
  return words.every(word => text.includes(word));
}

function matchesTemplate(template, query) {
  return matchesQuery(query, template.id, template.name, template.nameEn, template.desc,
    template.descEn, template.compiler, template.id === 'blank' ? '空白' : '', ...(template.tags || []));
}

async function runLibraryAction(action) {
  try { await action(); }
  catch (error) { useStore.getState().toast(error.message, 'error'); }
}

export default function HomePage() {
  const t = useStore(s => s.t);
  const lang = useStore(s => s.lang);
  const tr = useStore(s => s.tr);
  const theme = useStore(s => s.theme);
  const toggleTheme = useStore(s => s.toggleTheme);
  const toggleLang = useStore(s => s.toggleLang);
  const openModal = useStore(s => s.openModal);
  const openSettings = useStore(s => s.openSettings);
  const openDialog = useStore(s => s.openDialog);
  const modal = useStore(s => s.modal);
  const projects = useStore(s => s.projects);
  const templates = useStore(s => s.templates);
  const projectCatalog = useStore(s => s.projectCatalog);
  const templateCatalog = useStore(s => s.templateCatalog);
  const texInfo = useStore(s => s.texInfo);
  const createProject = useStore(s => s.createProject);
  const openProject = useStore(s => s.openProject);
  const loadProjects = useStore(s => s.loadProjects);
  const importZip = useStore(s => s.importZip);
  const toast = useStore(s => s.toast);

  const fileRef = useRef(null);
  const tplFileRef = useRef(null);
  const [tab, setTab] = useState('projects');
  const [detailId, setDetailId] = useState(null);
  const [projectQuery, setProjectQuery] = useState('');
  const [templateQuery, setTemplateQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [templateType, setTemplateType] = useState('all');
  const [importing, setImporting] = useState(false);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  const browsingProjects = tab === 'projects';
  const readyTemplates = templates.filter(template => template.available !== false);
  const query = browsingProjects ? projectQuery : templateQuery;
  const setQuery = browsingProjects ? setProjectQuery : setTemplateQuery;
  const catalog = browsingProjects ? projectCatalog : templateCatalog;
  const itemCount = browsingProjects ? projects.length : readyTemplates.length;
  const templateName = tpl => lang === 'zh' ? tpl.name : (tpl.nameEn || tpl.name);
  const templateDesc = tpl => lang === 'zh' ? tpl.desc : (tpl.descEn || tpl.desc);
  const templatesById = new Map(templates.map(item => [item.id, item]));
  const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
  const availableProjects = projects.filter(project => {
    const template = templatesById.get(project.template);
    return matchesQuery(projectQuery, project.name, project.mainFile, project.compiler,
      project.template, template?.name, template?.nameEn);
  }).sort((a, b) => {
    if (sort === 'name') return collator.compare(a.name, b.name);
    if (sort === 'oldest') return a.createdAt - b.createdAt;
    return b.updatedAt - a.updatedAt;
  });
  const availableTemplates = readyTemplates.filter(template =>
    (templateType === 'all' || !!template.custom === (templateType === 'custom')) && matchesTemplate(template, templateQuery));
  const visibleItems = browsingProjects ? availableProjects : availableTemplates;
  const filtered = !!query.trim() || (!browsingProjects && templateType !== 'all');
  const searchLabel = browsingProjects ? tr('搜索项目', 'Search projects') : tr('搜索模板', 'Search templates');

  function useTemplate(tpl) {
    openDialog({
      kind: 'input',
      title: tr('使用模板', 'Use template') + ' — ' + templateName(tpl),
      label: t('projectName'),
      value: templateName(tpl).split(INVALID_NAME).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80),
      placeholder: tr('我的新论文', 'My new paper'),
      okText: t('create'),
      onOk: (name) => runLibraryAction(async () => {
        if (!name?.trim()) return;
        const p = await createProject({ name: name.trim(), template: tpl.id, compiler: tpl.compiler });
        await openProject(p.id);
      }),
    });
  }

  async function handleImport(event, importTemplate = false) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || importing) return;
    setImporting(true);
    const name = file.name.replace(/\.zip$/i, '');
    try {
      if (importTemplate) {
        const tpl = await api.importTemplate(file, name);
        await loadProjects();
        setTemplateType('all');
        setTemplateQuery('');
        toast(tr('模板已导入', 'Template imported') + ' · ' + tpl.name, 'success');
      } else {
        const p = await importZip(file, name);
        setProjectQuery('');
        setSort('recent');
        toast(tr('项目已导入', 'Project imported') + ' · ' + p.name, 'success');
      }
    } catch (error) {
      toast(tr('导入失败', 'Import failed') + ' · ' + error.message, 'error');
    } finally {
      setImporting(false);
    }
  }

  function clearFilters() {
    setQuery('');
    if (!browsingProjects) setTemplateType('all');
  }

  function chooseTab(next) {
    if (next === tab) return;
    setTab(next);
  }

  return (
    <div className="home home-library">
      <header className="home-topbar">
        <div className="brand">
          <img src="/leaf.svg" alt="" />
          <span className="name">CS<b>leaf</b></span>
        </div>
        <div className="home-topbar-spacer" />
        <button type="button" className="icon-btn" title={t('language')} onClick={toggleLang}><LangIcon /></button>
        <button type="button" className="icon-btn" title={t('theme')} onClick={toggleTheme}>
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
        <HelpButton context="quickstart" size={16} />
        <button type="button" className="icon-btn" title={t('settings')} onClick={() => openSettings('compile')}><SettingsIcon /></button>
      </header>

      <main className="home-body">
        <div className="library-heading">
          <div>
            <h1>{browsingProjects ? t('myProjects') : tr('模板库', 'Templates')}</h1>
            {browsingProjects && <p>{tr('保存在这台电脑上的 LaTeX 项目', 'LaTeX projects stored on this computer')}</p>}
            {!browsingProjects && <p>{tr('从内置模板或您导入的模板创建项目', 'Create a project from a built-in or imported template')}</p>}
          </div>
          {browsingProjects && texInfo && (
            <button type="button" className={'btn small library-tex ' + (texInfo.available ? 'ready' : 'missing')}
              onClick={() => openSettings('compile')}>
              {texInfo.available ? <CheckIcon width={14} height={14} /> : <AlertIcon width={14} height={14} />}
              {texInfo.available ? texInfo.distro : t('noTex')}
            </button>
          )}
        </div>

        <div className="home-toolbar">
          <nav className="home-tabs" aria-label={tr('项目库视图', 'Library view')}>
            <button type="button" className={'home-tab' + (browsingProjects ? ' active' : '')} aria-pressed={browsingProjects}
              onClick={() => chooseTab('projects')}>
              {tr('项目', 'Projects')} {(projectCatalog.phase === 'ready' || projects.length > 0) && <span className="home-tab-count">{projects.length}</span>}
            </button>
            <button type="button" className={'home-tab' + (!browsingProjects ? ' active' : '')} aria-pressed={!browsingProjects}
              onClick={() => chooseTab('templates')}>
              {tr('模板', 'Templates')} {(templateCatalog.phase === 'ready' || readyTemplates.length > 0) && <span className="home-tab-count">{readyTemplates.length}</span>}
            </button>
          </nav>
          <div className="library-actions">
            {browsingProjects ? (
              <>
                <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={importing}>
                  <UploadIcon width={14} height={14} /> {importing ? t('loading') : t('importZip')}
                </button>
                <button type="button" className="btn primary" onClick={() => openModal('newproject')}>
                  <PlusIcon width={14} height={14} /> {t('newProject')}
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => tplFileRef.current?.click()} disabled={importing}>
                <UploadIcon width={14} height={14} /> {importing ? t('loading') : t('importTemplate')}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept=".zip" hidden onChange={e => handleImport(e)} />
          <input ref={tplFileRef} type="file" accept=".zip" hidden onChange={e => handleImport(e, true)} />
        </div>

        {itemCount > 0 && (
          <div className="library-filter">
            <label className="library-search">
              <SearchIcon width={15} height={15} />
              <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            {browsingProjects ? (
              <select aria-label={tr('项目排序', 'Sort projects')} value={sort} onChange={e => setSort(e.target.value)}>
                <option value="recent">{tr('最近修改', 'Recently updated')}</option>
                <option value="name">{tr('按名称', 'Name')}</option>
                <option value="oldest">{tr('最早创建', 'Oldest created')}</option>
              </select>
            ) : (
              <select aria-label={tr('模板来源', 'Template source')} value={templateType} onChange={e => setTemplateType(e.target.value)}>
                <option value="all">{tr('全部来源', 'All sources')}</option>
                <option value="builtin">{tr('内置模板', 'Built-in')}</option>
                <option value="custom">{tr('我的模板', 'My templates')}</option>
              </select>
            )}
          </div>
        )}

        {catalog.phase === 'error' && (
          <div className={'library-state library-state-error' + (itemCount ? ' library-state-inline' : '')} role="alert">
            <div>
              <strong>{browsingProjects ? tr('无法加载项目', 'Could not load projects') : tr('无法加载模板', 'Could not load templates')}</strong>
              {catalog.error && <p>{catalog.error}</p>}
            </div>
            <button type="button" className="btn small" onClick={loadProjects}>{tr('重试', 'Retry')}</button>
          </div>
        )}
        {itemCount === 0 && ['idle', 'loading'].includes(catalog.phase) && (
          <div className="library-state" role="status"><span className="spin"><RefreshIcon width={16} height={16} /></span>{t('loading')}</div>
        )}
        {itemCount === 0 && catalog.phase === 'ready' && (
          <div className="library-state library-empty">
            <FolderIcon width={24} height={24} />
            <div>
              <strong>{browsingProjects ? tr('还没有项目', 'No projects yet') : tr('还没有模板', 'No templates yet')}</strong>
              <p>{browsingProjects ? tr('新建一个项目，或从模板库选择起点。', 'Start a new project or choose a starting point from the template library.')
                : tr('导入 ZIP 文件，把常用项目保存为模板。', 'Import a ZIP to reuse a project as a template.')}</p>
            </div>
            {browsingProjects && <button type="button" className="btn" onClick={() => chooseTab('templates')}>{tr('浏览模板', 'Browse templates')}</button>}
          </div>
        )}
        {itemCount > 0 && visibleItems.length === 0 && (
          <div className="library-state library-empty" role="status">
            <SearchIcon width={22} height={22} />
            <div>
              <strong>{tr('没有匹配结果', 'No matches')}</strong>
              <p>{tr('换个关键词，或清除筛选条件。', 'Try a different search or clear the filters.')}</p>
            </div>
            <button type="button" className="btn small" onClick={clearFilters}>{tr('清除筛选', 'Clear filters')}</button>
          </div>
        )}
        {filtered && visibleItems.length > 0 && (
          <p className="library-result-count" role="status">
            {tr(`匹配 ${visibleItems.length} 项`, visibleItems.length === 1 ? '1 match' : `${visibleItems.length} matches`)}
          </p>
        )}

        {visibleItems.length > 0 && (
          <div className="project-grid">
            {browsingProjects
              ? availableProjects.map(project => (
                <ProjectCard key={project.id} project={project} templateName={templatesById.has(project.template)
                  ? templateName(templatesById.get(project.template)) : ''} />
              ))
              : availableTemplates.map(tpl => (
                <TemplateCard key={tpl.id} template={tpl} name={templateName(tpl)} description={templateDesc(tpl)}
                  onOpen={() => setDetailId(tpl.id)} onUse={() => useTemplate(tpl)} />
              ))}
          </div>
        )}
        {browsingProjects && ['ready', 'error'].includes(projectCatalog.phase) && <Onboarding />}
      </main>

      {modal === 'newproject' && <NewProjectModal />}
      {detailId && <TemplateDetailModal id={detailId} onClose={() => setDetailId(null)}
        onUse={tpl => { setDetailId(null); useTemplate(tpl); }} />}
    </div>
  );
}

function ProjectCard({ project, templateName }) {
  const lang = useStore(s => s.lang);
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const openDialog = useStore(s => s.openDialog);
  const openProject = useStore(s => s.openProject);
  const toast = useStore(s => s.toast);
  const { id, name, updatedAt, mainFile, compiler, shared } = project;
  const style = cover(project.template);
  const date = updatedAt ? new Date(updatedAt) : null;

  return (
    <article className="project-card library-card">
      <div className="top">
        <div className="cover" aria-hidden="true" style={{ background: style.g }}>{style.letter}</div>
        <div className="library-card-copy">
          <h2><button type="button" className="title project-open" title={name} onClick={() => openProject(id)}>{name}</button></h2>
          <div className="meta">
            {date && <time dateTime={date.toISOString()} title={date.toLocaleString(lang)}>{fmtRel(updatedAt, lang)}</time>}
            {templateName && <span>{templateName}</span>}
            {shared && <span className="badge yellow">{tr('协作中', 'Sharing')}</span>}
          </div>
        </div>
      </div>
      <div className="proj-foot">
        <div className="library-project-file">
          <span className="badge soft" title={mainFile}>{mainFile}</span>
          <span className="library-engine" title={t('compiler')}>{compiler}</span>
        </div>
        <div className="actions">
          <button type="button" className="icon-btn" title={t('saveAsTemplate')} onClick={() => {
            openDialog({
              kind: 'input', title: t('saveAsTemplate'),
              label: tr('模板名称（可选描述，用 | 分隔）', 'Template name (optional: name | description)'),
              value: name, okText: t('save'),
              onOk: value => runLibraryAction(async () => {
                const [templateName, description] = value.split('|').map(part => part.trim());
                if (!templateName) return;
                await api.saveCustomTemplate(id, { name: templateName, desc: description || '' });
                await useStore.getState().loadProjects();
                toast(tr('已存为模板', 'Saved as template') + ' · ' + templateName, 'success');
              }),
            });
          }}><BookmarkIcon /></button>
          <button type="button" className="icon-btn" title={t('rename')} onClick={() => {
            openDialog({
              kind: 'input', title: t('rename'), value: name, okText: t('rename'),
              onOk: value => runLibraryAction(() => useStore.getState().renameProject(id, value.trim())),
            });
          }}><EditIcon /></button>
          <button type="button" className="icon-btn" title={t('duplicate')} onClick={async () => {
            try {
              const copy = await useStore.getState().duplicateProject(id);
              toast(tr('项目已复制', 'Project duplicated') + (copy?.name ? ' · ' + copy.name : ''), 'success');
            } catch (error) { toast(error.message, 'error'); }
          }}><CopyIcon /></button>
          <a className="icon-btn" title={t('export')} href={'/api/projects/' + id + '/export'} download><DownloadIcon /></a>
          <button type="button" className="icon-btn" title={t('delete')} onClick={() => {
            openDialog({
              kind: 'confirm', title: t('confirmDelete'), danger: true, okText: t('delete'),
              message: t('confirmDeleteMsg') + ' (' + name + ')',
              onOk: () => runLibraryAction(() => useStore.getState().removeProject(id)),
            });
          }}><TrashIcon /></button>
        </div>
      </div>
    </article>
  );
}

function TemplateCard({ template, name, description, onOpen, onUse }) {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const openDialog = useStore(s => s.openDialog);
  const style = cover(template.id);
  return (
    <article className="project-card tpl-use-card library-card">
      <div className="top">
        <div className="cover" aria-hidden="true" style={{ background: style.g }}>{style.letter}</div>
        <div className="library-card-copy">
          <h2><button type="button" className="title project-open" title={name} onClick={onOpen}>{name}</button></h2>
          <div className="meta">
            {(template.tags || []).map(tag => <span key={tag} className="badge">{tag}</span>)}
            {template.custom && <span className="badge yellow">{tr('我的模板', 'Mine')}</span>}
          </div>
        </div>
      </div>
      <p className="tpl-use-desc">{description}</p>
      <div className="proj-foot">
        <span className="badge green">{template.compiler}</span>
        <div className="actions">
          {template.custom && <button type="button" className="icon-btn" title={t('delete')} onClick={() => {
            openDialog({
              kind: 'confirm', title: t('confirmDelete'), danger: true, okText: t('delete'),
              message: t('confirmDeleteMsg') + ' (' + name + ')',
              onOk: () => runLibraryAction(async () => {
                await api.deleteCustomTemplate(template.id);
                await useStore.getState().loadProjects();
              }),
            });
          }}><TrashIcon /></button>}
          <button type="button" className="btn small" aria-label={tr('使用模板 ' + name, 'Use template ' + name)} onClick={onUse}>{tr('使用', 'Use')}</button>
        </div>
      </div>
    </article>
  );
}

function NewProjectModal() {
  const closeModal = useStore(s => s.closeModal);
  const templates = useStore(s => s.templates).filter(template => template.available !== false);
  const templateCatalog = useStore(s => s.templateCatalog);
  const createProject = useStore(s => s.createProject);
  const openProject = useStore(s => s.openProject);
  const lang = useStore(s => s.lang);
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const dialogRef = useRef(null);
  const nameRef = useRef(null);
  const [selected, setSelected] = useState(templates.some(tpl => tpl.id === 'article') ? 'article' : 'blank');
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allTemplates = templates.length ? templates : [{ id: 'blank', name: '空白项目', nameEn: 'Blank project' }];
  const active = allTemplates.find(template => template.id === selected) || allTemplates[0];
  const visibleTemplates = allTemplates.filter(template => matchesTemplate(template, query));
  const templateName = tpl => lang === 'zh' ? tpl.name : (tpl.nameEn || tpl.name);
  const templateDesc = tpl => lang === 'zh' ? tpl.desc : (tpl.descEn || tpl.desc);

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    dialog.showModal();
    nameRef.current?.focus();
    return () => {
      dialog.close();
      queueMicrotask(() => { if (opener?.isConnected) opener.focus({ preventScroll: true }); });
    };
  }, []);

  async function create(event) {
    event.preventDefault();
    const title = name.trim();
    if (!title || busy) return;
    if (INVALID_NAME.test(title)) {
      setError(tr('项目名称不能包含这些字符：\\ / : * ? " < > |', 'Project names cannot contain these characters: \\ / : * ? " < > |'));
      nameRef.current?.focus();
      return;
    }
    setError('');
    setBusy(true);
    try {
      const project = await createProject({ name: title, template: active.id, compiler: active.compiler });
      closeModal();
      await openProject(project.id);
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="modal library-create" aria-labelledby="library-create-title"
      onCancel={event => { event.preventDefault(); if (!busy) closeModal(); }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy) closeModal(); }}>
      <form onSubmit={create}>
        <div className="modal-head"><h3 id="library-create-title">{t('newProject')}</h3></div>
        <div className="modal-body">
          <div className="form-row">
            <label htmlFor="new-project-name">{t('projectName')}</label>
            <input ref={nameRef} id="new-project-name" required maxLength={80} value={name} aria-invalid={!!error}
              placeholder={tr('例如：NeurIPS 论文初稿', 'e.g. NeurIPS paper draft')}
              onChange={e => { setName(e.target.value); setError(''); }} />
          </div>
          {error && <p className="library-create-error" role="alert">{error}</p>}
          <fieldset className="library-create-templates">
            <legend>{t('chooseTemplate')}</legend>
            {templates.length > 0 && <label className="library-search">
              <SearchIcon width={15} height={15} />
              <input type="search" aria-label={tr('搜索模板', 'Search templates')} placeholder={tr('搜索模板', 'Search templates')}
                value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
            </label>}
            {templateCatalog.phase === 'error' && !templates.length && (
              <p className="library-result-count" role="status">{tr('模板库暂时无法加载。可以先创建空白项目。', 'The template library is unavailable. You can start with a blank project.')}</p>
            )}
            <div className="tpl-grid">
              {visibleTemplates.map(template => {
                const style = cover(template.id);
                return (
                  <label className={'tpl-card' + (active.id === template.id ? ' selected' : '')} key={template.id}>
                    <div className="library-choice">
                      <span className="icon" aria-hidden="true" style={{ background: style.g }}>{style.letter}</span>
                      <span className="name">{templateName(template)}</span>
                      <input type="radio" name="template" value={template.id} checked={active.id === template.id}
                        aria-label={templateName(template)} onChange={() => setSelected(template.id)} />
                    </div>
                    {templateDesc(template) && <span className="desc">{templateDesc(template)}</span>}
                    {template.compiler && <span className="library-engine">{template.compiler}</span>}
                  </label>
                );
              })}
            </div>
            {visibleTemplates.length === 0 && <p className="library-result-count" role="status">{tr('没有匹配的模板', 'No matching templates')}</p>}
          </fieldset>
        </div>
        <div className="modal-foot">
          <span className="library-create-selected" title={templateName(active)}>{templateName(active)}</span>
          <button type="button" className="btn" disabled={busy} onClick={closeModal}>{t('cancel')}</button>
          <button type="submit" className="btn primary" disabled={!name.trim() || busy}>
            <PlusIcon width={14} height={14} /> {busy ? t('loading') : t('create')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
