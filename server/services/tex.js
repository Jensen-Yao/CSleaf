'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { getSettings, WORKSPACE_DIR } = require('../config');
const { parseLog, parseBlg } = require('../utils/logParser');
const { inferEngine } = require('../utils/engine');
const { safePath } = require('./files');
const { beginPreview, outputBase, validPdf } = require('./texPreview');
const O = require('./orchestrator');
const { inspectDocument, fingerprint, settle, exists, run, hashFile } = O;

const IS_WIN = os.platform() === 'win32';
const ENGINES = ['pdflatex', 'xelatex', 'lualatex', 'latexmk', 'bibtex', 'biber', 'makeindex', 'synctex'];

let detectionCache = null;
let detectedTexPath = '';

function existsWin(file) {
  try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; }
}

function which(bin) {
  const dirs = (process.env.PATH || '').split(IS_WIN ? ';' : ':');
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d.trim(), IS_WIN ? `${bin}.exe` : bin);
    if (existsWin(p)) return p;
  }
  return null;
}

/** Scan every fixed drive letter for TeX Live installs (e.g. E:\texlive\2026\bin\windows). */
function scanDrivesForTexLive() {
  if (!IS_WIN) return [];
  const dirs = [];
  const years = ['2026', '2025', '2024', '2023', '2022'];
  for (let c = 67; c <= 90; c++) { // 'B'..'Z'
    const drive = `${String.fromCharCode(c)}:`;
    try { fs.accessSync(`${drive}\\`); } catch { continue; }
    for (const year of years) {
      for (const arch of ['windows', 'win32']) {
        const p = `${drive}\\texlive\\${year}\\bin\\${arch}`;
        if (fs.existsSync(path.join(p, IS_WIN ? 'pdflatex.exe' : 'pdflatex'))) dirs.push(p);
      }
    }
  }
  return dirs;
}

function candidateDirs(custom) {
  const home = os.homedir();
  const dirs = [];
  if (custom) dirs.push(custom);
  if (IS_WIN) {
    dirs.push(
      ...scanDrivesForTexLive(),
      path.join(home, 'AppData', 'Roaming', 'TinyTeX', 'bin', 'windows'),
      path.join(home, 'AppData', 'Roaming', 'TinyTeX', 'bin'),
      path.join(home, 'AppData', 'Local', 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'),
      'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
      'C:\\Program Files\\MiKTeX 2.9\\miktex\\bin\\x64',
    );
  } else if (os.platform() === 'darwin') {
    dirs.push(
      path.join(home, 'Library', 'TinyTeX', 'bin', 'universal-darwin'),
      '/usr/local/bin', '/Library/TeX/texbin',
    );
  } else {
    dirs.push(
      path.join(home, '.TinyTeX', 'bin', 'x86_64-linux'),
      path.join(home, 'bin', 'tinytex', 'bin'),
      '/usr/local/bin', '/usr/bin',
    );
  }
  return dirs;
}

/** Locate the TeX distribution. Result is cached until re-detected. */
function detectTeX(force = false) {
  const custom = String(getSettings().texPath || '').trim();
  if (detectionCache && !force && custom === detectedTexPath) return detectionCache;

  const found = {};
  const searchDirs = candidateDirs(custom);
  for (const engine of ENGINES) {
    const preferred = custom && path.join(custom, IS_WIN ? `${engine}.exe` : engine);
    let bin = preferred && existsWin(preferred) ? preferred : which(engine);
    if (!bin) {
      for (const d of searchDirs) {
        const p = path.join(d, IS_WIN ? `${engine}.exe` : engine);
        if (fs.existsSync(p)) { bin = p; break; }
      }
    }
    found[engine] = bin;
  }

  const any = found.pdflatex || found.xelatex || found.lualatex;
  let distro = null;
  let version = null;
  if (any) {
    const binDir = path.dirname(any);
    const norm = binDir.toLowerCase();
    if (norm.includes('tinytex')) distro = 'TinyTeX';
    else if (norm.includes('miktex')) distro = 'MiKTeX';
    else if (norm.includes('texlive') || norm.includes('tex\\')) distro = 'TeX Live';
    else distro = 'TeX';
    try {
      version = require('child_process').execFileSync(any, ['--version'], { encoding: 'utf8', timeout: 8000 }).split('\n')[0];
    } catch { /* ignore */ }
  }

  detectionCache = {
    available: !!any,
    distro,
    version,
    engines: found,
    binDir: any ? path.dirname(any) : null,
    hasLatexmk: !!found.latexmk,
    hasSynctex: !!found.synctex,
    searched: searchDirs,
  };
  detectedTexPath = custom;
  return detectionCache;
}

/** Extend PATH for spawned compilers so bundled engines resolve each other. */
function spawnEnv() {
  const det = detectTeX();
  const env = { ...process.env };
  if (det.binDir) env.PATH = det.binDir + path.delimiter + (env.PATH || '');
  return env;
}

function killTree(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode) return;
  if (IS_WIN) {
    try { spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F']); } catch { try { proc.kill(); } catch {} }
  } else {
    try { proc.kill('SIGKILL'); } catch {}
  }
}

/** Concatenated preamble-relevant sources of a project (for engine inference). */
function mixEngine(inputPrint, engine) {
  return require('crypto').createHash('sha1').update(`${engine}\n${inputPrint}`).digest('hex');
}

/**
 * Run one TeX pass. Returns a promise with {code, stdout tail}.
 * onSpawn receives the child process so a cancel can kill the whole tree.
 */
function runPass(bin, args, cwd, timeoutMs, onSpawn) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd, env: spawnEnv(), windowsHide: true });
    if (onSpawn) onSpawn(child);
    let out = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.stdout.on('data', d => { out += d.toString(); if (out.length > 400000) out = out.slice(-200000); });
    child.stderr.on('data', d => { out += d.toString(); if (out.length > 400000) out = out.slice(-200000); });
    child.on('error', (err) => { clearTimeout(timer); if (onSpawn) onSpawn(null); resolve({ code: -1, out: String(err), timedOut: false }); });
    child.on('close', (code) => { clearTimeout(timer); if (onSpawn) onSpawn(null); resolve({ code: code ?? -1, out, timedOut }); });
  });
}

function readLogSafe(logFile) {
  try {
    const buf = fs.readFileSync(logFile);
    // TeX logs are ASCII-ish; latin1 never throws on binary junk
    let text = buf.toString('utf8');
    if (text.includes('\uFFFD')) text = buf.toString('latin1');
    return text;
  } catch { return ''; }
}

// ---- compile lock: one compile per project at a time ----
const runningJobs = new Map(); // projectId -> the running job

function isCompiling(projectId) { return runningJobs.has(projectId); }
function cancelCompile(projectId) {
  const job = runningJobs.get(projectId);
  if (job) { job.cancelled = true; O.killTree(job.proc, job.tree); return true; }
  return false;
}

function previewPath(project, file) {
  const root = project.mainFile || 'main.tex';
  const abs = safePath(project, file || `${outputBase(root)}.pdf`);
  if (!abs || !/\.pdf$/i.test(abs)) return null;
  const job = runningJobs.get(project.id);
  if (job?.preview) {
    const rel = path.relative(job.dir, abs);
    if (IS_WIN ? rel.toLowerCase() === job.pdfName.toLowerCase() : rel === job.pdfName) return job.preview.pdf;
  }
  return validPdf(abs) ? abs : null;
}

function previewName(project) {
  return previewPath(project) ? `${outputBase(project.mainFile || 'main.tex')}.pdf` : null;
}

async function compileProject(project, options, onPhase) {
  const rootFile = options.rootFile.replace(/\\/g, '/');
  const compiler = options.compiler || 'latexmk';
  const dir = project.dir;
  const baseName = outputBase(rootFile);
  const pdfName = `${baseName}.pdf`;
  const oldPdf = previewPath(project, pdfName) ? pdfName : null;
  const unavailable = (reason, message) => ({ ok: false, status: 'failed', reason, message, rootFile, pdf: oldPdf, retainedPdf: !!oldPdf });
  if (!exists(safePath(project, rootFile))) return unavailable('missing-source', `The main file "${rootFile}" was not found.`);
  if (runningJobs.has(project.id)) return unavailable('busy', 'A compile is already running.');
  const settings = getSettings();
  const det = detectTeX();
  if (!det.available) {
    return unavailable('no-tex', 'No TeX distribution found. Install TinyTeX / MiKTeX / TeX Live and restart CSleaf.');
  }

  const shellEscape = !!(project.options && project.options.shellEscape);
  // only shell-escape can start something long-lived under the engine; see orchestrator.killTree
  const job = { dir, pdfName, cancelled: false, proc: null, timedOut: false, tree: shellEscape };
  runningJobs.set(project.id, job);

  const startedAt = Date.now();
  const logFile = path.join(dir, `${baseName}.log`);
  const pdfFile = path.join(dir, pdfName);
  // guard against a corrupted setting (older builds multiplied it on every save)
  const timeoutMs = Math.min(Math.max(Number(settings.timeoutMs) || 120000, 10000), 600000);
  const emit = (phase, message, data) => { if (!job.cancelled && onPhase) onPhase(phase, message, data); };
  const currentSyncHash = () => hashFile(path.join(dir, `${baseName}.synctex.gz`)) || hashFile(path.join(dir, `${baseName}.synctex`));
  let published = false;

  try {
    // ---- one pass over the project tells us the engine and whether anything changed ----
    // (the fingerprint is computed without the engine first; the engine is mixed in below)
    const last = readBuildRecord(dir, baseName);
    const { print: inputPrint, toolPrint, sources } = fingerprint(dir, rootFile, last?.outputs, generatedPdfs(dir, baseName));
    const info = inspectDocument(dir, rootFile);
    let engine = compiler;
    let useLatexmk = false;
    if (compiler === 'latexmk') {
      // "latexmk" means "you pick": the engine the document needs, plus our own pass logic.
      // Fall back to the real latexmk only when the user opted into shell-escape (its
      // dependency tracking is worth the startup cost there).
      engine = inferEngine('latexmk', info.root, sources);
      if (info.engineHint && ['pdflatex', 'xelatex', 'lualatex'].includes(info.engineHint)) engine = info.engineHint;
      if (!det.engines[engine]) engine = det.engines.xelatex ? 'xelatex' : (det.engines.lualatex ? 'lualatex' : 'pdflatex');
      useLatexmk = shellEscape && det.hasLatexmk;
    } else if (['pdflatex', 'xelatex', 'lualatex'].includes(compiler)) {
      if (!det.engines[compiler]) {
        return unavailable('no-engine', `${compiler} not found in the detected TeX distribution.`);
      }
    } else {
      engine = det.engines.xelatex ? 'xelatex' : 'pdflatex';
    }
    const engineBin = det.engines[engine] || engine;
    const identity = JSON.stringify([rootFile, engineBin, useLatexmk ? det.engines.latexmk : null, det.version, shellEscape]);
    const print = mixEngine(inputPrint, identity);

    // ---- skip when nothing the compiler reads has changed ----
    // A record file next to the PDF ties one successful build to the exact source state that
    // produced it. Checking the record — not just a fingerprint — is what makes this safe:
    //   • restoring an older version changes the sources, so the fingerprint differs from the
    //     last build's even though those bytes were built once before;
    //   • a truncated or replaced PDF no longer matches its previous digest;
    //   • the record survives a server restart (an in-memory cache would not);
    //   • the SyncTeX file is part of the build's output (source↔PDF jumping), so a compile
    //     whose .synctex.gz was cleaned away does not count as up to date;
    //   • a build with errors is never up to date: its fix may lie outside the project.
    const upToDate = !options.force && last?.ok && last.print === print && last.pdfHash && hashFile(pdfFile) === last.pdfHash
      && (!det.hasSynctex || (last.synctexHash && currentSyncHash() === last.synctexHash));
    if (upToDate) {
      emit('done', 'unchanged');
      return { ...last.result, skipped: true, elapsed: Date.now() - startedAt, passes: ['skipped'] };
    }

    let lastOut = '';
    let passes = [];
    let produced = [];     // what this build wrote, for the record (so it is never mistaken for an input)
    let failure = null;    // the engine could not be started at all
    let fatal = false;     // the engine ran but produced no PDF
    let exitCode = 0;
    job.preview = beginPreview(dir, baseName);
    clearBuildRecord(dir, baseName);
    const rootArg = `./${rootFile}`;
    const jobArg = `-jobname=${baseName}`;
    emit('starting', engine);
    if (useLatexmk) {
      // real latexmk (only with shell-escape): unchanged behaviour from earlier versions
      const flag = engine === 'xelatex' ? '-xelatex' : engine === 'lualatex' ? '-lualatex' : '-pdf';
      try { fs.rmSync(logFile, { force: true }); } catch { /* nothing to remove */ }
      const r = await runPass(det.engines.latexmk, ['-interaction=nonstopmode', '-file-line-error', '-synctex=1', flag, '-shell-escape', jobArg, ...(options.force ? ['-g'] : []), rootArg], dir, timeoutMs, (c) => { job.proc = c; });
      lastOut = r.out;
      exitCode = r.code;
      passes = ['latexmk'];
      job.timedOut = r.timedOut;
      produced = O.readRecorder(dir, baseName).outputs;
      // latexmk itself could not run: no log was written
      if (!exists(logFile) && !job.timedOut) failure = (r.out || 'latexmk did not run').split('\n')[0];
    } else {
      const engineArgs = ['-interaction=nonstopmode', '-file-line-error', '-synctex=1', '-recorder', jobArg, ...(shellEscape ? ['-shell-escape'] : []), rootArg];
      const env = spawnEnv();
      // One time budget for the whole compile, passes and tools alike — that is what the
      // timeout setting promises. (A per-pass budget would let six passes take six times it.)
      const deadline = Date.now() + timeoutMs;
      // Never report an old log: if the engine dies before writing one, that is a failure,
      // not a stale success with last week's diagnostics.
      try { fs.rmSync(logFile, { force: true }); } catch { /* nothing to remove */ }
      const out = await settle({
        dir, base: baseName, engineBin, engineArgs,
        tools: { bibtex: det.engines.bibtex, biber: det.engines.biber, makeindex: det.engines.makeindex },
        // first build of this project, or the files bibtex/biber/makeindex read have changed
        toolsChanged: !last || last.toolPrint !== toolPrint,
        knownOutputs: last ? Object.keys(last.outputs || {}) : [],
        logFile,
        onPhase: (p) => emit(p.phase, phaseMessage(p), p),
        isCancelled: () => job.cancelled,
        exec: async (bin, args) => {
          const remaining = deadline - Date.now();
          if (remaining <= 0) { job.timedOut = true; return { timedOut: true }; }
          const r = await run(bin, args, dir, env, remaining, job);
          if (r.out) lastOut = r.out;
          return { ...r, timedOut: job.timedOut };
        },
      });
      passes = out.passes;
      produced = out.produced;
      job.timedOut = out.timedOut;
      fatal = out.fatal;
      exitCode = out.code;
      if (fatal && out.error) failure = out.error;
    }
    const retainedPdf = !!job.preview.pdf;
    if (job.cancelled) return { ok: false, reason: 'cancelled', rootFile, pdf: retainedPdf ? pdfName : null, retainedPdf };
    const elapsed = Date.now() - startedAt;

    if (failure) {
      // nothing ran: the old PDF, if any, belongs to the previous build — do not tie it to these sources
      clearBuildRecord(dir, baseName);
      return {
        ok: false, status: 'failed', reason: 'engine-failed', message: failure.split('\n')[0].slice(0, 300),
        elapsed, engine, rootFile, pdf: retainedPdf ? pdfName : null, retainedPdf, passes, timedOut: false,
        log: { errors: [], warnings: [], missingFiles: [], badBoxes: { overfull: 0, underfull: 0 }, pages: 0 },
        output: lastOut.split('\n').slice(-150).join('\n'),
      };
    }

    // ---- read the diagnostics out of the logs ----
    // sources read while resolving error locations; per compile, so it never leaks across projects
    const sourceCache = new Map();
    const parsed = parseLog(readLogSafe(logFile), {
      projectDir: dir,
      readSource: (f) => {
        if (!sourceCache.has(f)) {
          let v = null;
          try {
            const abs = path.resolve(dir, f);
            if ((abs === dir || abs.startsWith(dir + path.sep)) && fs.statSync(abs).isFile()) v = fs.readFileSync(abs, 'utf8');
          } catch { v = null; }
          sourceCache.set(f, v);
        }
        return sourceCache.get(f);
      },
    });
    try {
      const blg = parseBlg(fs.readFileSync(path.join(dir, `${baseName}.blg`), 'utf8'), { projectDir: dir });
      for (const e of blg.errors) {
        const k = `e|${e.file}|${e.line}|${e.message}`;
        if (!parsed.errors.some((x) => `e|${x.file}|${x.line}|${x.message}` === k)) parsed.errors.push(e);
      }
      parsed.warnings.push(...blg.warnings);
    } catch { /* no bibliography run */ }
    parsed.warnings = parsed.warnings.filter((w, i, arr) =>
      !(w.kind === 'undefined-summary' && arr.some((x) => x.kind === 'undefined-ref' || x.kind === 'undefined-citation')));
    const pdfExists = validPdf(pdfFile);
    if (job.timedOut) {
      // the log of an interrupted run usually holds no error at all; without this the panel
      // would be empty and, with an older PDF on disk, the build would even read as a success
      parsed.errors.push({
        level: 'error', kind: 'timeout', file: rootFile, line: null, page: null, col: null, endCol: null,
        message: `Compile stopped: it exceeded the ${Math.round(timeoutMs / 1000)} s limit.`,
      });
    } else if ((fatal || !pdfExists || exitCode !== 0) && parsed.errors.length === 0) {
      // the engine stopped without a PDF and left nothing parseable; silence would read as success
      parsed.errors.push({
        level: 'error', kind: 'fatal', file: rootFile, line: null, page: null, col: null, endCol: null,
        message: pdfExists ? `The engine exited with status ${exitCode} (see the raw output below).`
          : 'The engine stopped without producing a complete PDF (see the raw output below).',
      });
    }

    const ok = pdfExists && !fatal && !job.timedOut && exitCode === 0 && parsed.errors.length === 0;
    published = ok || (pdfExists && !fatal && !job.timedOut && !retainedPdf);
    const result = {
      ok,
      status: job.timedOut ? 'timeout' : ok ? 'success' : published ? 'success-with-errors' : 'failed',
      elapsed,
      engine,
      rootFile,
      pdf: published || retainedPdf ? pdfName : null,
      retainedPdf: !published && retainedPdf,
      log: parsed,
      passes,
      timedOut: !!job.timedOut,
      output: (lastOut || '').split('\n').slice(-150).join('\n'),
    };
    sourceCache.clear();
    if (published) {
      // Remember this build so an unchanged project can skip the next compile — unless the
      // build has errors. Those are always re-run: the fix is often outside the project
      // (a package installed, a font added), and then the sources did not change at all.
      // The record is still kept, because it also says which files the build wrote.
      const outputs = {};
      // files earlier builds wrote and nobody has touched since stay "outputs"
      for (const [rel, digest] of Object.entries(last ? last.outputs : {})) {
        if (hashFile(path.join(dir, rel)) === digest) outputs[rel] = digest;
      }
      for (const rel of produced) {
        // the PDF, the log and the SyncTeX file are never inputs; hashing a large PDF would only cost time
        if (O.isPureOutput(rel) || rel.endsWith('.synctex.gz')) continue;
        const h = hashFile(path.join(dir, rel));
        if (h) outputs[rel] = h;
      }
      writeBuildRecord(dir, baseName, { print, toolPrint, ok, pdfHash: hashFile(pdfFile), synctexHash: currentSyncHash(), outputs, result: { ...result, elapsed: 0 } });
    }
    return result;
  } finally {
    try { job.preview?.finish(published); }
    finally { runningJobs.delete(project.id); }
  }
}

/** Plain description of a compile phase, for clients that do not translate it themselves. */
function phaseMessage(p) {
  if (p.phase === 'pass') return `pass ${p.pass} · ${p.tool}`;
  if (p.phase === 'index') return 'makeindex';
  if (p.phase === 'bib') return p.tool;
  return p.phase;
}

/**
 * Build record: `.csleaf-build-<base>.json` beside the PDF, written after each compile that
 * left a PDF. Ties the PDF to the source fingerprint that produced it so an unchanged
 * project can skip the next compile — and a stale or damaged PDF never can.
 */
const BUILD_RECORD_PREFIX = '.csleaf-build-';
const BUILD_RECORD_SUFFIX = '.json';

function buildRecordFile(dir, base) { return path.join(dir, `${BUILD_RECORD_PREFIX}${base}${BUILD_RECORD_SUFFIX}`); }

function generatedPdfs(dir, base) {
  const activePdf = `${base}.pdf`;
  const inputs = new Set(O.readRecorder(dir, base).inputs);
  const names = [activePdf];
  for (const file of fs.readdirSync(dir)) {
    if (!file.startsWith(BUILD_RECORD_PREFIX) || !file.endsWith(BUILD_RECORD_SUFFIX)) continue;
    const pdf = file.slice(BUILD_RECORD_PREFIX.length, -BUILD_RECORD_SUFFIX.length) + '.pdf';
    if (pdf !== activePdf && !inputs.has(pdf)) names.push(pdf);
  }
  return names;
}

function readBuildRecord(dir, base) {
  try {
    const r = JSON.parse(fs.readFileSync(buildRecordFile(dir, base), 'utf8'));
    // a record written while the PDF was still being flushed would be off by a moment
    return r && typeof r.print === 'string' ? { ...r, outputs: r.outputs && typeof r.outputs === 'object' ? r.outputs : {} } : null;
  } catch { return null; }
}

function writeBuildRecord(dir, base, rec) {
  try { fs.writeFileSync(buildRecordFile(dir, base), JSON.stringify(rec), 'utf8'); } catch { /* the PDF is fine; we just lose the skip */ }
}

function clearBuildRecord(dir, base) {
  try { fs.rmSync(buildRecordFile(dir, base), { force: true }); } catch { /* ignore */ }
}

/**
 * Forget the last build of a project so the next compile always runs
 * (after restore, rename, delete, or changes made outside CSleaf).
 * Accepts a project object or an id; tolerates a project that no longer exists.
 */
function invalidateBuild(projectOrId) {
  const dir = projectOrId && projectOrId.dir ? projectOrId.dir : path.join(WORKSPACE_DIR, String(projectOrId));
  try {
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith(BUILD_RECORD_PREFIX) && f.endsWith(BUILD_RECORD_SUFFIX)) fs.rmSync(path.join(dir, f), { force: true });
    }
  } catch { /* project gone */ }
}


// ---- SyncTeX ----
function synctexView(project, pdfName, file, line, col) {
  const det = detectTeX();
  if (!det.hasSynctex) return { available: false };
  const pdf = previewPath(project, pdfName);
  if (!pdf) return { available: true, match: false };
  const args = ['view', '-i', `${line}:${col || 0}:${file}`, '-o', pdf];
  const out = require('child_process').spawnSync(det.engines.synctex, args, {
    cwd: project.dir, env: spawnEnv(), encoding: 'utf8', timeout: 10000, windowsHide: true,
  });
  if (out.status !== 0) return { available: true, match: false };
  const text = out.stdout || '';
  const page = text.match(/^Page:\s*(\d+)/m);
  const fx = text.match(/^h:\s*([\d.]+)/m);          // horizontal origin of the box
  const fv = text.match(/^v:\s*([\d.]+)/m);          // vertical position (baseline)
  const fW = text.match(/^W:\s*([\d.]+)/m);          // box width
  const fH = text.match(/^H:\s*([\d.]+)/m);          // box height
  if (!page) return { available: true, match: false };
  const h = parseFloat((fx || [0, '0'])[1]);
  const v = parseFloat((fv || [0, '0'])[1]);
  const W = parseFloat((fW || [0, '0'])[1]);
  const H = parseFloat((fH || [0, '0'])[1]);
  return {
    available: true, match: true,
    page: parseInt(page[1], 10),
    left: h,
    top: Math.max(v - H, v - 8),   // top edge of the text box
    width: W,
    height: Math.max(H, 7),
  };
}

function synctexEdit(project, pdfName, page, x, y) {
  const det = detectTeX();
  if (!det.hasSynctex) return { available: false };
  const pdf = previewPath(project, pdfName);
  if (!pdf) return { available: true, match: false };
  const args = ['edit', '-o', `${page}:${x}:${y}:${pdf}`];
  const out = require('child_process').spawnSync(det.engines.synctex, args, {
    cwd: project.dir, env: spawnEnv(), encoding: 'utf8', timeout: 10000, windowsHide: true,
  });
  if (out.status !== 0) return { available: true, match: false };
  const text = out.stdout || '';
  const input = text.match(/^Input:\s*(.*)$/m);
  const line = text.match(/^Line:\s*(\d+)/m);
  const col = text.match(/^Column:\s*(\d+)/m);
  if (!input || !line) return { available: true, match: false };
  // normalize absolute path → project-relative
  let file = input[1].trim().replace(/\\/g, '/');
  const dirNorm = project.dir.replace(/\\/g, '/').replace(/\/$/, '') + '/';
  if (file.toLowerCase().startsWith(dirNorm.toLowerCase())) file = file.slice(dirNorm.length);
  file = file.replace(/^\.\//, '');
  return {
    available: true, match: true,
    file,
    line: parseInt(line[1], 10),
    col: parseInt((col || [0, '0'])[1], 10) || 0,
  };
}

module.exports = {
  detectTeX, compileProject, isCompiling, cancelCompile, invalidateBuild,
  previewName, previewPath, synctexView, synctexEdit,
};
