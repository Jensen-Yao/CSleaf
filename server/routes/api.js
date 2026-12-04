'use strict';
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getSettings, saveSettings, publicSettings } = require('../config');
const tex = require('../services/tex');
const projects = require('../services/projects');
const files = require('../services/files');
const templatesSvc = require('../services/templates');
const diagnostics = require('../services/diagnostics');
const history = require('../services/history');
const ai = require('../services/ai');
const collab = require('../services/collab');
const convert = require('../services/convert');
const bibfetch = require('../services/bibfetch');
const { inferEngine } = require('../utils/engine');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
const router = express.Router();
const VERSION = require('../../package.json').version;

// =====================================================================
// Access control
//   loopback (the machine CSleaf runs on)  → owner, full access
//   LAN + valid share token                → that one project only
// =====================================================================
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

router.use((req, res, next) => {
  req.isOwner = LOOPBACK.has(req.socket.remoteAddress || '');

  // DNS-rebinding hardening: only IP literals / localhost may address this server
  const host = String(req.headers.host || '').split(':')[0].replace(/^\[|\]$/g, '').toLowerCase();
  if (host !== 'localhost' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && ! /^[0-9a-f:]+$/.test(host)) {
    return res.status(403).json({ error: 'bad-host', code: 'bad-host' });
  }
  // cross-site writes (CSRF from any web page the user visits) are refused
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) {
      return res.status(403).json({ error: 'cross-origin request blocked', code: 'cross-origin' });
    }
  }
  if (!req.isOwner) {
    const token = req.headers['x-csleaf-token'] || req.query.token;
    const share = token ? collab.resolveToken(String(token)) : null;
    if (!share && !/^\/share\/[^/]+$/.test(req.path)) {
      return res.status(403).json({ error: 'forbidden', code: 'no-access' });
    }
    req.share = share;
  }
  next();
});

const ownerOnly = (req, res, next) => (req.isOwner ? next() : res.status(403).json({ error: 'owner-only', code: 'owner-only' }));
const canWrite = (req) => req.isOwner || (req.share && req.share.mode !== 'view');
function writeAllowed(req, res, next) { return canWrite(req) ? next() : res.status(403).json({ error: 'read-only', code: 'read-only' }); }
/** Resolve :id and make sure the caller may see that project. */
function loadProject(req, res, next) {
  const p = projects.getProject(req.params.id);
  if (!p) return res.status(404).json({ error: 'Project not found', code: 'not-found' });
  if (!req.isOwner && (!req.share || req.share.projectId !== p.id)) return res.status(403).json({ error: 'forbidden', code: 'no-access' });
  req.project = p;
  next();
}
const proj = [loadProject];
const projWrite = [loadProject, writeAllowed];

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// websocket broadcast (wired by index.js)
function broadcastProject(projectId, msg) { collab.broadcastProject(projectId, msg); }

// =====================================================================
// compile orchestration (shared by the HTTP route and collaborative edits)
// =====================================================================
const autoTimers = new Map();
const pendingAutoCompiles = new Set();
const AUTO_SNAPSHOT_MS = 10 * 60 * 1000;

function shareUrls(req, token) {
  const port = req.socket.localPort || getSettings().port || 4513;
  const lan = collab.lanAddresses().map((a) => ({
    name: a.name, address: a.address, virtual: a.virtual, url: `http://${a.address}:${port}/#/s/${token}`,
  }));
  return { local: `http://127.0.0.1:${port}/#/s/${token}`, lan };
}

async function runCompile(project, { originId = null, auto = false, force = false } = {}) {
  if (tex.isCompiling(project.id)) return null;
  const rootFile = (project.mainFile || 'main.tex').replace(/\\/g, '/');
  broadcastProject(project.id, { type: 'compile', event: 'start', projectId: project.id, rootFile, originId, auto });
  try {
    collab.flushProject(project.id);
    const result = await tex.compileProject(
      project,
      { rootFile, compiler: project.compiler || 'latexmk', force },
      // pass/tool/reason ride along so each client can word the progress in its own language
      (phase, message, data) => broadcastProject(project.id, { type: 'compile', event: 'phase', projectId: project.id, rootFile, phase, message, originId, ...(data || {}) }),
    );
    // Snapshotting reads and hashes every text file of the project. Do it after the
    // response is on its way, never for a skipped compile (nothing changed), and never
    // twice for the same content (snapshot() itself compares the hash).
    if (!result.skipped) {
      projects.touchProject(project);
      if (getSettings().history) {
        const last = history.list(project)[0];
        // automatic compiles are rate-limited so an afternoon of typing doesn't fill the history
        if (!auto || !last || Date.now() - last.ts > AUTO_SNAPSHOT_MS) {
          setImmediate(() => { try { history.snapshot(project, auto ? 'auto' : 'manual', { ok: result.ok, engine: result.engine }); } catch { /* history is best-effort */ } });
        }
      }
    }
    broadcastProject(project.id, { type: 'compile', event: 'done', projectId: project.id, rootFile, originId, auto, result });
    return result;
  } catch (e) {
    broadcastProject(project.id, { type: 'compile', event: 'error', projectId: project.id, rootFile, originId, message: e.message });
    throw e;
  } finally {
    if (pendingAutoCompiles.delete(project.id)) scheduleAutoCompile(project.id);
  }
}

function scheduleAutoCompile(projectId) {
  if (!getSettings().autoCompile || !collab.audience(projectId)) return;
  clearTimeout(autoTimers.get(projectId));
  autoTimers.set(projectId, setTimeout(() => {
    autoTimers.delete(projectId);
    if (tex.isCompiling(projectId)) { pendingAutoCompiles.add(projectId); return; }
    const p = projects.getProject(projectId);
    if (p) runCompile(p, { auto: true }).catch(() => {});
  }, 1500));
}

/** Called by the collab hub whenever a co-edited file has been written to disk. */
function onCollabFlush(room) {
  const project = projects.getProject(room.projectId);
  if (project) projects.touchProject(project);
  broadcastProject(room.projectId, { type: 'saved', projectId: room.projectId, path: room.path });
  scheduleAutoCompile(room.projectId);
}

function notifyTree(projectId) { broadcastProject(projectId, { type: 'tree', projectId }); }

let shareListener = null;
const shareChanged = (projectId) => { if (shareListener) shareListener(projectId); };

// =====================================================================
// system / settings / AI
// =====================================================================
router.get('/system/tex', ownerOnly, (req, res) => { res.json(tex.detectTeX(req.query.force === '1')); });

router.get('/system/info', ownerOnly, (req, res) => {
  res.json({
    version: VERSION, node: process.version, platform: process.platform,
    history: !!getSettings().history, convert: convert.available(), sharing: collab.hasActiveShares(),
    addresses: collab.lanAddresses(), collab: collab.stats(),
  });
});

router.get('/settings', ownerOnly, (req, res) => res.json(publicSettings()));
router.put('/settings', ownerOnly, (req, res) => {
  const allowed = ['texPath', 'compiler', 'timeoutMs', 'autoCompile', 'autoOpenBrowser', 'history'];
  const patch = {};
  for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
  // the UI sends milliseconds; keep it inside 10 s – 10 min whatever arrives
  if (patch.timeoutMs !== undefined) patch.timeoutMs = Math.min(Math.max(Number(patch.timeoutMs) || 120000, 10000), 600000);
  saveSettings(patch);
  res.json(publicSettings());
});

router.get('/ai/config', ownerOnly, (req, res) => res.json(ai.publicConfig()));
router.put('/ai/config', ownerOnly, (req, res) => res.json(ai.updateConfig(req.body || {})));
router.post('/ai/test', ownerOnly, wrap(async (req, res) => {
  const ac = new AbortController();
  res.once('close', () => ac.abort());
  if (res.destroyed) return;
  try {
    const result = await ai.test({ signal: ac.signal });
    if (!res.destroyed && !res.writableEnded) res.json(result);
  } catch (error) {
    if (!ac.signal.aborted) throw error;
  }
}));

/** Stream an AI answer to the browser as server-sent events. Pre-flight problems are plain JSON. */
router.post('/ai/complete', ownerOnly, wrap(async (req, res) => {
  const body = req.body || {};
  ai.ensureConfigured();
  const project = body.projectId ? projects.getProject(body.projectId) : null;
  if (body.projectId && !project) return res.status(404).json({ error: 'Project not found' });
  const built = ai.buildMessages(body, project);

  const ac = new AbortController();
  res.once('close', () => ac.abort());
  if (res.destroyed) return;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const write = (obj) => {
    if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };
  try {
    const full = await ai.chat({ messages: built.messages, signal: ac.signal, onDelta: (d) => write({ t: 'd', v: d }) });
    write({ t: 'end', text: full });
  } catch (e) {
    write({ t: 'err', v: e.message, status: e.status || 500, code: e.code });
  } finally {
    if (!res.destroyed && !res.writableEnded) res.end();
  }
}));

// =====================================================================
// sharing
// =====================================================================
router.get('/share/:token', (req, res) => {
  const share = collab.resolveToken(req.params.token);
  if (!share) return res.status(404).json({ error: '链接无效或协作已结束', code: 'invalid' });
  const p = projects.getProject(share.projectId);
  if (!p) return res.status(404).json({ error: '链接无效或协作已结束', code: 'invalid' });
  res.json({ projectId: p.id, name: p.name, mode: share.mode, mainFile: p.mainFile, compiler: p.compiler, version: VERSION, convert: convert.available() });
});

router.get('/projects/:id/share', ...proj, ownerOnly, (req, res) => {
  const s = req.project.share;
  res.json({
    active: !!(s && s.token), mode: s ? s.mode : null, token: s ? s.token : null,
    urls: s && s.token ? shareUrls(req, s.token) : null,
  });
});

router.post('/projects/:id/share', ...proj, ownerOnly, wrap(async (req, res) => {
  const mode = req.body?.mode;
  const reset = !!req.body?.reset;
  if (mode !== null && mode !== 'edit' && mode !== 'view') return res.status(400).json({ error: 'mode must be "edit", "view" or null' });
  if (reset && mode) projects.setShare({ ...req.project, dir: req.project.dir, id: req.project.id, share: null }, null);
  const s = projects.setShare(req.project, mode);
  if (!s) collab.closeProjectRooms(req.project.id, 'share-ended');
  else broadcastProject(req.project.id, { type: 'share-mode', projectId: req.project.id, mode: s.mode });
  shareChanged(req.project.id);
  res.json({ active: !!s, mode: s ? s.mode : null, token: s ? s.token : null, urls: s ? shareUrls(req, s.token) : null });
}));

// =====================================================================
// templates
// =====================================================================
router.get('/templates', (req, res) => res.json(templatesSvc.listTemplates()));

router.get('/templates/:id/detail', (req, res) => {
  const t = templatesSvc.findTemplate(req.params.id);
  if (!t || !t.available) return res.status(404).json({ error: 'Template not found' });
  res.json({ ...t, files: templatesSvc.listFiles(req.params.id) });
});

router.get('/templates/:id/file', (req, res) => {
  try {
    const content = templatesSvc.readFile(req.params.id, req.query.path);
    if (content == null) return res.status(404).json({ error: 'File not found' });
    res.json({ content });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.get('/templates/:id/preview.pdf', wrap(async (req, res) => {
  const pdfPath = await templatesSvc.previewPdf(req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(fs.readFileSync(pdfPath));
}));

router.post('/templates/custom', ownerOnly, (req, res) => {
  const p = projects.getProject(req.body?.projectId);
  if (!p) return res.status(404).json({ error: 'Project not found' });
  try {
    res.json(templatesSvc.saveCustomTemplate(p, { name: req.body.name, desc: req.body.desc }));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete('/templates/custom/:id', ownerOnly, (req, res) => {
  try {
    templatesSvc.deleteCustomTemplate(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post('/templates/import', ownerOnly, upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    res.json(templatesSvc.importTemplateFromZip(req.file.buffer, req.body?.name));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// =====================================================================
// projects
// =====================================================================
router.get('/projects', ownerOnly, (req, res) => res.json(projects.listProjects()));

router.post('/projects', ownerOnly, (req, res) => {
  try {
    const { name, template, compiler } = req.body || {};
    res.json(projects.createProject({ name, template, compiler }));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post('/projects/import', ownerOnly, upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    res.json(projects.importProjectFromZip(req.file.buffer, req.body?.name));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.patch('/projects/:id', ...proj, ownerOnly, (req, res) => {
  try {
    const p = req.project;
    const cfg = {};
    if (req.body?.mainFile !== undefined) {
      const mainFile = req.body.mainFile;
      const candidate = typeof mainFile === 'string' && /\.(?:tex|ltx)$/i.test(mainFile) && files.safePath(p, mainFile);
      if (!candidate || !fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) {
        return res.status(400).json({ error: 'Select an existing TeX file as the main document' });
      }
      cfg.mainFile = files.relPath(p, candidate);
    }
    if (req.body?.compiler !== undefined) cfg.compiler = req.body.compiler;
    if (req.body?.options !== undefined) cfg.options = req.body.options;
    if (req.body?.name) projects.renameProject(p, req.body.name);
    if (cfg.mainFile !== undefined || cfg.compiler !== undefined || cfg.options) projects.updateProjectConfig(p, cfg);
    const m = projects.getProject(p.id);
    notifyTree(p.id);
    res.json({ id: m.id, name: m.name, mainFile: m.mainFile, compiler: m.compiler, options: m.options || {}, pdf: tex.previewName(m) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post('/projects/:id/duplicate', ...proj, ownerOnly, (req, res) => { res.json(projects.duplicateProject(req.project)); });

router.delete('/projects/:id', ...proj, ownerOnly, async (req, res) => {
  const p = req.project;
  try {
    tex.cancelCompile(p.id);
    // wait for the in-flight compile to fully exit (releases file handles on Windows)
    for (let i = 0; i < 20 && tex.isCompiling(p.id); i++) await new Promise((r) => setTimeout(r, 150));
    projects.deleteProject(p);
    shareChanged(p.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// =====================================================================
// files
// =====================================================================
router.get('/projects/:id/tree', ...proj, (req, res) => {
  const p = req.project;
  res.json({
    id: p.id, name: p.name, mainFile: p.mainFile, compiler: p.compiler, options: p.options || {}, pdf: tex.previewName(p),
    shared: !!(p.share && p.share.token), shareMode: p.share && p.share.token ? p.share.mode : null,
    tree: files.buildTree(p),
  });
});

router.get('/projects/:id/file', ...proj, (req, res) => {
  try {
    const f = files.readFile(req.project, req.query.path);
    if (!f) return res.status(404).json({ error: 'File not found' });
    res.json(f);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.put('/projects/:id/file', ...projWrite, (req, res) => {
  try {
    collab.flushProject(req.project.id);
    files.writeFile(req.project, req.body.path, req.body.content);
    projects.touchProject(req.project);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post('/projects/:id/file', ...projWrite, (req, res) => {
  try {
    files.createEntry(req.project, req.body.path, req.body.type || 'file');
    projects.touchProject(req.project);
    notifyTree(req.project.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.patch('/projects/:id/file', ...projWrite, (req, res) => {
  try {
    const p = req.project;
    const from = String(req.body.path || '').replace(/\\/g, '/');
    const parent = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
    const to = parent + req.body.newName;
    collab.flushProject(p.id);
    collab.closePath(p.id, from, 'file-renamed');
    files.renameEntry(p, from, req.body.newName);
    if (p.mainFile === from || p.mainFile?.startsWith(from + '/')) {
      const renamedMain = to + p.mainFile.slice(from.length);
      const mainFile = /\.(?:tex|ltx)$/i.test(renamedMain) ? renamedMain : (projects.findMainTex(p.dir) || 'main.tex');
      projects.updateProjectConfig(p, { mainFile });
    } else projects.touchProject(p);
    broadcastProject(p.id, { type: 'file-renamed', projectId: p.id, from, to });
    notifyTree(p.id);
    res.json({ ok: true, path: to });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete('/projects/:id/file', ...projWrite, (req, res) => {
  try {
    const p = req.project;
    const rel = String(req.query.path || '').replace(/\\/g, '/');
    collab.closePath(p.id, rel, 'file-removed');
    files.deleteEntry(p, rel);
    if (p.mainFile === rel || p.mainFile?.startsWith(rel + '/')) {
      projects.updateProjectConfig(p, { mainFile: projects.findMainTex(p.dir) || 'main.tex' });
    } else projects.touchProject(p);
    notifyTree(p.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post('/projects/:id/upload', ...projWrite, upload.array('files', 20), (req, res) => {
  try {
    const saved = (req.files || []).map((f) => files.saveUploaded(req.project, req.body.targetDir, f));
    projects.touchProject(req.project);
    notifyTree(req.project.id);
    res.json({ ok: true, saved });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.get('/projects/:id/export', ...proj, (req, res) => {
  collab.flushProject(req.project.id);
  const buf = files.exportZip(req.project);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(req.project.name)}.zip"`);
  res.send(buf);
});

router.post('/projects/:id/clean', ...projWrite, (req, res) => {
  if (tex.isCompiling(req.project.id)) return res.status(409).json({ error: 'Wait for the compile to finish before cleaning' });
  res.json({ ok: true, removed: files.cleanArtifacts(req.project) });
});

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon', pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8', json: 'application/json; charset=utf-8', html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
};

/** Raw file bytes (images, standalone PDFs, media) for the preview pane. */
router.get('/projects/:id/raw', ...proj, (req, res) => {
  const abs = files.safePath(req.project, req.query.path);
  if (!abs) return res.status(404).end();
  let st; try { st = fs.statSync(abs); } catch { return res.status(404).end(); }
  if (!st.isFile()) return res.status(404).end();
  const ext = path.extname(abs).slice(1).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  // project files can contain scripts: never let them run in CSleaf's origin
  if (ext === 'html' || ext === 'htm' || ext === 'svg') {
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  }
  fs.createReadStream(abs).pipe(res);
});

/** Office / OpenDocument → PDF through the local LibreOffice. */
router.get('/projects/:id/convert', ...proj, wrap(async (req, res) => {
  try {
    const out = await convert.convertToPdf(req.project, req.query.path);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(out.file).pipe(res);
  } catch (e) {
    if (e.code === 'no-soffice') return res.status(415).json({ error: 'no-soffice', code: 'no-soffice' });
    if (e.code === 'unsupported') return res.status(415).json({ error: 'unsupported', code: 'unsupported' });
    throw e;
  }
}));

// =====================================================================
// bibliography
// =====================================================================
router.get('/projects/:id/bib', ...proj, (req, res) => {
  const abs = files.safePath(req.project, req.query.path);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'bib file not found' });
  res.json({ entries: files.parseBibFile(fs.readFileSync(abs, 'utf8')) });
});

/** DOI / arXiv → BibTeX, appended to a .bib file. */
router.post('/projects/:id/bib/fetch', ...projWrite, wrap(async (req, res) => {
  const { input } = req.body || {};
  const { bib, source } = await bibfetch.fetchBibtex(input);
  const key = bibfetch.keyOf(bib);
  if (!key) throw Object.assign(new Error('获取到的 BibTeX 格式异常'), { status: 502 });
  // choose or create the target .bib file
  let target = String(req.body.target || '').replace(/\\/g, '/');
  if (!target) {
    const tree = files.buildTree(req.project);
    const found = [];
    (function walk(n) { for (const c of n.children || []) { if (c.type === 'file' && /\.bib$/i.test(c.name)) found.push(c.path); else if (c.type === 'folder') walk(c); } })(tree);
    target = found[0] || 'references.bib';
  }
  if (!/\.bib$/i.test(target) || target.includes('..')) return res.status(400).json({ error: 'Invalid .bib path' });
  const abs = files.safePath(req.project, target);
  let existing = '';
  try { existing = fs.readFileSync(abs, 'utf8'); } catch { /* new file */ }
  const already = new RegExp(`@\\w+\\s*[{(]\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*,`, 'i').test(existing);
  if (!already) {
    collab.appendToFile(req.project, target, `${existing.trimEnd() ? '\n\n' : ''}${bib.trim()}\n`);
    projects.touchProject(req.project);
    notifyTree(req.project.id);
  }
  res.json({ bib, key, source, target, duplicate: already });
}));

// =====================================================================
// diagnostics: rule checker + search
// =====================================================================
const diagCache = new Map(); // projectId → { newest, compiler, mainFile, lint }
router.get('/projects/:id/lint', ...proj, (req, res) => {
  const p = req.project;
  const analysis = diagnostics.analyzeProject(p, { compiler: p.compiler, mainFile: p.mainFile });
  const cached = diagCache.get(p.id);
  if (cached && cached.newest === analysis.newest && cached.compiler === p.compiler && cached.mainFile === p.mainFile) {
    return res.json(cached.payload);
  }
  const lint = diagnostics.lintProject(p, analysis);
  const payload = {
    files: lint,
    engine: analysis.engine,
    stats: { labels: analysis.labels.size, cites: analysis.bibKeys.size, packages: analysis.packages.size },
  };
  diagCache.set(p.id, { newest: analysis.newest, compiler: p.compiler, mainFile: p.mainFile, payload });
  res.json(payload);
});

router.get('/projects/:id/search', ...proj, (req, res) => {
  try {
    const results = diagnostics.searchProject(req.project, {
      q: String(req.query.q || ''), regex: req.query.regex === '1', caseSensitive: req.query.case === '1',
      wholeWord: req.query.word === '1', filePattern: req.query.files ? String(req.query.files) : null,
    });
    res.json({ results });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// =====================================================================
// compile
// =====================================================================
router.post('/projects/:id/compile', ...proj, wrap(async (req, res) => {
  const p = req.project;
  if (tex.isCompiling(p.id)) return res.status(409).json({ error: 'A compile is already running', compiling: true });
  res.json(await runCompile(p, { originId: req.body?.originId || null, auto: !!req.body?.auto, force: !!req.body?.force }));
}));

router.post('/projects/:id/compile/cancel', ...proj, (req, res) => { res.json({ ok: tex.cancelCompile(req.params.id) }); });
router.get('/projects/:id/compile/status', ...proj, (req, res) => { res.json({ compiling: tex.isCompiling(req.params.id) }); });

// =====================================================================
// synctex / pdf
// =====================================================================
router.post('/projects/:id/synctex/view', ...proj, (req, res) => { res.json(tex.synctexView(req.project, req.body.pdf, req.body.file, req.body.line, req.body.col)); });
router.post('/projects/:id/synctex/edit', ...proj, (req, res) => { res.json(tex.synctexEdit(req.project, req.body.pdf, req.body.page, req.body.x, req.body.y)); });

router.get('/projects/:id/pdf', ...proj, (req, res) => {
  const abs = tex.previewPath(req.project, req.query.file);
  if (!abs) return res.status(404).end();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.send(fs.readFileSync(abs));
});

/** Open the compiled PDF in the system viewer (host only). */
router.post('/projects/:id/open-pdf', ...proj, ownerOnly, (req, res) => {
  const abs = tex.previewPath(req.project, req.body?.file);
  if (!abs) return res.status(404).json({ error: 'PDF not found' });
  const { spawn } = require('child_process');
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', abs], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [abs], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [abs], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) { return res.status(500).json({ error: e.message }); }
  res.json({ ok: true });
});

// =====================================================================
// version history
// =====================================================================
router.get('/projects/:id/history', ...proj, (req, res) => { res.json(history.list(req.project)); });
router.get('/projects/:id/history/files', ...proj, (req, res) => {
  const list = history.listFiles(req.project, req.query.ts);
  if (!list) return res.status(404).json({ error: 'Snapshot not found' });
  res.json(list);
});
router.get('/projects/:id/history/file', ...proj, (req, res) => {
  const content = history.readFile(req.project, req.query.ts, req.query.path);
  if (content === undefined) return res.status(404).json({ error: 'Not found in snapshot' });
  res.json({ content });
});
router.post('/projects/:id/history/restore', ...proj, ownerOnly, (req, res) => {
  try {
    collab.flushProject(req.project.id);
    const n = history.restore(req.project, req.body?.ts, req.body?.paths);
    collab.closeProjectRooms(req.project.id, 'history-restored');
    notifyTree(req.project.id);
    res.json({ ok: true, restored: n });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
router.post('/projects/:id/snapshot', ...proj, ownerOnly, (req, res) => {
  const meta = history.snapshot(req.project, req.body?.reason || 'manual');
  res.json({ ok: true, snapshot: meta });
});
router.delete('/projects/:id/history', ...proj, ownerOnly, (req, res) => { history.clear(req.project); res.json({ ok: true }); });

// JSON errors for the whole API (must be registered after the routes)
router.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: '文件过大', code: 'too-large' });
  res.status(err.status || 500).json({ error: err.message || 'Server error', code: err.code || undefined });
});
// unknown API paths must not fall through to the SPA shell
router.use((req, res) => { res.status(404).json({ error: `Unknown API route: ${req.method} ${req.path}`, code: 'not-found' }); });

module.exports = { router, onCollabFlush, setShareListener: (fn) => { shareListener = fn; } };
