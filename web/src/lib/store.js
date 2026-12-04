import { create } from 'zustand';
import { api, parseFix, setGuestToken, streamAI } from './api';
import { latexChanges } from './aiReview.js';
import { makeT, detectLang } from './i18n';
import { live, defaultUser } from './live';

const LS = {
  get(key, def) {
    try { const v = localStorage.getItem(`csleaf.${key}`); return v == null ? def : JSON.parse(v); }
    catch { return def; }
  },
  set(key, val) { try { localStorage.setItem(`csleaf.${key}`, JSON.stringify(val)); } catch { /* ignore */ } },
};

const saveTimers = new Map(); // path -> timer
const saveRequests = new Map(); // path -> in-flight write promise
let workspaceRevision = 0;
let projectOpenSequence = 0;
let fileOpenSequence = 0;
let compileTimer = null;
/** A compile requested while one was running; started as soon as that one finishes. */
let pendingCompile = null;
let pendingTimer = null;
function runPendingCompile() {
  if (!pendingCompile) return;
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    const next = pendingCompile;
    pendingCompile = null;
    if (next?.revision === workspaceRevision) useStore.getState().compile(next.silent, next.opts);
  }, 120);
}

function queueCompile(silent, opts) {
  const previous = pendingCompile?.revision === workspaceRevision ? pendingCompile : null;
  pendingCompile = {
    revision: workspaceRevision,
    silent: (previous?.silent ?? true) && silent,
    opts: { force: !!(opts.force || previous?.opts.force), auto: !!opts.auto && (previous?.opts.auto ?? true) },
  };
}
let lintTimer = null;
let diagSeq = 0;
let catalogRequest = 0;
let collabMod = null;
const loadCollab = () => (collabMod ||= import('./collab.js'));
let markersMod = null;
const loadMarkers = () => (markersMod ||= import('./markers.js'));
let nextAiTurn = 0;
const AI_SOURCE_LIMIT = 12000;

/** Progress of a collaborator's compile, worded in the viewer's language (the server sends the facts). */
function compilePhaseMessage(m, tr) {
  if (m.phase === 'pass') return tr(`第 ${m.pass} 轮编译 · ${m.tool}`, `pass ${m.pass} · ${m.tool}`);
  if (m.phase === 'index') return tr('生成索引 (makeindex)', 'building the index (makeindex)');
  if (m.phase === 'bib') return tr(`运行参考文献 (${m.tool})`, `running ${m.tool}`);
  if (m.phase === 'rerun') return tr('目录或交叉引用有更新，再编译一轮', 'one more pass');
  return m.message || '';
}

export const PRESETS = ['three', 'split', 'left', 'editor', 'pdf'];
export const SIDEBAR_QUERY = '(max-width: 999px)';
export const PANEL_SIZES = { sidebarWidth: 250, previewWidth: 520, previewHeight: 340, logHeight: 200 };
const DEFAULT_LAYOUT = { ...PANEL_SIZES, preset: 'three', sidebarOpen: true, previewOpen: true };
const TEMP_LAYOUT = { maximize: null, logOpen: false, drawerOpen: false, compactPane: 'editor' };
const INITIAL_BUILD = { running: false, phase: '', message: '', result: null };
const savedLayout = { ...DEFAULT_LAYOUT, ...LS.get('layout', {}) };
for (const key of Object.keys(PANEL_SIZES)) {
  if (!Number.isFinite(savedLayout[key]) || savedLayout[key] <= 0) savedLayout[key] = PANEL_SIZES[key];
}
if (!PRESETS.includes(savedLayout.preset)) savedLayout.preset = DEFAULT_LAYOUT.preset;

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
  layout: { ...savedLayout, ...TEMP_LAYOUT },
  setLayout: (patch) => {
    const layout = { ...get().layout, ...patch };
    if (Object.keys(patch).some(key => Object.hasOwn(DEFAULT_LAYOUT, key))) {
      LS.set('layout', Object.fromEntries(Object.keys(DEFAULT_LAYOUT).map(key => [key, layout[key]])));
    }
    set({ layout });
  },
  setPreset: (preset) => get().setLayout({
    preset, maximize: null, drawerOpen: false, compactPane: preset === 'pdf' ? 'pdf' : 'editor',
    ...(preset === 'editor' ? {} : { previewOpen: true }),
  }),
  togglePanel: (name) => {
    const { layout, setLayout, setPreset } = get();
    if (name === 'sidebar' && (matchMedia(SIDEBAR_QUERY).matches || ['editor', 'pdf'].includes(layout.preset))) {
      setLayout({ drawerOpen: layout.maximize ? true : !layout.drawerOpen, maximize: null });
    } else if (name === 'preview' && ['editor', 'pdf'].includes(layout.preset)) {
      setPreset(layout.preset === 'editor' ? 'three' : 'editor');
    } else {
      const key = `${name}Open`;
      setLayout({ [key]: name === 'sidebar' && layout.maximize ? true : !layout[key], maximize: null });
    }
  },
  maximize: (pane) => set((s) => ({ layout: { ...s.layout, maximize: pane } })),
  toggleMaximize: (pane) => set((s) => ({ layout: { ...s.layout, maximize: s.layout.maximize === pane ? null : pane } })),
  resetLayout: () => get().setLayout({ ...DEFAULT_LAYOUT, ...TEMP_LAYOUT }),

  // user preferences (editor-local)
  prefs: {
    autoSync: LS.get('autoSync', true), pdfDark: LS.get('pdfDark', false), showHints: LS.get('showHints', false),
    lint: LS.get('lintOn', true),
  },
  setPref: (key, value) => { LS.set(key === 'lint' ? 'lintOn' : key, value); set((s) => ({ prefs: { ...s.prefs, [key]: value } })); },

  sidebarTab: 'files',
  setSidebarTab: (tab) => {
    const { layout } = get();
    get().setLayout({ sidebarOpen: true, drawerOpen: true, maximize: layout.maximize === 'sidebar' ? 'sidebar' : null });
    set({ sidebarTab: tab });
  },
  revealSource: () => {
    const { layout, setLayout } = get();
    const patch = { compactPane: 'editor', drawerOpen: false, maximize: layout.maximize === 'editor' ? 'editor' : null };
    if (layout.preset === 'pdf') patch.preset = 'three';
    if (Object.keys(patch).some(key => patch[key] !== layout[key])) setLayout(patch);
  },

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
  projectCatalog: { phase: 'idle', error: '' },
  templateCatalog: { phase: 'idle', error: '' },
  loadProjects: async () => {
    if (get().isGuest) return;
    const request = ++catalogRequest;
    set(s => ({
      projectCatalog: { ...s.projectCatalog, phase: 'loading', error: '' },
      templateCatalog: { ...s.templateCatalog, phase: 'loading', error: '' },
    }));
    const load = async (itemsKey, stateKey, fetchItems) => {
      const previous = get()[itemsKey];
      try {
        const items = await fetchItems();
        if (request !== catalogRequest) return;
        if (get()[itemsKey] !== previous) return load(itemsKey, stateKey, fetchItems);
        set({ [itemsKey]: items, [stateKey]: { phase: 'ready', error: '' } });
      } catch (error) {
        if (request === catalogRequest) set({ [stateKey]: { phase: 'error', error: error.message } });
      }
    };
    await Promise.all([
      load('projects', 'projectCatalog', api.projects),
      load('templates', 'templateCatalog', api.templates),
    ]);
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
  projectOpenId: null,
  pendingReveal: null,
  savingFiles: [],
  saveError: '',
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
      get().renameOpenTabs(m.from, m.to);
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
    const seq = ++projectOpenSequence;
    set({ projectOpenId: id });
    get().initLive();
    try {
      const meta = await api.tree(id);
      if (seq !== projectOpenSequence || !(await get().saveAll()) || seq !== projectOpenSequence) return;
      await get().leaveProject();
      if (seq !== projectOpenSequence) return;
      const revision = workspaceRevision;
      set({
        view: 'project',
        project: { id, name: meta.name || id, mainFile: meta.mainFile, compiler: meta.compiler || 'latexmk', options: meta.options || {} },
        tree: meta.tree, tabs: [], activePath: null, pdfFile: compiledPdf(meta), compileState: INITIAL_BUILD,
        collab: { active: !!meta.shared, mode: meta.shareMode || 'edit', isOwner: true, status: live.status, users: [], share: null },
      });
      get().setLayout(TEMP_LAYOUT);
      live.watch(id);
      get().refreshShare();
      const files = flattenFiles(meta.tree).map(f => f.path);
      const saved = LS.get(`tabs.${id}`, []);
      const savedTabs = Array.isArray(saved) ? saved.filter(path => files.includes(path)) : [];
      const first = [LS.get(`active.${id}`, null), savedTabs[0], meta.mainFile, files.find(p => /\.tex$/i.test(p))].find(path => files.includes(path));
      const restored = new Set([first, ...savedTabs.slice(0, 7)]);
      restored.delete(undefined);
      for (const path of restored) {
        if (workspaceRevision !== revision) return;
        try {
          await get().openFile(path, false);
          if (path === first && workspaceRevision === revision && !get().activePath) set({ activePath: first });
        } catch { /* a saved tab may have been moved since the tree was listed */ }
      }
      if (workspaceRevision !== revision) return;
      get().refreshDiagnostics();
      if (get().texInfo?.available) get().compile(true);
    } catch (e) {
      if (seq === projectOpenSequence) get().toast(get().tr(`打开项目失败：${e.message}`, `Could not open project: ${e.message}`), 'error', 4500);
    } finally {
      if (seq === projectOpenSequence) set({ projectOpenId: null });
    }
  },

  /** Guest: enter the project a share link points to. */
  enterShared: async () => {
    const { joinInfo } = get();
    if (!joinInfo) return;
    get().initLive();
    live.resume();
    setGuestToken(joinInfo.token);
    live.user = { ...defaultUser('访客'), name: joinInfo.name || defaultUser('访客').name };
    set({ isGuest: true, view: 'project', project: null, tree: null, tabs: [], activePath: null, pdfFile: null, compileState: INITIAL_BUILD, systemInfo: { convert: !!joinInfo.info.convert }, texInfo: { available: true, distro: 'TeX' } });
    get().setLayout(TEMP_LAYOUT);
    const meta = await api.tree(joinInfo.info.projectId);
    set({
      project: { id: meta.id, name: meta.name, mainFile: meta.mainFile, compiler: meta.compiler, options: meta.options || {} },
      tree: meta.tree,
      pdfFile: compiledPdf(meta),
      collab: { active: true, mode: meta.shareMode || joinInfo.info.mode, isOwner: false, status: 'offline', users: [], share: null },
    });
    live.watch(meta.id);
    await get().openFile(meta.mainFile, false);
    set({ activePath: meta.mainFile });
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
      if (get().project?.id !== project.id) return;
      set((s) => ({ collab: { ...s.collab, share } }));
    } catch { /* not shared / not owner */ }
  },
  startShare: async (mode = 'edit') => {
    const { project } = get();
    if (!(await get().saveAll()) || get().project?.id !== project.id) throw new Error(get().tr('请先保存当前项目中的修改。', 'Save current project changes before sharing.'));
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
    const seq = ++projectOpenSequence;
    set({ projectOpenId: null });
    if (!(await get().saveAll()) || seq !== projectOpenSequence) return;
    await get().leaveProject();
    if (seq !== projectOpenSequence) return;
    set({ view: 'home', project: null, tree: null, tabs: [], activePath: null, pdfFile: null, compileState: INITIAL_BUILD, collab: { active: false, mode: 'edit', isOwner: true, status: 'offline', users: [], share: null }, history: [] });
    get().loadProjects();
  },

  /** Leave the current project: drop collaborative sessions, close the live room subscriptions, free models. */
  leaveProject: async () => {
    const { project, tabs } = get();
    workspaceRevision++;
    diagSeq++;
    for (const timer of saveTimers.values()) clearTimeout(timer);
    saveTimers.clear();
    saveRequests.clear();
    clearTimeout(compileTimer);
    clearTimeout(pendingTimer);
    pendingCompile = null;
    get().closeAi();
    clearTimeout(lintTimer);
    set({ savingFiles: [], saveError: '', pendingReveal: null, cursor: { line: 1, col: 1 }, outline: [],
      wordCount: { cjk: 0, words: 0 }, history: [], diagnostics: { lint: {}, engine: null, at: 0 } });
    if (project) {
      live.unwatch(project.id);
      if (collabMod) collabMod.closeProjectSessions(project.id);
      const m = await loadMarkers();
      for (const tab of tabs) m.disposeModel(tab.path);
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
    if (!project || project.mainFile === mainFile) return;
    const revision = workspaceRevision;
    const meta = await api.patchProject(project.id, { mainFile });
    if (revision !== workspaceRevision) return;
    set((s) => ({
      project: { ...s.project, mainFile: meta.mainFile },
      pdfFile: meta.pdf || null,
      pdfVersion: s.pdfVersion + 1,
      compileState: s.compileState.running ? s.compileState : INITIAL_BUILD,
    }));
    get().refreshDiagnostics();
  },
  setCompiler: async (compiler) => {
    const { project } = get();
    if (!project || project.compiler === compiler) return;
    const revision = workspaceRevision;
    const meta = await api.patchProject(project.id, { compiler });
    if (revision !== workspaceRevision) return;
    set(s => ({ project: { ...s.project, compiler: meta.compiler } }));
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
    const revision = workspaceRevision;
    try {
      const meta = await api.tree(project.id);
      if (revision !== workspaceRevision) return;
      const changedRoot = get().project.mainFile !== meta.mainFile;
      set(s => ({
        tree: meta.tree,
        project: { ...s.project, mainFile: meta.mainFile, compiler: meta.compiler, options: meta.options || {} },
        ...(changedRoot ? { pdfFile: compiledPdf(meta), pdfVersion: s.pdfVersion + 1, compileState: s.compileState.running ? s.compileState : INITIAL_BUILD } : {}),
      }));
      get().scheduleLint(600);
    } catch { /* project gone */ }
  },

  openFile: async (path, activate = true) => {
    const { tabs, project } = get();
    if (!project) return false;
    const seq = activate ? ++fileOpenSequence : fileOpenSequence;
    const revision = workspaceRevision;
    if (tabs.some(tab => tab.path === path)) {
      if (activate) get().setActive(path);
      return true;
    }
    const data = await api.readFile(project.id, path);
    if (revision !== workspaceRevision) return false;
    const tab = {
      path, name: path.split('/').pop(),
      binary: !!data.binary,
      base64: data.base64 || null,
      content: data.binary ? '' : data.content,
      original: data.binary ? '' : data.content,
      dirty: false,
      view: defaultView(path, data.binary),
    };
    set((s) => {
      if (s.tabs.some(item => item.path === path)) return {};
      const next = [...s.tabs, tab];
      persistTabs(next, project.id);
      return { tabs: next };
    });
    if (activate && seq === fileOpenSequence) get().setActive(path);
    get().applyMarkers();
    return !activate || get().activePath === path;
  },
  closeTab: (path, force = false) => {
    const st = get();
    const index = st.tabs.findIndex(tab => tab.path === path);
    if (index < 0) return;
    const revision = workspaceRevision;
    if (st.tabs[index].dirty && !force) {
      st.openDialog({
        kind: 'confirm', title: st.t('closeUnsaved'), danger: true,
        message: st.tr(`${path} 有未保存的修改。关闭后将丢失这些修改。`, `${path} has unsaved changes. Closing discards those changes.`),
        onOk: () => { if (revision === workspaceRevision) get().closeTab(path, true); },
      });
      return;
    }
    clearTimeout(saveTimers.get(path));
    saveTimers.delete(path);
    const next = st.tabs.filter(tab => tab.path !== path);
    const activePath = st.activePath === path ? (next[Math.min(index, next.length - 1)]?.path ?? null) : st.activePath;
    persistTabs(next, st.project.id);
    LS.set(`active.${st.project.id}`, activePath);
    set({ tabs: next, activePath });
    loadMarkers().then(m => { if (revision === workspaceRevision && !get().tabs.some(tab => tab.path === path)) m.disposeModel(path); });
  },
  dropTabsUnder: (pathPrefix) => {
    const { project, tabs } = get();
    if (!project) return;
    const removed = tabs.filter(tab => tab.path === pathPrefix || tab.path.startsWith(pathPrefix + '/'));
    for (const tab of removed) {
      clearTimeout(saveTimers.get(tab.path));
      saveTimers.delete(tab.path);
    }
    const revision = workspaceRevision;
    set((s) => {
      const next = s.tabs.filter(t => !removed.includes(t));
      const activePath = next.some(t => t.path === s.activePath) ? s.activePath : (next[0]?.path ?? null);
      persistTabs(next, s.project.id);
      LS.set(`active.${s.project.id}`, activePath);
      return { tabs: next, activePath };
    });
    loadMarkers().then(m => {
      if (revision !== workspaceRevision) return;
      for (const tab of removed) if (!get().tabs.some(t => t.path === tab.path)) m.disposeModel(tab.path);
    });
  },
  renameOpenTabs: (from, to) => {
    const { project, tabs, activePath } = get();
    if (!project || !from || !to) return;
    const affected = tabs.filter(tab => tab.path === from || tab.path.startsWith(from + '/'));
    if (!affected.length) return;
    const rename = path => to + path.slice(from.length);
    const next = tabs.map(tab => affected.includes(tab)
      ? { ...tab, path: rename(tab.path), name: rename(tab.path).split('/').pop() } : tab);
    const active = affected.some(tab => tab.path === activePath) ? rename(activePath) : activePath;
    for (const tab of affected) {
      clearTimeout(saveTimers.get(tab.path));
      saveTimers.delete(tab.path);
      if (tab.dirty) saveTimers.set(rename(tab.path), setTimeout(() => get().saveFile(rename(tab.path)), 900));
    }
    persistTabs(next, project.id);
    LS.set(`active.${project.id}`, active);
    set({ tabs: next, activePath: active });
    const revision = workspaceRevision;
    loadMarkers().then(m => {
      if (revision !== workspaceRevision) return;
      for (const tab of affected) if (!get().tabs.some(t => t.path === tab.path)) m.disposeModel(tab.path);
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
  setActive: (path) => {
    const { project, tabs } = get();
    if (!project || !tabs.some(tab => tab.path === path)) return;
    fileOpenSequence++;
    LS.set(`active.${project.id}`, path);
    get().revealSource();
    set({ activePath: path });
  },
  goToSource: async (path, line, column) => {
    const target = path?.replace(/^\.\//, '');
    if (!target) return false;
    const revision = workspaceRevision;
    try {
      if (!(await get().openFile(target)) || revision !== workspaceRevision || get().activePath !== target) return false;
      const tab = get().tabs.find(item => item.path === target);
      if (!tab || tab.binary) return false;
      if (tab.view !== 'source') get().setTabView(target, 'source');
      if (line) set({ pendingReveal: { path: target, line, column } });
      return true;
    } catch (e) {
      if (revision === workspaceRevision) get().toast(get().tr(`无法打开 ${target}：${e.message}`, `Could not open ${target}: ${e.message}`), 'error');
      return false;
    }
  },

  updateContent: (path, content) => {
    const { collab, tabs } = get();
    if (!tabs.some(tab => tab.path === path)) return;
    set((s) => ({
      tabs: s.tabs.map(t => t.path === path
        ? { ...t, content, dirty: collab.active ? false : content !== t.original, original: collab.active ? content : t.original }
        : t),
    }));
    if (collab.active) return;
    clearTimeout(saveTimers.get(path));
    saveTimers.set(path, setTimeout(() => get().saveFile(path), 900));
  },

  saveFile: (path) => {
    const { project, collab, tabs } = get();
    clearTimeout(saveTimers.get(path));
    saveTimers.delete(path);
    if (saveRequests.has(path)) return saveRequests.get(path);
    if (!project || collab.active || !tabs.some(t => t.path === path && t.dirty && !t.binary)) return Promise.resolve(true);
    const revision = workspaceRevision;
    const compileFlush = get().compileState.phase === 'saving';
    set(s => ({ savingFiles: [...s.savingFiles, path] }));
    const save = async () => {
      try {
        while (workspaceRevision === revision) {
          const tab = get().tabs.find(t => t.path === path);
          if (!tab?.dirty || get().collab.active) return true;
          const sent = tab.content;
          await api.writeFile(project.id, path, sent);
          if (workspaceRevision !== revision) return false;
          set(s => ({ tabs: s.tabs.map(t => t.path === path ? { ...t, original: sent, dirty: t.content !== sent } : t) }));
          get().scheduleLint(700);
          if (get().serverSettings.autoCompile && !compileFlush && get().compileState.phase !== 'saving') {
            clearTimeout(compileTimer);
            compileTimer = setTimeout(() => {
              if (workspaceRevision === revision && get().serverSettings.autoCompile) get().compile(true, { auto: true });
            }, 700);
          }
        }
        return false;
      } catch (e) {
        if (workspaceRevision === revision) {
          set({ saveError: get().tr(`${path} 保存失败：${e.message}`, `Could not save ${path}: ${e.message}`) });
          get().toast(get().saveError, 'error', 4500);
        }
        return false;
      } finally {
        if (workspaceRevision === revision) {
          saveRequests.delete(path);
          set(s => ({ savingFiles: s.savingFiles.filter(file => file !== path), saveError: s.tabs.some(t => t.dirty) ? s.saveError : '' }));
        }
      }
    };
    const request = save();
    saveRequests.set(path, request);
    return request;
  },
  saveAll: async () => {
    const revision = workspaceRevision;
    while (workspaceRevision === revision) {
      const { tabs, savingFiles, collab } = get();
      if (collab.active) return true;
      const paths = new Set([...savingFiles, ...tabs.filter(tab => tab.dirty).map(tab => tab.path)]);
      if (!paths.size) return true;
      const results = await Promise.all([...paths].map(path => get().saveFile(path)));
      if (!results.every(Boolean)) return false;
    }
    return false;
  },

  // file ops
  createEntry: async (path, type) => {
    await api.createEntry(get().project.id, path, type);
    await get().refreshTree();
    if (type === 'file') await get().openFile(path);
    get().toast(`${type === 'file' ? '📄' : '📁'} ${path}`, 'success', 1800);
  },
  renameEntry: async (path, newName) => {
    const { project, tr } = get();
    const revision = workspaceRevision;
    if (!(await get().saveAll()) || revision !== workspaceRevision) throw new Error(tr('请先保存修改再重命名。', 'Save your changes before renaming.'));
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    await api.renameEntry(project.id, path, newName);
    if (revision !== workspaceRevision) return;
    get().renameOpenTabs(path, parent + newName);
    await get().refreshTree();
  },
  deleteEntry: async (path) => {
    const revision = workspaceRevision;
    await api.deleteEntry(get().project.id, path);
    if (revision !== workspaceRevision) return;
    get().dropTabsUnder(path);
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
    if (!get().tabs.length) return;
    const [mm, dg] = await Promise.all([loadMarkers(), import('./diagnostics.js')]);
    const { tabs, diagnostics, compileState, tr } = get();
    const { applyMarkersFor } = mm;
    const { lintToMarker, compileToMarker, BOX_ONLY } = dg;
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
  compileState: INITIAL_BUILD,
  pdfVersion: 0,
  pdfFile: null,
  logOpenTab: 'issues',

  bumpPdf: (pdfFile) => set((s) => ({ pdfFile: pdfFile || s.pdfFile, pdfVersion: s.pdfVersion + 1 })),
  setLogTab: (tab) => set({ logOpenTab: tab }),

  compile: async (silent = false, opts = {}) => {
    const { project, compileState, tr } = get();
    if (!project) return;
    if (compileState.running) { queueCompile(silent, opts); return; }
    clearTimeout(compileTimer);
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    if (pendingCompile) {
      queueCompile(silent, opts);
      ({ silent, opts } = pendingCompile);
      pendingCompile = null;
    }
    const revision = workspaceRevision;
    const originId = Math.random().toString(36).slice(2);
    const current = () => workspaceRevision === revision && get().compileState.originId === originId;
    set({ compileState: { ...compileState, running: true, phase: 'saving', message: tr('正在保存修改', 'Saving changes'), originId } });

    const saved = await get().saveAll();
    if (!current()) return;
    if (!saved) {
      set({ compileState: { ...compileState, running: false, phase: 'save-failed', message: get().saveError || tr('有尚未保存的修改', 'Some changes are unsaved'), originId: null } });
      pendingCompile = null;
      return;
    }
    const { mainFile, compiler } = get().project;
    set((s) => ({ compileState: { ...s.compileState, phase: 'starting', message: '' } }));
    try {
      const result = await api.compile(project.id, { root: mainFile, compiler, originId, auto: !!opts.auto, force: !!opts.force });
      if (!current()) return;
      if (get().project.mainFile !== mainFile || get().project.compiler !== compiler) {
        set({ compileState: INITIAL_BUILD });
        queueCompile(silent, opts);
        runPendingCompile();
        return;
      }
      get().finishCompile(result, { silent, manual: !silent && !opts.auto });
    } catch (e) {
      if (!current()) return;
      get().finishCompile({ ok: false, reason: 'request-failed', message: e.message }, { silent });
    }
  },
  finishCompile: (result, { silent = true, manual = false } = {}) => {
    const { project, compileState, tr, t } = get();
    if (!result || !project) return;
    if (result.reason === 'cancelled') {
      set({ compileState: { ...compileState, running: false, phase: 'cancelled', message: tr('编译已停止', 'Compile stopped'), originId: null } });
      runPendingCompile();
      return;
    }
    if (result.rootFile && result.rootFile !== project.mainFile) {
      set({ compileState: INITIAL_BUILD });
      runPendingCompile();
      return;
    }
    set({ compileState: { running: false, phase: 'done', message: '', result, originId: null } });
    if (result.pdf && (result.pdf !== get().pdfFile || !result.skipped && !result.retainedPdf)) get().bumpPdf(result.pdf);
    if (result.skipped) {
      get().applyMarkers();
      runPendingCompile();
      return;
    }
    if (!silent) {
      if (result.timedOut) get().toast(t('compileTimedOut'), 'error', 5200);
      else if (result.reason === 'engine-failed') get().toast(`${t('compileFailed')}：${t('compileEngineFailed')}`, 'error', 5200);
      else if (result.ok) get().toast(t('compileOk'), 'success');
      else if (result.status === 'success-with-errors') get().toast(t('compileWarn'), 'warn');
      else get().toast(`${t('compileFailed')}${result.message ? ' · ' + result.message : ''}`, 'error', 4200);
    }
    if (!result.ok || result.log?.errors?.length) {
      get().setLayout({ logOpen: true, maximize: null });
      set({ logOpenTab: 'issues' });
    }
    get().applyMarkers();
    get().refreshDiagnostics();
    get().loadHistory();
    if (manual && result.ok && get().prefs.autoSync) {
      const revision = workspaceRevision;
      setTimeout(() => {
        if (revision === workspaceRevision) window.dispatchEvent(new CustomEvent('csleaf:forward-sync'));
      }, 700);
    }
    if (result.ok) { try { localStorage.setItem('csleaf.compiledOnce', '1'); } catch { /* ignore */ } window.dispatchEvent(new CustomEvent('csleaf:compiled')); }
    runPendingCompile();
  },
  onRemoteCompile: (m) => {
    const st = get();
    if (m.projectId !== st.project?.id) return;
    if (m.rootFile && m.rootFile !== st.project.mainFile) return;
    const { compileState } = st;
    if (compileState.originId && m.originId !== compileState.originId) return;
    if (m.event === 'phase' && compileState.running && compileState.phase !== 'cancelling') {
      set({ compileState: { ...compileState, phase: m.phase, message: compilePhaseMessage(m, st.tr) } });
    } else if (!compileState.originId) {
      if (m.event === 'start') set({ compileState: { running: true, phase: 'starting', message: st.tr('协作者正在编译…', 'A collaborator is compiling…'), result: compileState.result } });
      else if (m.event === 'done') st.finishCompile(m.result);
      else if (m.event === 'error') st.finishCompile({ ok: false, reason: 'request-failed', message: m.message });
    }
  },
  cancelCompile: async () => {
    const { project, compileState, tr } = get();
    if (!project || !compileState.running || compileState.phase === 'cancelling') return;
    pendingCompile = null;
    clearTimeout(pendingTimer);
    clearTimeout(compileTimer);
    if (compileState.phase === 'saving') {
      set({ compileState: { ...compileState, running: false, phase: 'cancelled', message: tr('编译已停止', 'Compile stopped'), originId: null } });
      return;
    }
    const revision = workspaceRevision;
    set({ compileState: { ...compileState, phase: 'cancelling', message: tr('正在停止编译', 'Stopping compile') } });
    try {
      await api.cancelCompile(project.id);
    } catch (e) {
      if (workspaceRevision !== revision || get().compileState.phase !== 'cancelling') return;
      set({ compileState });
      get().toast(tr(`停止失败：${e.message}`, `Could not stop compile: ${e.message}`), 'error');
    }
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
  ai: { config: null, configStatus: 'idle', configError: '', turns: [], ctrl: null, question: '', attachment: null, includeHistory: true },
  loadAiConfig: async () => {
    if (get().isGuest || get().ai.configStatus === 'loading') return;
    set((s) => ({ ai: { ...s.ai, configStatus: 'loading', configError: '' } }));
    try {
      const config = await api.aiConfig();
      set((s) => ({ ai: { ...s.ai, config, configStatus: 'ready' } }));
    } catch (e) {
      set((s) => ({ ai: { ...s.ai, configStatus: 'error', configError: e.message } }));
    }
  },
  saveAiConfig: async (patch) => {
    const config = await api.saveAiConfig(patch);
    set((s) => ({ ai: { ...s.ai, config, configStatus: 'ready', configError: '' } }));
    return config;
  },
  setAiQuestion: (question) => set((s) => ({ ai: { ...s.ai, question } })),
  toggleAiHistory: () => set((s) => ({ ai: { ...s.ai, includeHistory: !s.ai.includeHistory } })),
  aiAttachSource: async () => {
    const { activePath, project } = get();
    const tab = get().tabs.find(t => t.path === activePath);
    if (!tab || tab.binary || tab.view !== 'source') return;
    const { pathOfEditor } = await loadMarkers();
    if (get().project?.id !== project?.id || get().activePath !== activePath) return;
    const editor = window.__csleaf_editor;
    const inEditor = pathOfEditor(editor) === activePath;
    const range = inEditor ? editor.getSelection() : null;
    const line = range?.startLineNumber || 1;
    let attachment;
    if (range && !range.isEmpty()) {
      const selection = editor.getModel().getValueInRange(range);
      if (selection.length > AI_SOURCE_LIMIT) {
        get().toast(get().tr('选区超过 12000 字符，请缩小后重试', 'Select fewer than 12,000 characters and try again'), 'warn');
        return;
      }
      attachment = { path: activePath, line, endLine: range.endLineNumber, range, selection };
    } else {
      const source = inEditor ? editor.getValue() : tab.content;
      const { from, to, context } = aiSourceExcerpt(source, line, 12);
      attachment = { path: activePath, line, from, endLine: to, context };
    }
    set((s) => ({ ai: { ...s.ai, attachment } }));
  },
  aiRemoveSource: () => set((s) => ({ ai: { ...s.ai, attachment: null } })),
  aiAsk: () => {
    const { ai, lang } = get();
    const instruction = ai.question.trim();
    if (!instruction || ai.ctrl) return;
    const target = ai.attachment;
    const source = target ? { path: target.path, line: target.line, selection: target.selection, context: target.context } : {};
    get().setAiQuestion('');
    get().aiRemoveSource();
    return get().aiStart({ mode: 'ask', title: instruction, target, body: { mode: 'ask', instruction, lang, ...source } });
  },
  /** Stream a turn. At most one request per workspace is active at any time. */
  aiStart: async (task, retry = false) => {
    const { ai, isGuest, project, sidebarTab } = get();
    if (isGuest || !project) return;
    if (sidebarTab !== 'ai' || task.mode !== 'ask') get().setSidebarTab('ai');
    if (ai.ctrl) {
      get().toast(get().tr('请先停止当前回复或等它完成', 'Wait for the current reply or stop it first'), 'info');
      return;
    }
    const id = retry ? task.id : ++nextAiTurn;
    const history = task.mode === 'ask' && ai.includeHistory ? aiHistory(ai.turns) : undefined;
    const body = retry ? task.body : { ...task.body, projectId: project.id, history };
    const turn = { ...task, body, id, status: 'streaming', text: '', error: '', errorCode: '', errorStatus: null, fix: null, applied: false };
    const ctrl = new AbortController();
    set((s) => ({ ai: { ...s.ai, turns: retry ? [...s.ai.turns.slice(0, -1), turn] : [...s.ai.turns.slice(-11), turn], ctrl } }));
    const updateTurn = (patch, finished = false) => set((s) => {
      if (s.ai.ctrl !== ctrl) return s;
      const last = s.ai.turns.at(-1);
      return { ai: { ...s.ai, turns: [...s.ai.turns.slice(0, -1), { ...last, ...patch(last) }], ctrl: finished ? null : ctrl } };
    });
    let pending = '';
    let timer;
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      const delta = pending;
      pending = '';
      if (delta) updateTurn(last => ({ text: last.text + delta }));
    };
    try {
      const text = await streamAI(body, {
        signal: ctrl.signal,
        onDelta: (delta) => {
          pending += delta;
          timer ??= setTimeout(flush, 40);
        },
      });
      const fix = ['explain-error', 'explain-lint'].includes(task.mode) && task.target?.path ? parseFix(text) : null;
      updateTurn(last => ctrl.signal.aborted ? { status: 'stopped', text: last.text + pending } : { status: 'done', text, fix }, true);
    } catch (e) {
      updateTurn(last => ctrl.signal.aborted
        ? { status: 'stopped', text: last.text + pending }
        : { status: 'error', text: last.text + pending, error: e.message, errorCode: e.code, errorStatus: e.status }, true);
    } finally {
      clearTimeout(timer);
    }
  },
  aiStop: () => { get().ai.ctrl?.abort(); },
  aiRetry: () => {
    const turn = get().ai.turns.at(-1);
    if (turn && ['error', 'stopped'].includes(turn.status)) return get().aiStart(turn, true);
  },
  closeAi: () => {
    get().ai.ctrl?.abort();
    set((s) => ({ ai: { ...s.ai, turns: [], ctrl: null, question: '', attachment: null, includeHistory: true } }));
  },
  /** Explain a compile error or rule finding in the AI panel. */
  aiExplain: ({ mode = 'explain-error', path, line, message, hint }) => {
    const { lang, tabs } = get();
    const tab = tabs.find(t => t.path === path && !t.binary);
    const context = tab && aiSourceExcerpt(tab.content, line || 1, 14).context;
    return get().aiStart({
      mode, title: message || get().tr('问题解读', 'Explain'),
      target: { path, line },
      body: { mode, path, line, message, hint, lang, context },
    });
  },
  aiOnSelection: (mode, path, selection, text, title) => {
    if (!path || !selection || !text?.trim()) return;
    if (text.length > AI_SOURCE_LIMIT) {
      get().toast(get().tr('选区超过 12000 字符，请缩小后重试', 'Select fewer than 12,000 characters and try again'), 'warn');
      return;
    }
    const { lang } = get();
    const line = selection.startLineNumber;
    return get().aiStart({
      mode, title,
      target: { path, line, endLine: selection.endLineNumber, range: selection, selection: text },
      body: { mode, selection: text, path, line, lang },
    });
  },
  /** Recheck the source at confirmation time and keep the edit in Monaco's undo history. */
  aiApplyEdit: async (id, allowStructureChange = false) => {
    const task = get().ai.turns.find(turn => turn.id === id);
    const edit = aiSuggestion(task);
    if (!edit || get().isGuest) return false;
    if (edit.requiresConfirmation && !allowStructureChange) return false;
    const { project } = get();
    const { getModel, pathOfEditor } = await loadMarkers();
    if (get().project?.id !== project?.id || !get().ai.turns.includes(task)) return false;
    const { path, range, line } = task.target;
    const model = getModel(path);
    const editor = window.__csleaf_editor;
    const inEditor = pathOfEditor(editor) === path && get().activePath === path;
    const tab = get().tabs.find(t => t.path === path);
    const { tr } = get();
    if (!model || !tab || tab.binary || (get().collab.active && (!inEditor || editor.getRawOptions().readOnly))) {
      throw new Error(tr('请先打开目标文件的源码，再确认应用。', 'Open the target file in the source editor, then apply the change.'));
    }
    const normalize = (text) => text.replace(/\r?\n/g, model.getEOL());
    const original = normalize(edit.original);
    let editRange;
    if (range) {
      const valid = model.validateRange(range);
      if (valid.equalsRange(range) && model.getValueInRange(valid) === original) editRange = valid;
    } else {
      const source = model.getValue();
      const at = source.indexOf(original);
      if (at !== -1 && source.indexOf(original, at + 1) === -1) {
        const start = model.getPositionAt(at);
        const end = model.getPositionAt(at + original.length);
        editRange = { startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column };
      }
    }
    if (!editRange) {
      throw Object.assign(new Error(tr('原文已更改或匹配到多处。请复制建议并手动修改。', 'The original text changed or matches more than once. Copy the change to edit manually.')), { code: 'ai-source-changed' });
    }
    model.pushStackElement();
    model.pushEditOperations([], [{ range: editRange, text: normalize(edit.replacement), forceMoveMarkers: true }], () => null);
    model.pushStackElement();
    if (!inEditor) get().updateContent(path, model.getValue());
    if (inEditor) editor.revealLineInCenter(editRange.startLineNumber || line);
    set((s) => ({ ai: { ...s.ai, turns: s.ai.turns.map(turn => turn.id === id ? { ...turn, applied: true } : turn) } }));
    return true;
  },
}));


// ---------- helpers ----------
export function aiSuggestion(task) {
  if (task?.status !== 'done' || task.applied) return null;
  let original;
  let replacement;
  if (task.fix) {
    ({ search: original, replace: replacement } = task.fix);
  } else {
    if (!['polish', 'translate'].includes(task.mode) || !task.target?.selection || !task.text.trim()) return null;
    original = task.target.selection;
    const fenced = task.text.trim().match(/^```[\w-]*\r?\n([\s\S]*?)\r?\n```$/);
    replacement = fenced ? fenced[1] : task.text;
  }
  if (original.replace(/\r\n/g, '\n') === replacement.replace(/\r\n/g, '\n')) return null;
  const changes = /\.(?:tex|ltx|sty|cls|dtx)$/i.test(task.target.path) ? latexChanges(original, replacement) : [];
  return { original, replacement, changes, requiresConfirmation: !task.fix && changes.length > 0 };
}

function aiSourceExcerpt(source, line, radius) {
  const lines = String(source ?? '').split(/\r?\n/);
  const at = Math.min(Math.max(line, 1), lines.length);
  const from = Math.max(1, at - radius);
  const to = Math.min(lines.length, at + radius);
  return { from, to, context: lines.slice(from - 1, to).join('\n').slice(0, AI_SOURCE_LIMIT) };
}

function aiHistory(turns) {
  return turns.filter(turn => turn.status === 'done').slice(-3).flatMap(({ body, title, text }) => {
    const where = body.path ? `${body.path}${body.line ? `:${body.line}` : ''}` : '';
    return [
      { role: 'user', content: [body.instruction || title, where, body.hint, body.selection || body.context].filter(Boolean).join('\n\n').slice(0, 4000) },
      { role: 'assistant', content: text.slice(0, 4000) },
    ];
  });
}

//排版类提示只进问题面板，不在编辑器里画波浪线
const PREVIEW_EXT = /\.(md|markdown|docx|doc|pptx?|xlsx?|odt|ods|odp|rtf|epub|png|jpe?g|gif|webp|svg|bmp|avif|pdf|html?|csv|tsv)$/i;
export const isPreviewable = (path) => PREVIEW_EXT.test(path);
function defaultView(path, binary) {
  if (binary) return 'preview';
  return /\.(md|markdown|html?|csv|tsv)$/i.test(path) ? 'preview' : 'source';
}

function compiledPdf(meta) {
  if (Object.hasOwn(meta, 'pdf')) return meta.pdf;
  const { mainFile, tree } = meta;
  if (!mainFile) return null;
  const filename = mainFile.split('/').pop().replace(/\.[^.]+$/, '') + '.pdf';
  return tree?.children?.some(file => file.type === 'file' && file.path === filename) ? filename : null;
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
