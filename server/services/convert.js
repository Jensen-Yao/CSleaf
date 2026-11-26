'use strict';
/**
 * Convert Office/OpenDocument files to PDF with a local LibreOffice so the
 * editor can preview .doc/.docx/.pptx/.xlsx … Results are cached by file
 * content (mtime + size).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { WORKSPACE_DIR } = require('../config');
const files = require('./files');

const FORMATS = new Set(['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'xlsm', 'pptm', 'odt', 'ods', 'odp', 'rtf', 'epub', 'wps', 'dot']);
const CACHE = path.join(WORKSPACE_DIR, '.convert-cache');
const PROFILE = path.join(WORKSPACE_DIR, '.lo-profile');
const IS_WIN = os.platform() === 'win32';
let sofficePath = null;
let searched = false;
let chain = Promise.resolve();

function exists(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function which(bin) {
  for (const d of (process.env.PATH || '').split(IS_WIN ? ';' : ':')) {
    if (!d) continue;
    const p = path.join(d.trim(), IS_WIN ? `${bin}.exe` : bin);
    if (exists(p)) return p;
  }
  return null;
}

/** Locate LibreOffice: env override → PATH → registry → common paths → drive scan. */
function findSoffice() {
  if (searched) return sofficePath;
  searched = true;
  const candidates = [];
  if (process.env.CSLEAF_SOFFICE) candidates.push(process.env.CSLEAF_SOFFICE);
  if (IS_WIN) {
    candidates.push(which('soffice.com'), which('soffice.exe'));
    try {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\LibreOffice\\UNO\\InstallPath'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
      const m = out.match(/REG_SZ\s+(.+)/);
      if (m) candidates.push(path.join(m[1].trim(), 'soffice.com'), path.join(m[1].trim(), 'soffice.exe'));
    } catch { /* not registered */ }
    candidates.push('C:\\Program Files\\LibreOffice\\program\\soffice.com', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com');
    for (let c = 67; c <= 90; c++) {
      const drive = `${String.fromCharCode(c)}:\\`;
      try { fs.accessSync(drive); } catch { continue; }
      candidates.push(`${drive}LibreOffice\\program\\soffice.com`);
    }
  } else if (os.platform() === 'darwin') {
    candidates.push(which('soffice'), '/Applications/LibreOffice.app/Contents/MacOS/soffice');
  } else {
    candidates.push(which('soffice'), which('libreoffice'), '/usr/lib/libreoffice/program/soffice', '/opt/libreoffice/program/soffice', '/snap/bin/libreoffice');
  }
  sofficePath = candidates.find((c) => c && exists(c)) || null;
  return sofficePath;
}

function available() { return !!findSoffice(); }

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (IS_WIN) { try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']); } catch { /* ignore */ } }
  else { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
}

/** Run one conversion at a time (LibreOffice dislikes concurrent profile use). */
function run(args, timeout) {
  const job = chain.then(() => new Promise((resolve, reject) => {
    const child = spawn(sofficePath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString(); });
    const timer = setTimeout(() => { killTree(child); reject(new Error('LibreOffice 转换超时')); }, timeout);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(); else reject(new Error(`LibreOffice 转换失败（退出码 ${code}）${err.slice(0, 200)}`)); });
  }));
  chain = job.catch(() => {});
  return job;
}

function pruneCache() {
  try {
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    for (const f of fs.readdirSync(CACHE)) {
      const p = path.join(CACHE, f);
      try { if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

async function convertToPdf(project, rel) {
  if (!findSoffice()) throw Object.assign(new Error('no-soffice'), { code: 'no-soffice' });
  const abs = files.safePath(project, rel);
  if (!abs || !exists(abs)) throw Object.assign(new Error('file not found'), { code: 'not-found' });
  const ext = path.extname(abs).slice(1).toLowerCase();
  if (!FORMATS.has(ext)) throw Object.assign(new Error(`unsupported: .${ext}`), { code: 'unsupported' });

  const st = fs.statSync(abs);
  const key = crypto.createHash('md5').update(`${project.id}|${rel}|${st.mtimeMs}|${st.size}`).digest('hex');
  const out = path.join(CACHE, `${key}.pdf`);
  if (exists(out)) return { file: out, cached: true };
  if (st.size > 80 * 1024 * 1024) throw Object.assign(new Error('文件过大，无法预览'), { code: 'too-large' });

  fs.mkdirSync(CACHE, { recursive: true });
  pruneCache();
  const work = fs.mkdtempSync(path.join(CACHE, 'work-'));
  const input = path.join(work, `in.${ext}`);
  fs.copyFileSync(abs, input);
  try {
    await run([
      `-env:UserInstallation=${pathToFileURL(PROFILE)}`,
      '--headless', '--norestore', '--nolockcheck', '--nodefault',
      '--convert-to', 'pdf', '--outdir', work, input,
    ], 150000);
    const produced = path.join(work, 'in.pdf');
    // the Windows launcher may return before the PDF is fully written
    for (let i = 0; i < 40 && !exists(produced); i++) await new Promise((r) => setTimeout(r, 250));
    if (!exists(produced)) throw new Error('LibreOffice 没有生成 PDF（文件可能已损坏或受密码保护）');
    fs.copyFileSync(produced, out);
    return { file: out, cached: false };
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* ignore */ }
  }
}

module.exports = { FORMATS, findSoffice, available, convertToPdf };
