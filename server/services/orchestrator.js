'use strict';
/**
 * Compile orchestration without latexmk.
 *
 * Why: latexmk is a Perl script. On a typical machine starting it costs ~0.7–0.8 s
 * before any typesetting happens — 26–45 % of a whole compile of a short paper
 * (measured on Windows, TeX Live 2026). Everything it decides can be decided here
 * from what the engine itself reports, in about a millisecond:
 *
 *   1. run the engine once, with -recorder so it lists every file it read and wrote
 *   2. run makeindex / bibtex / biber if — and only if — they have something to do
 *   3. run the engine again only when it asked for it ("Rerun to get …") or when it
 *      rewrote a file it reads back (an .aux, .toc, .out … whose content changed — an .aux
 *      that holds nothing but \relax does not count, so a plain document takes one pass)
 *   4. stop as soon as a pass changes nothing — at most MAX_PASSES times
 *
 * This is the same method latexmk uses (its dependency database is built from the
 * same recorder file and the same log), minus the Perl start-up; on a cold build it
 * never needs more engine passes than latexmk, and their page counts agree.
 *
 * The "latexmk" compiler value in CSleaf means "you decide": this module picks the
 * engine and the passes. The real latexmk is still run when the user opted into
 * shell-escape, where its dependency tracking of external tools earns its cost.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { BUILD_ARTIFACTS } = require('../config');

const MAX_PASSES = 6;            // hard stop, same order as latexmk's default
const MAX_BIB_RUNS = 3;          // a bibliography can legitimately need two runs (citations inside
                                 // entries); the third is only a safety net
const MAX_INDEX_RUNS = 2;
const BIG = 8 * 1024 * 1024;     // larger files are fingerprinted by size + mtime instead of content

// ---- signals in the engine's log ------------------------------------------
// Printed by the kernel and by packages that phrase it this way.
const RERUN_RE = /Label\(s\) may have changed\. Rerun|^\(rerunfilecheck\)\s+Rerun|Rerun (?:to get|for)|Rerun LaTeX|please rerun|run LaTeX again|File `[^']+' has changed/m;
// … and any package/class warning that says so in its own words ("Please rerun LaTeX.").
// Only warnings and errors are scanned, so the word "rerun" in a file name or in
// something the document \typeout's cannot cost a pass.
const DIAGNOSTIC_RE = /^(?:LaTeX|Package|Class|pdfTeX)(?: [\w@.\-]+)? (?:Warning|Error):[^\n]*(?:\n[ \t]+\(?[^\n]*)*/gm;
const RERUN_WORD_RE = /\brerun\b|\brun again\b/i;
const BIB_NEEDED_RE = /Citation `[^']+' on page \d+ undefined|There were undefined citations|\(re\)run (?:Biber|BibTeX)/i;
const FATAL_RE = /^! (?:Emergency stop|Fatal error)|==> Fatal error occurred|No pages of output/m;
const PDF_WRITTEN_RE = /^Output written on (.+?\.pdf)"? \((\d+) pages?/im;
// A pass writes these for its own sake (or for another tool) and never reads them back, so
// their changing says nothing about whether another pass is needed. (.bcf and .run.xml
// are biber's inputs, not the engine's; biblatex rewrites .run.xml on every pass.)
const PURE_OUTPUTS = ['.log', '.pdf', '.xdv', '.fls', '.gz', '.run.xml', '.bcf'];
const isPureOutput = (rel) => { const n = rel.toLowerCase(); return PURE_OUTPUTS.some((s) => n.endsWith(s)); };
// What the bibliography and index tools read. A change here must reach the PDF even when
// the engine itself sees no reason to run again (\nocite{*}, a corrected entry, a style).
const TOOL_INPUT_EXT = new Set(['bib', 'bst', 'bbx', 'cbx', 'lbx', 'dfu', 'ist', 'mst', 'xdy']);
const SOURCE_EXT = /\.(tex|ltx|sty|cls)$/i;   // whose text engine inference looks at
// Fingerprinted by size + mtime rather than content: hashing a thesis's figures would cost
// more than the compile we are trying to save. Editors do not touch binaries in place.
const BINARY_EXT = new Set(['png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'webp', 'avif', 'tif', 'tiff', 'ico', 'ps', 'eps', 'pdf',
  'zip', 'rar', '7z', 'gz', 'tar', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp', 'rtf',
  'ttf', 'otf', 'woff', 'woff2', 'eot', 'mp3', 'mp4', 'wav', 'ogg', 'flac', 'mov', 'avi', 'mkv', 'webm',
  'exe', 'dll', 'so', 'dylib', 'class', 'jar', 'bin', 'dat', 'npy', 'npz', 'pt', 'pth', 'h5', 'parquet', 'sqlite', 'db']);

function isWindows() { return process.platform === 'win32'; }

/**
 * Stop a running tool. With `tree`, its children go too (a script started through
 * shell-escape): that takes taskkill, which walks the process tree through WMI and needs
 * 2–3 s on a typical Windows machine — 2–3 s during which "stop" appears to do nothing.
 * Terminated directly, an engine dies in about 10 ms; and without shell-escape whatever
 * children it has (xdvipdfmx, an on-demand font build, an EPS conversion) are helpers that
 * finish on their own within moments. So only pay for the tree when it can matter.
 */
function killTree(proc, tree) {
  if (!proc || proc.exitCode !== null) return;
  if (isWindows()) {
    if (!tree) { try { proc.kill(); } catch { /* already gone */ } return; }
    try { spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { try { proc.kill(); } catch { /* ignore */ } }
  } else {
    try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  }
}

/**
 * Run one child process; resolves {code, out, spawned}. Honours job.cancelled and
 * job.timedOut, and keeps job.proc pointing at the child so a cancel can stop it.
 * job.tree says whether stopping it must also stop its children.
 */
function run(bin, args, cwd, env, timeoutMs, job) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(bin, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { resolve({ code: -1, out: String(e), spawned: false }); return; }
    job.proc = child;
    let out = '';
    const cap = () => { if (out.length > 600000) out = out.slice(-300000); };
    child.stdout.on('data', (d) => { out += d.toString(); cap(); });
    child.stderr.on('data', (d) => { out += d.toString(); cap(); });
    const timer = setTimeout(() => { job.timedOut = true; killTree(child, job.tree); }, timeoutMs);
    child.on('error', (err) => { clearTimeout(timer); job.proc = null; resolve({ code: -1, out: String(err), spawned: false }); });
    child.on('close', (code) => { clearTimeout(timer); job.proc = null; resolve({ code: code ?? -1, out, spawned: true }); });
  });
}

function readText(file) {
  try {
    const buf = fs.readFileSync(file);
    const text = buf.toString('utf8');
    return text.includes('\uFFFD') ? buf.toString('latin1') : text;
  } catch { return ''; }
}

function exists(file) { try { return fs.statSync(file).isFile(); } catch { return false; } }

/** Content hash of a file, or null when it does not exist. */
function hashFile(file) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  if (!st.isFile()) return null;
  if (st.size > 64 * 1024 * 1024) return `${st.size}:${Math.round(st.mtimeMs)}`;
  try { return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex'); } catch { return null; }
}

const extOf = (rel) => path.extname(rel).slice(1).toLowerCase();
// An .aux that holds nothing but what LaTeX writes for a document without cross-references
// (\relax and the number of its last page) cannot change what another pass would produce.
// Recognizing it saves the second pass on a simple document. latexmk gets the same result
// by writing exactly such a file before its first run, so that a real one that comes out
// identical counts as "unchanged".
const TRIVIAL_AUX_RE = /^\s*\\relax\s*(?:\\gdef\s+\\@abspage@last\{\d+\}\s*)?$/;
function isTrivialAux(dir, rel) {
  return extOf(rel) === 'aux' && TRIVIAL_AUX_RE.test(readText(path.join(dir, rel)));
}
/** `main.synctex.gz` and `main.fdb_latexmk` end in a two-part extension, so match by suffix. */
function isArtifact(name) {
  const n = name.toLowerCase();
  for (const ext of BUILD_ARTIFACTS) if (n.endsWith(ext)) return true;
  return false;
}

/** Whether the log asks for another pass. */
function wantsRerun(log) {
  if (RERUN_RE.test(log)) return true;
  for (const m of log.matchAll(DIAGNOSTIC_RE)) if (RERUN_WORD_RE.test(m[0])) return true;
  return false;
}

// ---- what the engine said it did ------------------------------------------
/**
 * Files the last engine pass read and wrote, from the recorder file it wrote with
 * -recorder. Project-relative paths; anything outside the project (the TeX trees,
 * font caches) is dropped.
 */
function readRecorder(dir, base) {
  const out = { inputs: [], outputs: [] };
  let pwd = dir;
  for (const line of readText(path.join(dir, `${base}.fls`)).split(/\r?\n/)) {
    const m = /^(INPUT|OUTPUT|PWD) (.+)$/.exec(line);
    if (!m) continue;
    if (m[1] === 'PWD') { pwd = m[2].trim(); continue; }
    const rel = relInside(dir, m[2].trim(), pwd);
    if (rel) out[m[1] === 'INPUT' ? 'inputs' : 'outputs'].push(rel);
  }
  return out;
}

/** Project-relative form of a recorder entry, or null when it lies outside the project. */
function relInside(dir, entry, pwd) {
  const root = path.resolve(dir);
  const abs = path.resolve(path.isAbsolute(entry) ? entry : path.join(pwd || dir, entry));
  const key = isWindows() ? (s) => s.toLowerCase() : (s) => s;
  if (!key(abs).startsWith(key(root) + path.sep)) return null;
  return path.relative(root, abs).split(path.sep).join('/');
}

// ---- what does this document need? ---------------------------------------
/** The root file's text and the engine it asks for with `% !TeX program =`. */
function inspectDocument(dir, rootFile) {
  const root = readText(path.join(dir, rootFile));
  const hint = root.match(/^[ \t]*%+\s*!\s*(?:TeX|tex)\s+program\s*=\s*(\w+)/m);
  return { root, engineHint: hint ? hint[1].toLowerCase() : null };
}

/** Every file of a project, relative, up to a sane depth. Dot-prefixed entries are CSleaf's own. */
function walk(dir, depth = 0, base = '', out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) { if (depth < 6) walk(path.join(dir, e.name), depth + 1, rel, out); }
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

/**
 * Walk the project once and return everything the compile needs to know about its inputs:
 *   print     — hash of everything the compiler or its tools may read (skip the compile
 *               when it has not changed)
 *   toolPrint — hash of what bibtex/biber/makeindex read (rerun them when it changed)
 *   sources   — the text of .tex/.sty/.cls files, for engine inference
 *
 * Content, not mtime: editors "touch" files all the time (saves that change nothing,
 * git checkouts, sync tools), and a touched file should not cost a compile.
 *
 * `outputs` are the files the previous build itself wrote, with their hashes. A file that
 * is still byte-identical to what the build left is not an input change — this is what
 * keeps a build's own .aux/.toc/.bbl from making the next compile look necessary.
 */
function fingerprint(dir, rootFile, outputs = null, generatedPdfs = [`${path.basename(rootFile, path.extname(rootFile))}.pdf`]) {
  const print = crypto.createHash('sha1');
  const tool = crypto.createHash('sha1');
  const outputNames = new Set(generatedPdfs.map(pathKey));
  let sources = '';
  for (const rel of walk(dir)) {
    const name = path.basename(rel).toLowerCase();
    // the compiled document is an output, not an input: it is rewritten by every compile
    if (outputNames.has(pathKey(rel))) continue;
    // produced by a compiler or a bibliography/index tool, never read by one
    if (isArtifact(name)) continue;
    const abs = path.join(dir, rel);
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    const ext = path.extname(name).slice(1);
    if (st.size <= BIG && !BINARY_EXT.has(ext)) {
      const buf = fs.readFileSync(abs);
      const digest = crypto.createHash('sha1').update(buf).digest('hex');
      if (outputs && outputs[rel] === digest) continue;
      print.update(`${rel}\0${digest}\n`);
      if (TOOL_INPUT_EXT.has(ext)) tool.update(`${rel}\0${digest}\n`);
      if (st.size < 512 * 1024 && SOURCE_EXT.test(name) && sources.length < 1.5e6) sources += buf.toString('utf8') + '\n';
    } else {
      // too big to hash on every compile: size + mtime is enough to notice a changed one
      const mark = `${rel}:${st.size}:${Math.round(st.mtimeMs)}\n`;
      print.update(mark);
      if (TOOL_INPUT_EXT.has(ext)) tool.update(mark);
    }
  }
  return { print: print.digest('hex'), toolPrint: tool.digest('hex'), sources };
}

function pathKey(rel) { return isWindows() ? rel.toLowerCase() : rel; }

// ---- the decision loop ----------------------------------------------------
function hashes(dir, rels) {
  const m = new Map();
  for (const rel of rels) m.set(rel, hashFile(path.join(dir, rel)));
  return m;
}

/**
 * Which bibliography tool this document uses, and a hash of that tool's inputs — read from
 * what the engine just wrote rather than guessed from the source: a `\bibdata` line in the
 * .aux means bibtex, a .bcf file means biber. The same inputs can only produce the same
 * .bbl, so the hash tells the loop when another bibliography run would be pointless.
 * `written` is everything this build's passes wrote (pure outputs included: .bcf is one).
 */
function bibJob(dir, base, generated, written) {
  const sig = crypto.createHash('sha1');
  const auxFiles = [`${base}.aux`, ...[...generated].filter((rel) => extOf(rel) === 'aux')];
  let usesBibtex = false;
  for (const rel of auxFiles) {
    const lines = readText(path.join(dir, rel)).split(/\r?\n/).filter((l) => /^\\(citation|bibstyle|bibdata|@input)\b/.test(l));
    for (const l of lines) { sig.update(rel); sig.update(l); }
    if (rel === `${base}.aux` && lines.some((l) => l.startsWith('\\bibdata'))) usesBibtex = true;
  }
  if (usesBibtex) return { tool: 'bibtex', key: `bibtex:${sig.digest('hex')}` };
  const bcf = hashFile(path.join(dir, `${base}.bcf`));
  return written.has(`${base}.bcf`) && bcf ? { tool: 'biber', key: `biber:${bcf}` } : null;
}

/**
 * The pass loop. `exec(bin, args)` runs a program and resolves to {code, out, spawned,
 * timedOut}; the caller supplies the environment, the time budget and cancellation.
 *
 *   engine ──┬─ .idx written (or .ind missing, or .ist changed) → makeindex, engine again
 *            ├─ citations undefined (or .bbl missing, or .bib/.bst changed) → bibtex/biber, engine again
 *            ├─ log asks for a rerun, or a file the engine reads back was rewritten → engine again
 *            └─ nothing changed → settled;  fatal / no PDF / timeout → stop
 *
 * @returns {{passes: string[], log: string, fatal: boolean, timedOut: boolean, error: string,
 *            produced: string[]}}  `produced` lists what this build wrote, for the build record
 */
async function settle({ dir, base, engineBin, engineArgs, tools, toolsChanged, knownOutputs, logFile, exec, onPhase, isCancelled }) {
  const passes = [];
  // files the engine writes and reads back on the next pass (.aux, .toc, .out, …), as the
  // previous build left them — so the first pass can tell "rewritten" from "unchanged"
  const generated = new Set((knownOutputs || []).filter((rel) => !isPureOutput(rel)));
  const produced = new Set();
  let lastBibKey = null;
  let bibRuns = 0;
  let indexRuns = 0;
  let fatal = false;
  let timedOut = false;
  let error = '';
  let log = '';
  let code = 0;

  for (let n = 1; n <= MAX_PASSES; n++) {
    if (isCancelled()) break;
    const before = hashes(dir, generated);
    onPhase?.({ phase: 'pass', pass: n, tool: path.basename(engineBin).replace(/\.exe$/i, '') });
    const r = await exec(engineBin, engineArgs);
    if (r.timedOut) { timedOut = true; break; }
    passes.push(`tex${n}`);
    if (isCancelled()) break;
    if (!r.spawned) { fatal = true; error = r.out || `could not start ${engineBin}`; break; }
    code = r.code;
    log = readText(logFile);
    if (FATAL_RE.test(log) || !PDF_WRITTEN_RE.test(log)) { fatal = true; break; }

    for (const rel of readRecorder(dir, base).outputs) { produced.add(rel); if (!isPureOutput(rel)) generated.add(rel); }
    const after = hashes(dir, generated);
    const changed = [...generated].filter((rel) => after.get(rel) !== before.get(rel) && !(after.get(rel) && isTrivialAux(dir, rel)));
    const isIdx = (rel) => extOf(rel) === 'idx';
    let again = false;

    // ---- index: makeindex turns each .idx the pass wrote into the .ind that \printindex reads
    const idx = [...generated].filter((rel) => isIdx(rel) && (
      changed.includes(rel) || !exists(path.join(dir, rel.replace(/\.idx$/i, '.ind'))) || (n === 1 && toolsChanged)));
    if (tools.makeindex && idx.length && indexRuns < MAX_INDEX_RUNS) {
      onPhase?.({ phase: 'index', tool: 'makeindex' });
      for (const rel of idx) {
        const ind = rel.replace(/\.idx$/i, '.ind');
        produced.add(ind); produced.add(rel.replace(/\.idx$/i, '.ilg'));
        const rc = await exec(tools.makeindex, ['-o', ind, rel]);
        if (rc.timedOut) { timedOut = true; break; }
      }
      if (timedOut) break;
      passes.push('makeindex');
      indexRuns++;
      again = true;
    }

    // ---- bibliography: only when a citation is actually missing, the .bbl is gone,
    // or the tool's own inputs changed since the last build (\nocite{*})
    const bib = bibJob(dir, base, generated, produced);
    if (bib && tools[bib.tool] && bibRuns < MAX_BIB_RUNS && bib.key !== lastBibKey && (
      BIB_NEEDED_RE.test(log) || !exists(path.join(dir, `${base}.bbl`)) || (n === 1 && toolsChanged))) {
      onPhase?.({ phase: 'bib', tool: bib.tool });
      const rc = await exec(tools[bib.tool], [base]);
      if (rc.timedOut) { timedOut = true; break; }
      for (const ext of ['bbl', 'blg', 'run.xml']) produced.add(`${base}.${ext}`);
      passes.push(bib.tool);
      bibRuns++;
      lastBibKey = bib.key;
      again = true; // the engine reads the fresh .bbl on the next pass
    }
    if (again) continue;

    // ---- settled, or does the engine need one more pass?
    // (.idx files are makeindex's input, not the engine's: a rewritten .idx alone means nothing)
    const wrote = changed.filter((rel) => !isIdx(rel));
    if (wrote.length === 0 && !wantsRerun(log)) break;
    onPhase?.({ phase: 'rerun', reason: wrote.length ? 'files' : 'labels' });
    if (n === MAX_PASSES) passes.push('max-passes');
  }
  return { passes, log, fatal, timedOut, error, code, produced: [...produced] };
}

module.exports = {
  MAX_PASSES, MAX_BIB_RUNS, MAX_INDEX_RUNS, RERUN_RE, BIB_NEEDED_RE, FATAL_RE, PDF_WRITTEN_RE,
  isWindows, killTree, run, readText, exists, hashFile, readRecorder, isArtifact, isPureOutput,
  inspectDocument, fingerprint, wantsRerun, bibJob, settle,
};
