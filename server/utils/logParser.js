'use strict';
/**
 * Parse a LaTeX .log (and .blg) into structured diagnostics.
 *
 * Every error is resolved against the real source line so it can point at the
 * exact offending token: TeX prints the line as read up to the error point
 * ("l.12 \toprule"), we match that prefix against the file and then pick the
 * token that matches the error kind (the control sequence, the stray "&" …).
 */

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

const TEX_EXT = /\.(tex|sty|cls|def|clo|fd|cfg|ltx|dtx|bbl|bib|aux|toc|out|lof|lot|ind|idx|glo|nls|ldf|ddx|bbx|cbx|dbx)$/i;
const EXPLANATION_START = /^(?:<[^>]*>|\*\*\*|The control sequence|I've inserted|I've removed|See the |Type X |You're in trouble|This error message|Description of|Try typing |LaTeX was asked|Missing character|\\DeclareUnicode|\(\)|!\s)/;

/** TeX hard-wraps log lines at max_print_line (79). Re-join a wrapped line. */
function joinWrapped(lines, i, maxJoins = 3) {
  let text = lines[i];
  let next = i + 1;
  for (let n = 0; n < maxJoins; n++) {
    const complete = /[.:;!?)\]}]\s*$/.test(text) || text.length !== 79;
    if (complete || next >= lines.length || lines[next] === '') break;
    text += lines[next];
    next++;
  }
  return { text, next };
}

function classify(msg) {
  let m;
  if ((m = msg.match(/File `([^']+)' not found/))) return { kind: 'missing-file', name: m[1] };
  if ((m = msg.match(/Unable to load picture or PDF file ['`](.+?)['`]/))) return { kind: 'missing-file', name: m[1] };
  if ((m = msg.match(/Unicode character (.+?) \(U\+([0-9A-Fa-f]+)\)/))) return { kind: 'unicode-char', char: m[1], code: m[2] };
  if (/Undefined control sequence/.test(msg)) return { kind: 'undefined-cs' };
  if (/Missing \$ inserted/.test(msg)) return { kind: 'missing-dollar' };
  if ((m = msg.match(/\\begin\{([^}]+)\} on input line \d+ ended by \\end\{([^}]+)\}/))) {
    return { kind: 'env-mismatch', begin: m[1], end: m[2] };
  }
  if ((m = msg.match(/Environment (\S+) undefined/))) return { kind: 'env-undefined', name: m[1] };
  if (/Too many \}'s|Extra \}, or forgotten/.test(msg)) return { kind: 'extra-brace' };
  if (/Missing \} inserted|has an extra \}|Paragraph ended before .* was complete|Missing \begin\{document\}/.test(msg)) return { kind: 'brace' };
  if (/Misplaced alignment tab|Extra alignment tab/.test(msg)) return { kind: 'alignment' };
  if (/\\item allowed only in list|Lonely \\item/.test(msg)) return { kind: 'item-outside' };
  if (/Runaway argument|File ended while scanning/.test(msg)) return { kind: 'runaway' };
  if (/font-not-found|cannot be found|not loadable|fontset .* unavailable/i.test(msg)) return { kind: 'missing-font' };
  if ((m = msg.match(/Option clash for package (\S+)/))) return { kind: 'option-clash', name: m[1] };
  if (/Missing number, treated as zero|Illegal unit of measure/.test(msg)) return { kind: 'missing-number' };
  if (/\\usepackage before \\documentclass/.test(msg)) return { kind: 'preamble-order' };
  if (/Missing \\begin\{document\}/.test(msg)) return { kind: 'no-document-begin' };
  if (/Two \\documentclass|\\documentclass already used|Only one \\documentclass/.test(msg)) return { kind: 'two-documentclass' };
  if (/only be used in the preamble|not allowed in preamble/i.test(msg)) return { kind: 'preamble' };
  if (/\\footnote not allowed/.test(msg)) return { kind: 'footnote-caption' };
  if (/Unable to load picture|Cannot determine size of graphic/.test(msg)) return { kind: 'missing-file' };
  if ((m = msg.match(/^LaTeX Error: (.*)/))) return { kind: 'latex', detail: m[1] };
  if ((m = msg.match(/^Package (\S+) Error/))) return { kind: 'package', name: m[1] };
  if ((m = msg.match(/^Class (\S+) Error/))) return { kind: 'class', name: m[1] };
  if (/pdfTeX error|xdvipdfmx:fatal|dvipdfmx:fatal/.test(msg)) return { kind: 'driver' };
  if (/Emergency stop/.test(msg)) return { kind: 'emergency' };
  if (/Fatal error occurred/.test(msg)) return { kind: 'fatal' };
  return { kind: 'generic' };
}

function normalizeFile(name, projectDir) {
  if (!name) return name;
  let f = String(name).replace(/\\/g, '/');
  if (projectDir) {
    const dir = String(projectDir).replace(/\\/g, '/').replace(/\/$/, '');
    if (f.toLowerCase().startsWith((dir + '/').toLowerCase())) f = f.slice(dir.length + 1);
  }
  return f.replace(/^\.\//, '');
}

/** Track the "(./file.tex … )" nesting TeX writes while opening files. */
function trackFiles(stack, line) {
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { if (depth > 0) depth--; continue; }
    if (depth > 0) continue;
    if (ch === '(') {
      let j = i + 1;
      while (j < line.length && !/[\s()]/.test(line[j])) j++;
      const name = line.slice(i + 1, j);
      // every "(" opens something — push a placeholder for non-files to stay balanced
      stack.push(/\.[A-Za-z]{2,4}$/.test(name) ? name : '');
      i = j - 1;
    } else if (ch === ')') {
      stack.pop();
    }
  }
}

function currentTex(stack) {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (/\.(tex|ltx|dtx)$/i.test(stack[i])) return normalizeFile(stack[i]);
  }
  return null;
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Match TeX's context lines against the real source line.
 * ctx = [first context line (after "l.N "), following physical lines…]
 */
function locate(srcLine, ctx) {
  const out = { before: '', after: '', col: null };
  if (!srcLine || !ctx.length) return out;
  const cands = ctx.slice(0, 3).map((s) => s.replace(/^\.{3}/, ''));

  for (let i = 0; i < cands.length; i++) {
    const c = cands[i].trimStart();
    if (!c) continue;
    if (srcLine.startsWith(c)) {
      out.before = c;
      out.col = c.length + 1;
      const nxt = (cands[i + 1] || '').trimStart();
      out.after = nxt && srcLine.slice(c.length).trimStart().startsWith(nxt.slice(0, Math.min(nxt.length, 12)))
        ? nxt : srcLine.slice(c.length, c.length + 60);
      return out;
    }
  }
  // fuzzy: TeX pads multi-byte characters with spaces in its context display
  const squash = (s) => s.replace(/\s+/g, '');
  const target = squash(srcLine);
  for (const c of cands) {
    const sq = squash(c);
    if (sq.length >= 2 && target.startsWith(sq)) {
      let n = 0, col = 0;
      while (col < srcLine.length && n < sq.length) { if (!/\s/.test(srcLine[col])) n++; col++; }
      out.before = srcLine.slice(0, col);
      out.col = col + 1;
      return out;
    }
  }
  // error at the very start of the line: TeX prints an empty first context line
  if (ctx[0].trim() === '') { out.col = 1; out.after = srcLine.slice(0, 60); }
  return out;
}

/** Pick the token an error of this kind refers to, given the error point `col` (1-based). */
function tokenRange(kind, p, src, col) {
  if (src == null || col == null) return null;
  const i = Math.min(Math.max(col - 1, 0), src.length);
  const at = (start, len) => (start >= 0 && len > 0 && start + len <= src.length + 1)
    ? { col: start + 1, endCol: start + len + 1 } : null;
  const first = (re) => { const m = src.slice(i).match(re); if (!m) return null; const lead = m[0].length - m[0].trimStart().length; return at(i + lead, m[0].trimStart().length); };
  switch (kind) {
    case 'undefined-cs': {
      const m = src.slice(0, i).match(/\\[a-zA-Z@]+\*?$/);
      if (m) return at(i - m[0].length, m[0].length);
      return first(/^\s*(?:\\[a-zA-Z@]+|\\.|.)/) || at(i, 1);
    }
    case 'missing-dollar': return first(/^\s*(?:[_^]|\\[a-zA-Z]+|\\.|.)/) || at(i, 1);
    case 'extra-brace': case 'brace':
      if (src[i - 1] === '}' || src[i - 1] === '{' || src[i - 1] === '$') return at(i - 1, 1);
      return src[i] === '$' || src[i] === '{' ? at(i, 1) : at(Math.max(i - 1, 0), 1);
    case 'alignment': { const j = src.indexOf('&', Math.max(i - 1, 0)); return j >= 0 ? at(j, 1) : null; }
    case 'env-mismatch': { const t = `\\end{${p.end || ''}}`; const j = src.indexOf(t); return j >= 0 ? at(j, t.length) : null; }
    case 'env-undefined': { const t = `\\begin{${p.name || ''}}`; const j = src.indexOf(t); return j >= 0 ? at(j, t.length) : null; }
    case 'item-outside': { const j = src.indexOf('\\item'); return j >= 0 ? at(j, 5) : null; }
    case 'footnote-caption': { const j = src.indexOf('\\footnote'); return j >= 0 ? at(j, 9) : null; }
    case 'preamble-order': { const m = src.match(/\\usepackage\s*(?:\[[^\]]*\])?\{[^}]*\}/); return m ? at(m.index, m[0].length) : null; }
    case 'two-documentclass': { const m = src.match(/\\documentclass(\[[^\]]*\])?\{[^}]*\}/); return m ? at(m.index, m[0].length) : null; }
    case 'unicode-char': { const j = p.char ? src.indexOf(p.char) : -1; return j >= 0 ? at(j, p.char.length) : at(i, 1); }
    case 'option-clash': { const m = src.match(new RegExp(`\\\\usepackage(\\[[^\\]]*\\])?\\{[^}]*\\b${escapeRe(p.name)}\\b[^}]*\\}`)); return m ? at(m.index, m[0].length) : null; }
    case 'undefined-ref': case 'undefined-citation': {
      const word = kind === 'undefined-ref' ? 'ref' : 'cite';
      const m = src.match(new RegExp(`\\\\[a-zA-Z]*${word}[a-zA-Z]*\\{[^}]*\\b${escapeRe(p.name)}\\b[^}]*\\}`));
      return m ? at(m.index, m[0].length) : null;
    }
    default: {
    // generic error: TeX stopped right after reading the control sequence that ends the matched prefix
    const m = p._before && p._before.match(/\\[a-zA-Z@]+\*?$/);
    if (m) return at(i - m[0].length, m[0].length);
    return null;
  }
  }
}

/** For "File `x.sty' not found": jump to the line that requested the file. */
function findUsage(lines, name) {
  if (!lines || !name) return null;
  const base = name.replace(/\.(sty|cls|tex|ltx)$/i, '');
  const esc = escapeRe(base);
  const res = [
    [/\\usepackage\s*(?:\[[^\]]*\])?\{[^}]*\}/g, (m) => new RegExp(`(^|[,\\s{])${esc}(,|\\s|})`, 'i').test(m)],
    [/\\documentclass\s*(?:\[[^\]]*\])?\{[^}]*\}/g, (m) => m.includes(base)],
    [/\\(?:input|include|subfile)\s*\{[^}]*\}/g, (m) => m.includes(base)],
    [/\\bibliography\s*\{[^}]*\}|\\addbibresource\s*\{[^}]*\}/g, (m) => m.includes(base)],
    [/\\includegraphics\s*(?:\[[^\]]*\])?\s*\{[^}]*\}/g, (m) => m.replace(/\.\w+$/, '').includes(name.replace(/\.\w+$/, ''))],
    [/\\bibliographystyle\s*\{[^}]*\}/g, (m) => m.includes(base)],
  ];
  for (const [re, test] of res) {
    for (let i = 0; i < lines.length; i++) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(lines[i]))) {
        if (test(m[0])) return { line: i + 1, col: m.index + 1, endCol: m.index + m[0].length + 1 };
      }
    }
  }
  return null;
}

function warnKind(message) {
  let m;
  if ((m = message.match(/Reference [`'](.+?)['`] on page \d+ undefined/))) return { kind: 'undefined-ref', name: m[1] };
  if ((m = message.match(/Citation [`'](.+?)['`].*undefined/))) return { kind: 'undefined-citation', name: m[1] };
  if (/Label\(s\) may have changed/.test(message)) return { kind: 'rerun' };
  if (/There were undefined references|There were undefined citations/.test(message)) return { kind: 'undefined-summary' };
  if (/Float too large for page/.test(message)) return { kind: 'float-large' };
  if (/Token not allowed in a PDF string/.test(message)) return { kind: 'hyperref-token' };
  if (/pdfTeX warning \(dest\)|destination with the same identifier/.test(message)) return { kind: 'hyperref-dest' };
  return { kind: 'latex' };
}

/**
 * @param {string} logText
 * @param {{projectDir?: string, readSource?: (file: string) => string[] | null}} opts
 */
function parseLog(logText, opts = {}) {
  const text = stripAnsi(String(logText || '')).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const errors = [];
  const warnings = [];
  const seen = new Set();
  const stack = [];
  const missingChars = new Map();
  const missingFiles = new Set();
  const srcCache = new Map();
  let overfull = 0, underfull = 0, page = 0;

  const source = (file) => {
    if (!file || !opts.readSource) return null;
    if (!srcCache.has(file)) {
      let v = null;
      try { const s = opts.readSource(file); v = typeof s === 'string' ? s.replace(/\r\n?/g, '\n').split('\n') : (Array.isArray(s) ? s : null); } catch { v = null; }
      srcCache.set(file, v);
    }
    return srcCache.get(file);
  };
  const add = (list, key, item) => {
    const k = `${key}|${item.file || ''}|${item.line || ''}|${item.message}`;
    if (seen.has(k)) return;
    seen.add(k);
    list.push(item);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const logical = joinWrapped(lines, i);
    let iNext = logical.next;

    // ---- error header: "./main.tex:3: Oops." or "! Oops." ----
    let header = null;
    const fm = logical.text.match(/^(\S[^\n]*?):(\d+):\s?(.*)$/);
    if (fm && TEX_EXT.test(fm[1]) && !fm[1].startsWith('!')) {
      const ln = parseInt(fm[2], 10);
      header = { file: normalizeFile(fm[1], opts.projectDir), line: ln > 0 ? ln : null, message: fm[3].trim() };
    } else if (line.startsWith('! ')) {
      header = { file: null, line: null, message: logical.text.slice(2).trim() };
    }

    if (header && header.message) {
      // ---- context lines after "l.N" ----
      let ctxLine = null;
      const ctx = [];
      for (let k = iNext, n = 0; k < lines.length && n < 16; k++, n++) {
        const lm = lines[k].match(/^l\.(\d+)(?:$| (.*)$)/);
        if (lm) {
          ctxLine = parseInt(lm[1], 10);
          let j = k;
          let first = lm[2] || '';
          // a full 79-column line continues on the next physical line
          while (lines[j].length === 79 && j + 1 < lines.length && lines[j + 1] !== '' && lines[j + 1].length === 79) {
            first += lines[j + 1]; j++;
          }
          ctx.push(first);
          j++;
          for (let q = 0; q < 5 && j < lines.length && lines[j] !== '' && !/^l\.\d+/.test(lines[j]) && !lines[j].startsWith('!') && !EXPLANATION_START.test(lines[j]); q++, j++) {
            let piece = lines[j];
            while (lines[j].length === 79 && j + 1 < lines.length && lines[j + 1] !== '' && lines[j + 1].length === 79 && !EXPLANATION_START.test(lines[j + 1])) {
              j++; piece += lines[j];
            }
            ctx.push(piece);
          }
          iNext = j;
          break;
        }
        if (lines[k].startsWith('!')) break; // next error follows
      }

      const info = classify(header.message);
      const file = header.file || currentTex(stack);
      const { kind, ...params } = info;
      const srcLines = source(file);
      let lineNo = header.line ?? ctxLine;
      const srcLine = lineNo && srcLines ? (srcLines[lineNo - 1] ?? null) : null;
      const loc = locate(srcLine, ctx);
      const use = kind === 'missing-file' ? findUsage(srcLines, params.name) : null;
      const range = tokenRange(kind, { ...params, _before: loc.before }, srcLine, loc.col);

      const item = {
        level: 'error', kind, message: header.message, file, line: use ? use.line : lineNo,
        page: page || null, before: loc.before, after: loc.after,
        col: use ? use.col : (range ? range.col : null),
        endCol: use ? use.endCol : (range ? range.endCol : null),
        // where TeX actually stopped (useful when the usage line differs)
        reportedLine: lineNo,
      };
      for (const [k2, v] of Object.entries(params)) if (v !== undefined) item[k2] = v;
      if (use) item.usage = true;
      add(errors, 'e', item);
      if (kind === 'missing-file' && params.name) missingFiles.add(params.name);
      i = iNext - 1;
      continue;
    }

    // ---- page markers "[1" … (only outside braces) ----
    {
      const scrubbed = line.replace(/\{[^}]*\}/g, '');
      const re = /\[(\d+)(?=[\s\]{<.,;:]|$)/g;
      let pm;
      while ((pm = re.exec(scrubbed))) page = parseInt(pm[1], 10) || page;
    }

    // ---- warnings ----
    let wm;
    if ((wm = line.match(/^(Overfull|Underfull) \\[hv]box \(([^)]*)\)(.*)$/))) {
      if (wm[1] === 'Overfull') overfull++; else underfull++;
      const range = wm[3].match(/at lines (\d+)--(\d+)/) || wm[3].match(/at line (\d+)/) || wm[3].match(/detected at line (\d+)/);
      const f = currentTex(stack);
      const a = range ? parseInt(range[1], 10) : null;
      const b = range && range[2] ? parseInt(range[2], 10) : a;
      warnings.push({
        level: 'info', kind: wm[1] === 'Overfull' ? 'overfull' : 'underfull',
        message: `${wm[1]} \\hbox (${wm[2]})${wm[3]}`.trim(),
        file: f, line: a, endLine: b, page: page || null, amount: wm[2].trim(),
      });
    } else if ((wm = line.match(/^Missing character: There is no (.*?) \(U\+([0-9A-Fa-f]+)\) in font (.*)!$/))) {
      const key = `${wm[1]}|${wm[2]}|${wm[3]}`;
      missingChars.set(key, (missingChars.get(key) || 0) + 1);
    } else if ((wm = line.match(/^(?:LaTeX Warning|Package (\S+) Warning|Class (\S+) Warning):\s*(.*)$/))) {
      let message = wm[3];
      const pkg = wm[1] || wm[2] || null;
      let k = i + 1;
      while (k < lines.length && k < i + 8 && /^\s+\S/.test(lines[k]) && !/^(Overfull|Underfull|!|\(|\[|Package|Class|LaTeX Warning|l\.\d|\))/.test(lines[k])) {
        message += ' ' + lines[k].trim();
        k++;
      }
      const info = warnKind(message);
      const lm = message.match(/on input line (\d+)/);
      const f = currentTex(stack);
      const ln = lm ? parseInt(lm[1], 10) : null;
      const srcLines = source(f);
      const srcLine = ln && srcLines ? (srcLines[ln - 1] ?? null) : null;
      const range = tokenRange(info.kind, { name: info.name }, srcLine, 1);
      warnings.push({
        level: 'warning', kind: info.kind, message, pkg, name: info.name,
        file: f, line: ln, page: page || null,
        col: range ? range.col : null, endCol: range ? range.endCol : null,
      });
      i = k - 1;
      continue;
    }

    // ---- file stack ----
    if (!/^\s*[\[<]/.test(line) && !/^l\.\d+/.test(line) && !/^(LaTeX|Package|Class) /.test(line)) {
      trackFiles(stack, line);
    }
  }

  // fold "Emergency stop." / "Fatal error" — they are consequences of the first error
  const real = errors.filter((e) => e.kind !== 'emergency' && e.kind !== 'fatal');
  const finalErrors = mergeUnicodeChars(real.length ? real : errors);

  // summarize "Missing character" floods (typical: Chinese text under pdflatex)
  if (missingChars.size) {
    const total = [...missingChars.values()].reduce((a, b) => a + b, 0);
    const samples = [...missingChars.entries()].slice(0, 3).map(([k]) => {
      const [char, code, font] = k.split('|');
      return { char, code, font };
    });
    warnings.unshift({
      level: 'warning', kind: 'missing-char', count: total, samples,
      message: `Missing character: There is no ${samples[0].char} (U+${samples[0].code}) in font ${samples[0].font}!  ×${total}`,
      file: null, line: null, page: null,
    });
  }

  return {
    errors: finalErrors,
    warnings,
    missingFiles: [...missingFiles],
    badBoxes: { overfull, underfull },
    pages: page,
  };
}

/** pdflatex reports one error per unsupported character; keep one entry per line. */
function mergeUnicodeChars(errors) {
  const out = [];
  const byLine = new Map();
  for (const e of errors) {
    if (e.kind !== 'unicode-char') { out.push(e); continue; }
    const key = `${e.file}:${e.line}`;
    const prev = byLine.get(key);
    if (prev) {
      prev.count = (prev.count || 1) + 1;
      if ((e.endCol || 0) > (prev.endCol || 0)) prev.endCol = e.endCol;
    } else {
      e.count = 1;
      byLine.set(key, e);
      out.push(e);
    }
  }
  for (const e of out) {
    if (e.kind === 'unicode-char' && e.count > 1) {
      e.message = `Unicode character ${e.char} (U+${e.code}) + ${e.count - 1} more on this line are not set up for use with pdflatex`;
    }
  }
  return out;
}

/** Parse BibTeX's .blg for database errors (they never show up in the .log). */
function parseBlg(blgText, opts = {}) {
  const out = { errors: [], warnings: [] };
  const lines = stripAnsi(String(blgText || '')).replace(/\r\n?/g, '\n').split('\n');
  for (const line of lines) {
    let m;
    if ((m = line.match(/^(.*?)---line (\d+) of file (.+)$/))) {
      out.errors.push({
        level: 'error', kind: 'bibtex', message: m[1].trim(),
        file: normalizeFile(m[3].trim(), opts.projectDir), line: parseInt(m[2], 10),
      });
    } else if (/^I couldn't open (?:database|style) file/.test(line)) {
      out.errors.push({ level: 'error', kind: 'bibtex-open', message: line.trim(), file: null, line: null });
    } else if (/^Warning--(.*)$/.test(line)) {
      const msg = line.replace(/^Warning--/, '').trim();
      const fm = msg.match(/^(?:entry type for |I didn't find a database entry for |to sort, need author or key in )["`](.+?)["`]/);
      out.warnings.push({ level: 'warning', kind: 'bibtex', message: msg, file: null, line: null, name: fm ? fm[2] : null });
    }
  }
  return out;
}

module.exports = { parseLog, parseBlg, classify, locate, tokenRange };
