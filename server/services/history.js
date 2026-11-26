'use strict';
/**
 * Local version history: lightweight snapshots of a project's text files,
 * taken automatically before every compile when something changed, plus
 * manual snapshots. Stored inside the project (<project>/.history/<ts>/).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = '.history';
const MAX_SNAPSHOTS = 60;
const MAX_FILE = 2 * 1024 * 1024;
const EXTS = new Set([
  '.tex', '.bib', '.sty', '.cls', '.cfg', '.def', '.clo', '.fd', '.ltx', '.dtx', '.tikz', '.md', '.txt',
  '.bbl', '.csv', '.dat', '.bst', '.bbx', '.cbx', '.yaml', '.yml', '.json',
]);

const histDir = (project) => path.join(project.dir, DIR);

function collect(project) {
  const out = [];
  const walk = (abs, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const a = path.join(abs, e.name);
      if (e.isDirectory()) { walk(a, r); continue; }
      if (!EXTS.has(path.extname(e.name).toLowerCase())) continue;
      try {
        if (fs.statSync(a).size > MAX_FILE) continue;
        out.push({ path: r, content: fs.readFileSync(a, 'utf8') });
      } catch { /* unreadable */ }
    }
  };
  walk(project.dir, '');
  out.sort((a, b) => (a.path < b.path ? -1 : 1));
  return out;
}

function countWords(text) {
  let s = text.replace(/(?<!\\)%.*$/gm, ' ');
  s = s.replace(/\\begin\{(equation|align|gather|equation\*|align\*|gather\*|displaymath|math)\}[\s\S]*?\\end\{\1\}/g, ' ');
  s = s.replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$[^$\n]*\$/g, ' ');
  s = s.replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?(\{[^{}]*\})?/g, ' ').replace(/[{}$&~^\\]/g, ' ');
  return {
    cjk: (s.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length,
    words: (s.match(/[A-Za-z0-9][A-Za-z0-9''-]*/g) || []).length,
  };
}

/** Take a snapshot if the text content changed since the previous one. */
function snapshot(project, reason, extra = {}) {
  const files = collect(project);
  const h = crypto.createHash('md5');
  for (const f of files) { h.update(f.path); h.update('\0'); h.update(f.content); h.update('\0\0'); }
  const hash = h.digest('hex');

  const dir = histDir(project);
  const lastFile = path.join(dir, '.last-hash');
  let last = '';
  try { last = fs.readFileSync(lastFile, 'utf8').trim(); } catch { /* first snapshot */ }
  if (last === hash) return null;

  let ts = Date.now();
  let snapDir = path.join(dir, String(ts));
  while (fs.existsSync(snapDir)) { ts += 1; snapDir = path.join(dir, String(ts)); }
  for (const f of files) {
    const dest = path.join(snapDir, f.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.content);
  }
  const wc = countWords(files.filter((f) => /\.tex$/i.test(f.path)).map((f) => f.content).join('\n'));
  const meta = { ts, reason, hash, files: files.length, words: wc.words + wc.cjk, ...extra };
  fs.writeFileSync(path.join(snapDir, '.meta.json'), JSON.stringify(meta));
  fs.writeFileSync(lastFile, hash);
  prune(project);
  return meta;
}

function list(project) {
  const dir = histDir(project);
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try { out.push(JSON.parse(fs.readFileSync(path.join(dir, e.name, '.meta.json'), 'utf8'))); } catch { /* skip broken */ }
  }
  out.sort((a, b) => b.ts - a.ts);
  return out;
}

function snapPath(project, ts) {
  if (!/^\d{13,}$/.test(String(ts))) return null;
  const p = path.join(histDir(project), String(ts));
  return fs.existsSync(p) ? p : null;
}

/** Files stored in a snapshot. */
function listFiles(project, ts) {
  const root = snapPath(project, ts);
  if (!root) return null;
  const out = [];
  const walk = (abs, rel) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(abs, e.name), r); else out.push(r);
    }
  };
  walk(root, '');
  return out.sort();
}

function readFile(project, ts, rel) {
  const root = snapPath(project, ts);
  if (!root) return undefined;
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.split('/').some((p) => p === '..' || p.startsWith('.'))) return undefined;
  const abs = path.join(root, clean);
  if (!abs.startsWith(root)) return undefined;
  try { return fs.statSync(abs).isFile() ? fs.readFileSync(abs, 'utf8') : undefined; } catch { return undefined; }
}

/** Restore files from a snapshot. The current state is snapshotted first. */
function restore(project, ts, paths) {
  const root = snapPath(project, ts);
  if (!root) throw new Error('Snapshot not found');
  snapshot(project, 'before-restore');
  const wanted = Array.isArray(paths) && paths.length ? paths : listFiles(project, ts);
  let n = 0;
  for (const rel of wanted) {
    const src = path.join(root, rel);
    if (!src.startsWith(root) || rel.split('/').some((p) => p === '..')) continue;
    try {
      const dest = path.join(project.dir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      n++;
    } catch { /* skip */ }
  }
  snapshot(project, 'restore');
  return n;
}

function prune(project) {
  const all = list(project);
  for (const m of all.slice(MAX_SNAPSHOTS)) {
    try { fs.rmSync(path.join(histDir(project), String(m.ts)), { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function clear(project) {
  try { fs.rmSync(histDir(project), { recursive: true, force: true }); } catch { /* ignore */ }
}

module.exports = { DIR, snapshot, list, listFiles, readFile, restore, clear };
