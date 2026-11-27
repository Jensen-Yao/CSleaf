import { create } from 'zustand';
import { api, setGuestToken } from './api';
import { makeT, detectLang } from './i18n';
import { live, defaultUser } from './live';

const LS = {
  get(key, def) {
    try { const v = localStorage.getItem(`csleaf.${key}`); return v == null ? def : JSON.parse(v); }
    catch { return def; }
  },
  set(key, val) { try { localStorage.setItem(`csleaf.${key}`, JSON.stringify(val)); } catch { /* ignore */ } },
};

let saveTimers = new Map(); // path -> timer
let compileTimer = null;
/** A compile requested while one was running; started as soon as that one finishes. */
let pendingCompile = null;
let pendingTimer = null;
function runPendingCompile() {
  if (!pendingCompile) return;
  const next = pendingCompile;
  pendingCompile = null;
  // a short pause lets a burst of saves collapse into one compile
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => useStore.getState().compile(next.silent, next.opts), 120);
}
let lintTimer = null;
let diagSeq = 0;
let collabMod = null;
const loadCollab = () => (collabMod ||= import('./collab.js'));
let markersMod = null;
const loadMarkers = () => (markersMod ||= import('./markers.js'));

/** Progress of a collaborator's compile, worded in the viewer's language (the server sends the facts). */
function compilePhaseMessage(m, tr) {
  if (m.phase === 'pass') return tr(`第 ${m.pass} 轮编译 · ${m.tool}`, `pass ${m.pass} · ${m.tool}`);
  if (m.phase === 'index') return tr('生成索引 (makeindex)', 'building the index (makeindex)');
  if (m.phase === 'bib') return tr(`运行参考文献 (${m.tool})`, `running ${m.tool}`);
  if (m.phase === 'rerun') return tr('目录或交叉引用有更新，再编译一轮', 'one more pass');
  return m.message || '';
}

export const PRESETS = ['three', 'split', 'left', 'editor', 'pdf'];const DEFAULT_LAYOUT = { sidebarWidth: 250, previewWidth: 520, previewHeight: 340, logHeight: 200, preset: 'three', maximize: null, sidebarOpen: true, previewOpen: true, logOpen: false };

export const useStore = create((set, get) => ({
  // ---------- modals & dialogs ----------
  modal: null, // 'settings' | 'palette' | 'quickopen' | 'shortcuts' | 'stats' | 'search' | 'help' | null
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  settingsTab: 'compile',
  openSettings: (tab = 'compile') => set({ modal: 'settings', settingsTab: tab }),

  // ---------- help center ----------
  help: { page: 'quickstart', q: '' },
  /** Open the Help Center on a page id (or the page a context maps to). */
  openHelp: (page = 'quickstart', q = '') => {
    try { localStorage.setItem('csleaf.helpSeen', '1'); } catch { /* ignore */ }
    set({ modal: 'help', help: { page, q } });
  },

  // bilingual in-app dialogs (replace native prompt/confirm)
  dialog: null, // {kind:'input'|'confirm', title, label?, value?, placeholder?, okText?, danger?, onOk(value)}
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),

  // ---------- ui ----------
  lang: detectLang(),
  theme: LS.get('theme', 'dark'),
  t(key) { return makeT(get().lang)(key); },
  tr(zh, en) { return get().lang === 'zh' ? zh : en; },
  setLang: (lang) => { LS.set('lang', lang); set({ lang }); },
  toggleLang: () => get().setLang(get().lang === 'zh' ? 'en' : 'zh'),
  setTheme: (theme) => { LS.set('theme', theme); document.documentElement.dataset.theme = theme; set({ theme }); },
  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),

  editor: { fontSize: LS.get('fontSize', 14), wordWrap: LS.get('wordWrap', true), minimap: LS.get('minimap', false) },
  setEditorPref: (patch) => {
    const editor = { ...get().editor, ...patch };
    Object.entries(patch).forEach(([k, v]) => LS.set(k, v));
    set({ editor });
  },

  // ---------- layout ----------
  layout: { ...DEFAULT_LAYOUT, ...LS.get('layout', {}) },
  setLayout: (patch) => {
    const layout = { ...get().layout, ...patch };
    LS.set('layout', layout);
    set({ layout });
  },
  setPreset: (preset) => get().setLayout({ preset, maximize: null }),
  togglePanel: (name) => {
    if (name === 'log') set((s) => ({ layout: { ...s.layout, logOpen: !s.layout.logOpen } }));
    else set((s) => ({ layout: { ...s.layout, [`${name}Open`]: !s.layout[`${name}Open`] } }));
  },
  maximize: (pane) => set((s) => ({ layout: { ...s.layout, maximize: pane } })),
  toggleMaximize: (pane) => set((s) => ({ layout: { ...s.layout, maximize: s.layout.maximize === pane ? null : pane } })),
  resetLayout: () => get().setLayout({ ...DEFAULT_LAYOUT }),

  // user preferences (editor-local)
  prefs: {
    autoSync: LS.get('autoSync', true), pdfDark: LS.get('pdfDark', false), showHints: LS.get('showHints', false),
    lint: LS.get('lintOn', true),
  },
  setPref: (key, value) => { LS.set(key === 'lint' ? 'lintOn' : key, value); set((s) => ({ prefs: { ...s.prefs, [key]: value } })); },

  sidebarTab: 'files',
  setSidebarTab: (tab) => set({ sidebarTab: tab }),

  // ---------- toasts ----------
  toasts: [],
  toast(message, kind = 'info', ms = 2600) {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })), ms);
  },

  // ---------- system ----------
  texInfo: null,
  systemInfo: null,
  serverSettings: { autoCompile: true, timeoutMs: 120000, texPath: '', history: true },
  isGuest: false,
  loadSystem: async () => {
    try {
      const [texInfo, serverSettings, systemInfo] = await Promise.all([api.texInfo(), api.getSettings(), api.systemInfo()]);
      set({ texInfo, serverSettings, systemInfo });
    } catch (e) { console.error(e); }
  },
  loadGuestSystem: () => set({ texInfo: { available: true, distro: 'TeX' }, isGuest: true }),
  reDetectTex: async () => {
    const texInfo = await api.texInfo(true);
    set({ texInfo });
    return texInfo;
  },
  saveServerSettings: async (patch) => {
    const saved = await api.saveSettings(patch);
    set({ serverSettings: saved });
    return saved;
  },

  // ---------- home ----------
  projects: [],
  templates: [],
  loadProjects: async () => {
    if (get().isGuest) return;
    try {
      const [projects, templates] = await Promise.all([api.projects(), api.templates()]);
      set({ projects, templates });
    } catch { /* not the owner (share link) or server restarting */ }
  },
  createProject: async (body) => {
    const p = await api.createProject(body);
    set((s) => ({ projects: [p, ...s.projects] }));
    return p;
  },
  importZip: async (file, name) => {
    const p = await api.importProject(file, name);
    set((s) => ({ projects: [p, ...s.projects] }));
    return p;
  },
  removeProject: async (id) => {
    await api.deleteProject(id);
    set((s) => ({ projects: s.projects.filter(p => p.id !== id) }));
  },
  duplicateProject: async (id) => {
    const p = await api.duplicateProject(id);
    set((s) => ({ projects: [p, ...s.projects] }));
  },
  renameProject: async (id, name) => {
    await api.patchProject(id, { name });
    set((s) => ({ projects: s.projects.map(p => p.id === id ? { ...p, name } : p) }));
  },

  // ---------- workspace ----------
  view: /^#\/s\/[A-Za-z0-9_-]+/.test(location.hash) ? 'join' : 'home',   // home | project | join | ended
  project: null,      // {id, name, mainFile, compiler, options, shared, shareMode}
  tree: null,
  tabs: [],           // [{path, name, dirty, content, binary, view}]
  activePath: null,
  cursor: { line: 1, col: 1 },
  outline: [],
  wordCount: { cjk: 0, words: 0 },
  collab: { active: false, mode: 'edit', isOwner: true, status: 'offline', users: [], share: null },
  collabGen: 0,       // bump to force editors to re-bind their collaborative session
  joinInfo: null,     // {token, info} while on the join screen
  findBarApi: null,
  diagnostics: { lint: {}, engine: null, at: 0 },

  /** Wire the live channel to the store (idempotent). */
  initLive: () => {
    if (get()._liveInited) return;
    set({ _liveInited: true });
    live.onStatus((s) => set((st) => ({ collab: { ...st.collab, status: s } })));
    live.on('presence', (m) => { if (get().project?.id === m.projectId) set((st) => ({ collab: { ...st.collab, users: m.users || [] } })); });
    live.on('compile', (m) => get().onRemoteCompile(m));
    live.on('tree', () => { clearTimeout(get()._treeTimer); set({ _treeTimer: setTimeout(() => get().refreshTree(), 250) }); });
    live.on('saved', () => get().scheduleLint(1200));
    live.on('file-removed', (m) => {
      if (m.projectId !== get().project?.id || !m.path) return;
      if (m.path) get().dropTabsUnder(m.path);
    });
    live.on('file-renamed', (m) => {
      if (m.projectId !== get().project?.id) return;
      set((s) => ({
        tabs: s.tabs.map(t => t.path === m.from ? { ...t, path: m.to, name: m.to.split('/').pop() } : t),
        activePath: s.activePath === m.from ? m.to : s.activePath,
      }));
    });
    live.on('share-mode', (m) => { if (m.projectId === get().project?.id) set((st) => ({ collab: { ...st.collab, mode: m.mode } })); });
    live.on('share-ended', (m) => get().onShareEnded(m.projectId));
    live.on('project-deleted', (m) => get().onShareEnded(m.projectId, true));
    live.on('history-restored', async (m) => {
      if (m.projectId !== get().project?.id) return;
      await loadCollab().then((c) => c.resetProjectSessions(m.projectId));
      await get().reloadOpenFiles();
      set((s) => ({ collabGen: s.collabGen + 1 }));
      get().toast(get().tr('协作者恢复了历史版本，文件已重新加载', 'A collaborator restored a snapshot; files reloaded'), 'info', 3600);
    });
  },

  openProject: async (id) => {
    get().initLive();
    await get().leaveProject();
    set({ view: 'project', project: null, tree: null, tabs: [], activePath: null, collab: { active: false, mode: 'edit', isOwner: true, status: 'offline', users: [], share: null } });
    const meta = await api.tree(id);
    const shared = !!meta.shared;
    set({
      project: { id, name: meta.name || id, mainFile: meta.mainFile, compiler: meta.compiler || 'latexmk', options: meta.options || {} },
      tree: meta.tree,
      collab: { active: shared, mode: meta.shareMode || 'edit', isOwner: true, status: 'offline', users: [], share: null },
    });
    live.watch(id);
    get().refreshShare();
    const flatFiles = flattenFiles(meta.tree).map(f => f.path);
    const saved = LS.get(`tabs.${id}`, null);
    const toOpen = (saved && saved.length ? saved : flatFiles.filter(p => /\.(tex)$/i.test(p)).slice(0, 1))
      .filter(p2 => flatFiles.includes(p2)).slice(0, 8);
    for (const path of toOpen) await get().openFile(path, false);
    if (toOpen.length) set({ activePath: toOpen[0] });
    get().refreshDiagnostics();
    if (get().texInfo?.available) get().compile(true);
  },

  /** Guest: enter the project a share link points to. */
  enterShared: async () => {
    const { joinInfo } = get();
    if (!joinInfo) return;
    get().initLive();
    live.resume();
    setGuestToken(joinInfo.token);
    live.user = { ...defaultUser('访客'), name: joinInfo.name || defaultUser('访客').name };
    set({ isGuest: true, view: 'project', project: null, tree: null, tabs: [], activePath: null, systemInfo: { convert: !!joinInfo.info.convert }, texInfo: { available: true, distro: 'TeX' } });
    const meta = await api.tree(joinInfo.info.projectId);
    set({
      project: { id: meta.id, name: meta.name, mainFile: meta.mainFile, compiler: meta.compiler, options: meta.options || {} },
      tree: meta.tree,
      collab: { active: true, mode: meta.shareMode || joinInfo.info.mode, isOwner: false, status: 'offline', users: [], share: null },
    });
    live.watch(meta.id);
    await get().openFile(meta.mainFile, true);
    get().refreshDiagnostics();
    get().compile(true);
    history.replaceState(null, '', location.pathname);
  },

  onShareEnded: (projectId, deleted = false) => {
    if (projectId !== get().project?.id) return;
    const st = get();
    loadCollab().then((c) => c.closeProjectSessions(projectId));
    if (st.collab.isOwner) {
      set((s) => ({ collab: { ...s.collab, active: false, mode: 'edit', users: [] }, project: s.project ? { ...s.project, shared: false } : null }));
      st.toast(st.tr('局域网协作已关闭', 'LAN sharing stopped'), 'info');
    } else {
      live.pause(); // the share is over: do not keep reconnecting
      live.unwatch(projectId);
      set({ view: 'ended', project: null, tree: null, tabs: [], activePath: null, collab: { active: false, mode: 'edit', isOwner: false, status: 'offline', users: [], share: null } });
    }
  },

  refreshShare: async () => {
    const { project, collab } = get();
    if (!project || !collab.isOwner) return;
    try {
      const share = await api.getShare(project.id);
      set((s) => ({ collab: { ...s.collab, share } }));
    } catch { /* not shared / not owner */ }
  },
  startShare: async (mode = 'edit') => {
    const { project } = get();
    const share = await api.setShare(project.id, mode);
    set((s) => ({
      collab: { ...s.collab, active: true, mode, share },
      project: { ...s.project, shared: true },
      collabGen: s.collabGen + 1,
    }));
    get().loadProjects();
    return share;
  },
  setShareMode: async (mode) => {
    const share = await api.setShare(get().project.id, mode);
    set((s) => ({ collab: { ...s.collab, mode, share } }));
  },
  resetShareLink: async () => {
    const share = await api.setShare(get().project.id, get().collab.mode, true);
    set((s) => ({ collab: { ...s.collab, share } }));
  },
  stopShare: async () => {
    await api.setShare(get().project.id, null);
    set((s) => ({ collab: { ...s.collab, active: false, share: null, users: [] }, project: { ...s.project, shared: false }, collabGen: s.collabGen + 1 }));
    get().loadProjects();
  },

  goHome: async () => {
    await get().saveAll();
    clearTimeout(compileTimer);
    clearTimeout(pendingTimer);
    pendingCompile = null;
    await get().leaveProject();
    set({ view: 'home', project: null, tree: null, tabs: [], activePath: null, compileState: { running: false, phase: '', message: '', result: null }, collab: { active: false, mode: 'edit', isOwner: true, status: 'offline', users: [], share: null }, history: [] });
    get().loadProjects();
  },

  /** Leave the current project: drop collaborative sessions, close the live room subscriptions, free models. */
  leaveProject: async () => {
    const { project } = get();
    clearTimeout(lintTimer);
    if (project) {
      live.unwatch(project.id);
      if (collabMod) collabMod.closeProjectSessions(project.id);
      const m = await loadMarkers();
      for (const tab of get().tabs) { m.clearMarkers(tab.path); m.disposeModel(tab.path); }
    }
  },

  reloadOpenFiles: async () => {
    const { project, tabs } = get();
    if (!project) return;
    for (const tab of tabs) {
      try {
        const data = await api.readFile(project.id, tab.path);
        const m = await loadMarkers();
        const model = m.getModel(tab.path);
        if (!data.binary && model && model.getValue() !== data.content) model.setValue(data.content);
        set((s) => ({ tabs: s.tabs.map(t => t.path === tab.path ? { ...t, content: data.binary ? '' : data.content, original: data.binary ? '' : data.content, dirty: false } : t) }));
      } catch { /* file gone */ }
    }
  },

  setMainFile: async (mainFile) => {
    const { project } = get();
    if (!project) return;
    set({ project: { ...project, mainFile } });
    await api.patchProject(project.id, { mainFile });
  },
  setCompiler: async (compiler) => {
    const { project } = get();
    if (!project) return;
    set({ project: { ...project, compiler } });
    await api.patchProject(project.id, { compiler });
    get().refreshDiagnostics();
  },
  setOption: async (key, value) => {
    const { project } = get();
    if (!project) return;
    const options = { ...(project.options || {}), [key]: value };
    set({ project: { ...project, options } });
    await api.patchProject(project.id, { options: { [key]: value } });
  },

  refreshTree: async () => {
    const { project } = get();
    if (!project) return;
    try {
      const meta = await api.tree(project.id);
      set({ tree: meta.tree, project: { ...get().project, mainFile: meta.mainFile, compiler: meta.compiler, options: meta.options || {} } });
      get().scheduleLint(600);
    } catch { /* project gone */ }
  },

  openFile: async (path, activate = true) => {
    const { tabs, project } = get();
    const existing = tabs.find(t => t.path === path);
    if (existing) { if (activate) set({ activePath: path }); return; }
    const data = await api.readFile(project.id, path);
    const name = path.split('/').pop();
    const tab = {
      path, name,
      binary: data.binary || false,
      base64: data.base64 || null,
      content: data.binary ? '' : data.content,
      original: data.binary ? '' : data.content,
      dirty: false,
      view: defaultView(path, data.binary),
    };
    set((s) => {
      const next = [...s.tabs, tab].slice(-12);
      persistTabs(next, s.project.id);
      return { tabs: next, activePath: activate ? path : s.activePath };
    });
    get().applyMarkers();
  },
  closeTab: (path, force = false) => {
    set((s) => {
      const idx = s.tabs.findIndex(t => t.path === path);
      if (idx === -1) return {};
      const tab = s.tabs[idx];
      if (tab.dirty && !force) {
        s.openDialog({
          kind: 'confirm', title: s.t('closeUnsaved'), danger: true,
          message: `${path} ${s.lang === 'zh' ? '有未保存的修改，关闭后将丢失。' : 'has unsaved changes that will be lost.'}`,
          onOk: () => useStore.getState().closeTab(path, true),
        });
        return {};
      }
      const next = s.tabs.filter(t => t.path !== path);
      const activePath = s.activePath === path ? (next[Math.min(idx, next.length - 1)]?.path ?? null) : s.activePath;
      persistTabs(next, s.project.id);
      return { tabs: next, activePath };
    });
    loadMarkers().then((m) => { m.clearMarkers(path); m.disposeModel(path); });
  },
  dropTabsUnder: (pathPrefix) => {
    set((s) => {
      const next = s.tabs.filter(t => t.path !== pathPrefix && !t.path.startsWith(pathPrefix + '/'));
      const activePath = next.some(t => t.path === s.activePath) ? s.activePath : (next[0]?.path ?? null);
      persistTabs(next, s.project.id);
      return { tabs: next, activePath };
    });
  },
  moveTab: (from, to) => {
    set((s) => {
      const next = [...s.tabs];
      const i = next.findIndex(t => t.path === from);
      if (i < 0) return {};
      const [item] = next.splice(i, 1);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
      persistTabs(next, s.project.id);
      return { tabs: next };
    });
  },
  setTabView: (path, view) => set((s) => ({ tabs: s.tabs.map(t => t.path === path ? { ...t, view } : t) })),
  setActive: (path) => set({ activePath: path }),

  updateContent: (path, content) => {
    const collab = get().collab.active;
    set((s) => {
      const tabs = s.tabs.map(t => t.path === path ? { ...t, content, dirty: collab ? false : content !== t.original, original: collab ? content : t.original } : t);
      return { tabs };
    });
    if (collab) return;
    clearTimeout(saveTimers.get(path));
    saveTimers.set(path, setTimeout(() => get().saveFile(path), 900));
  },

  saveFile: async (path) => {
    const tab = get().tabs.find(t => t.path === path);
    if (!tab || tab.binary || !tab.dirty) return;
    if (get().collab.active) return; // collaborative files are persisted by the server
    try {
      await api.writeFile(get().project.id, path, tab.content);
      set((s) => ({ tabs: s.tabs.map(t => t.path === path ? { ...t, original: t.content, dirty: false } : t) }));
      get().scheduleLint(700);
      if (get().serverSettings.autoCompile) {
        clearTimeout(compileTimer);
        // Short, because it is safe to be short: a request that arrives while a compile is
        // running is queued rather than dropped, so an early compile can never leave the PDF stale.
        compileTimer = setTimeout(() => get().compile(true, { auto: true }), 700);
      }
    } catch (e) {
      get().toast(`Save failed: ${e.message}`, 'error');
    }
  },
  saveAll: async () => {
    const dirty = get().tabs.filter(t => t.dirty);
    await Promise.all(dirty.map(t => get().saveFile(t.path)));
  },

  // file ops
  createEntry: async (path, type) => {
    await api.createEntry(get().project.id, path, type);
    await get().refreshTree();
    if (type === 'file') await get().openFile(path);
    get().toast(`${type === 'file' ? '📄' : '📁'} ${path}`, 'success', 1800);
  },
  renameEntry: async (path, newName) => {
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    const newPath = parent + newName;
    await api.renameEntry(get().project.id, path, newName);
    const m = await loadMarkers();
    m.clearMarkers(path); m.disposeModel(path);
    set((s) => ({
      tabs: s.tabs.map(t => (t.path === path ? { ...t, path: newPath, name: newName } : t)),
      activePath: s.activePath === path ? newPath : s.activePath,
    }));
    await get().refreshTree();
  },
  deleteEntry: async (path) => {
    await api.deleteEntry(get().project.id, path);
    const m = await loadMarkers();
    m.clearMarkers(path); m.disposeModel(path);
    set((s) => {
      const tabs = s.tabs.filter(t => t.path !== path && !t.path.startsWith(path + '/'));
      const activePath = s.activePath === path ? (tabs[0]?.path ?? null) : s.activePath;
      return { tabs, activePath };
    });
    await get().refreshTree();
  },
  uploadFiles: async (targetDir, files) => {
    const r = await api.uploadFiles(get().project.id, targetDir, files);
    await get().refreshTree();
    get().toast(get().tr(`已上传 ${files.length} 个文件`, `Uploaded ${files.length} file(s)`), 'success');
    return r.saved || [];
  },
  cleanProject: async () => {
    const r = await api.cleanProject(get().project.id);
    get().toast(get().tr(`已清理 ${r.removed} 个辅助文件`, `Removed ${r.removed} aux file(s)`), 'success');
  },

  // outline / cursor / counts (called by editor)
  setOutline: (outline) => set({ outline }),
  setCursor: (cursor) => set({ cursor }),
  setWordCount: (wordCount) => set({ wordCount }),

  // ---------- diagnostics ----------
  scheduleLint: (delay = 500) => {
    clearTimeout(lintTimer);
    lintTimer = setTimeout(() => get().refreshDiagnostics(), delay);
  },
  refreshDiagnostics: async () => {
    const { project } = get();
    if (!project || get().prefs.lint === false) return;
    const seq = ++diagSeq;
    try {
      const d = await api.lint(project.id);
      if (seq !== diagSeq) return; // a newer request superseded this one
      set({ diagnostics: { lint: d.files || {}, engine: d.engine, at: Date.now() } });
      get().applyMarkers();
    } catch { /* project may be gone */ }
  },
  /** Push lint + compile markers of every open file into its Monaco model. */
  applyMarkers: async () => {
    const { tabs, diagnostics, compileState } = get();
    if (!tabs.length) return;
    const [mm, dg] = await Promise.all([loadMarkers(), import('./diagnostics.js')]);
    const { applyMarkersFor } = mm;
    const { lintToMarker, compileToMarker } = dg;
    const tr = get().tr;
    const result = compileState.result;
    for (const tab of tabs) {
      if (tab.binary) continue;
      const lint = (diagnostics.lint[tab.path] || []).map((m) => lintToMarker(m, tr)).filter(Boolean);
      const compile = result ? [...(result.log?.errors || []), ...(result.log?.warnings || [])]
        .filter((e) => e.file === tab.path && e.line && !BOX_ONLY.has(e.kind))
        .map((e) => compileToMarker(e, tr)) : [];
      applyMarkersFor(tab.path, [...compile, ...lint]);
    }
  },

  // ---------- compile ----------
  compileState: { running: false, phase: '', message: '', result: null },
  pdfVersion: 0,
  pdfFile: null,
  logOpenTab: 'issues',

  bumpPdf: (pdfFile) => set((s) => ({ pdfFile: pdfFile || s.pdfFile, pdfVersion: s.pdfVersion + 1 })),
  setLogTab: (tab) => set({ logOpenTab: tab }),

  compile: async (silent = false, opts = {}) => {
    const { project } = get();
    if (!project) return;
    if (get().compileState.running) {
      // A compile is in flight. Drop-on-the-floor would leave the PDF stale when the edit
      // that triggered this request happened after that compile read the files — so remember
      // that another round is wanted and run it as soon as the current one finishes.
      pendingCompile = { silent, opts };
      return;
    }
    // the compiler reads files from disk: flush pending edits first so Ctrl+Enter right after typing is not stale
    await Promise.all(get().tabs.filter((t) => t.dirty).map((t) => get().saveFile(t.path)));
    if (get().compileState.running) { pendingCompile = { silent, opts }; return; }
    const originId = Math.random().toString(36).slice(2);
    set({ compileState: { running: true, phase: 'starting', message: '', result: get().compileState.result, originId } });
    if (!silent) set((s) => ({ layout: { ...s.layout, logOpen: true }, logOpenTab: 'issues' }));
    try {
      const result = await api.compile(project.id, { root: project.mainFile, compiler: project.compiler, originId, auto: !!opts.auto, force: !!opts.force });
      get().finishCompile(result, { silent, manual: !silent && !opts.auto });
    } catch (e) {
      set({ compileState: { running: false, phase: 'error', message: e.message, result: get().compileState.result } });
      if (!silent) get().toast(`${get().t('compileFailed')}: ${e.message}`, 'error', 4200);
    }
  },
  finishCompile: (result, { silent = true, manual = false } = {}) => {
    if (!result || result.reason === 'cancelled') { set((s) => ({ compileState: { ...s.compileState, running: false, phase: 'done' } })); runPendingCompile(); return; }
    const t = get().t;
    set({ compileState: { running: false, phase: 'done', message: '', result, originId: null } });
    if (result.skipped) {
      // nothing changed: the PDF on screen is already the right one, so do not reload it
      runPendingCompile();
      return;
    }
    if (result.pdf) get().bumpPdf(result.pdf);
    if (!silent) {
      if (result.timedOut) get().toast(t('compileTimedOut'), 'error', 5200);
      else if (result.reason === 'engine-failed') get().toast(`${t('compileFailed')}: ${t('compileEngineFailed')}`, 'error', 5200);
      else if (result.ok) get().toast(t('compileOk'), 'success');
      else if (result.status === 'success-with-errors') get().toast(t('compileWarn'), 'warn');
      else get().toast(`${t('compileFailed')}${result.message ? ': ' + result.message : ''}`, 'error', 4200);
    }
    if (!result.ok || result.log?.errors?.length) set((s) => ({ layout: { ...s.layout, logOpen: true }, logOpenTab: 'issues' }));
    get().applyMarkers();            // compile markers at once
    get().refreshDiagnostics();      // rule findings a moment later
    get().loadHistory();
    if (manual && result.ok && get().prefs.autoSync) setTimeout(() => window.dispatchEvent(new CustomEvent('csleaf:forward-sync')), 700);
    if (result.ok) { try { localStorage.setItem('csleaf.compiledOnce', '1'); } catch { /* ignore */ } window.dispatchEvent(new CustomEvent('csleaf:compiled')); }
    runPendingCompile();
  },
  onRemoteCompile: (m) => {
    if (m.projectId !== get().project?.id) return;
    const st = get();
    if (m.originId && m.originId === st.compileState.originId) return; // our own request
    if (m.event === 'start') set({ compileState: { running: true, phase: 'starting', message: st.tr('协作者正在编译…', 'A collaborator is compiling…'), result: st.compileState.result } });
    else if (m.event === 'phase') set((s) => ({ compileState: { ...s.compileState, phase: m.phase, message: compilePhaseMessage(m, st.tr) } }));
    else if (m.event === 'done') get().finishCompile(m.result, { silent: true });
    else if (m.event === 'error') set((s) => ({ compileState: { ...s.compileState, running: false, phase: 'error', message: m.message } }));
  },
  cancelCompile: async () => {
    // "Stop" means stop: a compile queued during this one, or one still waiting for its
    // debounce, is dropped as well — otherwise the engine would start again right after
    // the stop and the button would seem to do nothing. The next edit queues a fresh one.
    pendingCompile = null;
    clearTimeout(pendingTimer);
    clearTimeout(compileTimer);
    try { await api.cancelCompile(get().project.id); } catch { /* ignore */ }
  },

  // ---------- version history ----------
  history: [],
  loadHistory: async () => {
    const { project } = get();
    if (!project) return;
    try { set({ history: await api.history(project.id) }); } catch { /* ignore */ }
  },
  takeSnapshot: async (reason) => {
    await api.snapshot(get().project.id, reason || 'manual');
    await get().loadHistory();
  },
  restoreSnapshot: async (ts, paths) => {
    const { project } = get();
    const r = await api.restoreSnapshot(project.id, ts, paths);
    get().toast(get().tr(`已恢复 ${r.restored} 个文件（恢复前的状态已自动备份）`, `Restored ${r.restored} file(s); the previous state was saved first`), 'success', 4000);
    return r;
  },
  clearHistory: async () => {
    await api.clearHistory(get().project.id);
    set({ history: [] });
  },

  // ---------- AI ----------
  ai: { config: null, task: null, ctrl: null },
  aiFocus: 0,
  loadAiConfig: async () => {
    if (get().isGuest) return;
    try {
      const config = await api.aiConfig();
      set((s) => ({ ai: { ...s.ai, config } }));
    } catch { /* owner only */ }
  },
  /** Open the AI panel on a problem: compile error, rule finding or selected text. */
  aiStart: async (task) => {
    // { mode, title, body: {…}, target?: {path, range} }
    const id = Date.now();
    const ctrl = new AbortController();
    set((s) => ({ ai: { ...s.ai, task: { ...task, id, status: 'streaming', text: '', error: '', fix: null }, ctrl }, sidebarTab: 'ai' }));
    try {
      const text = await stream(task.body, { signal: ctrl.signal, onDelta: (d) => {
        const cur = get().ai.task;
        if (cur && cur.id === id) set((s) => ({ ai: { ...s.ai, task: { ...s.ai.task, text: s.ai.task.text + d } } }));
      } });
      const { parseFix } = await import('./api.js');
      set((s) => ({ ai: { ...s.ai, task: s.ai.task && s.ai.task.id === id ? { ...s.ai.task, status: 'done', text, fix: parseFix(text) } : s.ai.task } }));
    } catch (e) {
      if (ctrl.signal.aborted) { set((s) => ({ ai: { ...s.ai, task: s.ai.task && s.ai.task.id === id ? { ...s.ai.task, status: 'done' } : s.ai.task } })); return; }
      set((s) => ({ ai: { ...s.ai, task: s.ai.task && s.ai.task.id === id ? { ...s.ai.task, status: 'error', error: e.message } : s.ai.task } }));
    }
  },
  aiStop: () => { get().ai.ctrl?.abort(); },
  closeAi: () => { get().ai.ctrl?.abort(); set((s) => ({ ai: { ...s.ai, task: null, ctrl: null } })); },
  reAskAi: () => set({ aiFocus: Date.now() }),
  /** Explain a compile error or rule finding in the AI panel. */
  aiExplain: ({ mode = 'explain-error', path, line, message, hint }) => {
    const lang = get().lang;
    return get().aiStart({
      mode, title: (message || '').slice(0, 48) || get().tr('问题解读', 'Explain'),
      target: { path, line },
      body: { mode, projectId: get().project?.id, path, line, message, hint, lang },
    });
  },
  aiOnSelection: (mode, path, selection, text, title) => {
    const lang = get().lang;
    return get().aiStart({
      mode, title,
      target: { path, range: selection, selection: text },
      body: { mode, selection: text, path, lang },
    });
  },
  /** Replace the selection an AI task was started on (polish / translate results). */
  aiReplaceSelection: async () => {
    const { ai, project } = get();
    const task = ai.task;
    if (!task?.target?.range || !task.text?.trim()) return false;
    const { getModel } = await loadMarkers();
    const model = getModel(task.target.path);
    if (!model) return false;
    const r = task.target.range;
    // the model sometimes wraps plain text in a code fence; strip it
    const text = stripFence(task.text);
    model.pushEditOperations([], [{ range: { startLineNumber: r.startLineNumber, startColumn: r.startColumn, endLineNumber: r.endLineNumber, endColumn: r.endColumn }, text, forceMoveMarkers: true }], () => null);
    get().toast(get().tr('已替换选区', 'Selection replaced'), 'success');
    return true;
  },
  /** Apply the {search, replace} fix proposed for an explained problem. */
  aiApplyFix: async () => {
    const { ai } = get();
    const task = ai.task;
    const fix = task?.fix;
    if (!fix) return false;
    const { getModel } = await loadMarkers();
    const model = getModel(task.target?.path || get().activePath);
    if (!model) return false;
    const text = model.getValue();
    const line = task.target?.line || 1;
    const from = Math.max(0, model.getOffsetAt({ lineNumber: Math.max(1, line - 20), column: 1 }) - 0);
    let at = text.indexOf(fix.search, from);
    if (at < 0) at = text.indexOf(fix.search);
    if (at < 0) { get().toast(get().tr('在文件中没找到 AI 要替换的片段（文件可能已改动），请手动修改', 'Could not locate the snippet to replace; please edit manually'), 'warn', 4200); return false; }
    const sPos = model.getPositionAt(at); const ePos = model.getPositionAt(at + fix.search.length);
    model.pushEditOperations([], [{ range: { startLineNumber: sPos.lineNumber, startColumn: sPos.column, endLineNumber: ePos.lineNumber, endColumn: ePos.column }, text: fix.replace, forceMoveMarkers: true }], () => null);
    window.__csleaf_editor?.revealLineInCenter(sPos.lineNumber);
    get().toast(get().tr('已应用 AI 的修改建议', 'Fix applied'), 'success');
    return true;
  },
}));


// ---------- helpers ----------
function stripFence(text) {
  const t = String(text ?? '').trim();
  const m = t.match(/^```[a-zA-Z]*\r?\n([\s\S]*?)\r?\n```$/);
  return (m ? m[1] : t).trim();
}

async function stream(body, opts) {
  const { streamAI } = await import('./api.js');
  return streamAI(body, opts);
}

//排版类提示只进问题面板，不在编辑器里画波浪线
const BOX_ONLY = new Set(['overfull', 'underfull', 'rerun', 'hyperref-token', 'hyperref-dest', 'undefined-summary']);
const PREVIEW_EXT = /\.(md|markdown|docx|doc|pptx?|xlsx?|odt|ods|odp|rtf|epub|png|jpe?g|gif|webp|svg|bmp|avif|pdf|html?|csv|tsv)$/i;
export const isPreviewable = (path) => PREVIEW_EXT.test(path);
function defaultView(path, binary) {
  if (binary) return 'preview';
  return /\.(md|markdown|html?|csv|tsv)$/i.test(path) ? 'preview' : 'source';
}

function flattenFiles(node, out = []) {
  if (!node) return out;
  for (const child of node.children || []) {
    if (child.type === 'file') out.push(child);
    else flattenFiles(child, out);
  }
  return out;
}

function persistTabs(tabs, projectId) {
  if (projectId) LS.set(`tabs.${projectId}`, tabs.map(t => t.path));
}
