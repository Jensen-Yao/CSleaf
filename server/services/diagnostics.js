'use strict';
/**
 * Static LaTeX rule checker + project-wide analysis (labels, citations,
 * packages, files) and engine inference. Pure functions over file contents so
 * the same code serves the editor squiggles, the Problems panel and the
 * compiler ("latexmk should really use xelatex here").
 */
const fs = require('fs');
const path = require('path');
const { BUILD_ARTIFACTS } = require('../config');
const { parseBibFile } = require('./files');
const { inferEngine } = require('../utils/engine');

const TEXT_EXTS = new Set([
  '.tex', '.sty', '.cls', '.bib', '.cfg', '.def', '.clo', '.fd', '.ltx', '.dtx', '.tikz', '.txt', '.md',
  '.markdown', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.lua', '.py', '.bbx', '.cbx', '.ins', '.bst',
]);
const LINT_EXTS = new Set(['.tex', '.ltx', '.dtx', '.tikz']);
const GRAPHICS_EXTS = ['png', 'jpg', 'jpeg', 'pdf', 'eps', 'svg', 'gif', 'webp', 'bmp'];
const LIST_ENVS = new Set([
  'itemize', 'enumerate', 'description', 'list', 'trivlist', 'inparaitem', 'compactitem', 'compactenum',
  'compactdesc', 'tasks', 'multenum', 'aenumerate', 'asparaenum', 'asparaitem', 'inparaenum',
]);
// \item directly inside one of these is an error in LaTeX
const NO_ITEM_ENVS = new Set([
  'figure', 'figure*', 'table', 'table*', 'tabular', 'tabular*', 'tabularx', 'longtable', 'equation', 'equation*',
  'align', 'align*', 'gather', 'gather*', 'tikzpicture', 'center', 'minipage', 'frame', 'block', 'abstract',
  'sidebar', 'columns', 'multicols', 'titlepage', 'theorem', 'lemma', 'proof', 'definition', 'example',
]);
const TABULAR_ENVS = /^(tabular\*?|tabularx|longtable|xltabular|array|tabularray)$/;
const FLOAT_ENVS = /^(figure|table|algorithm|subfigure|wrapfigure|sidewaystable|sidewaysfigure|wraptable)\*?$/;
const MAX_FILE = 4 * 1024 * 1024;

const PROVIDE = {
  amssymb: ['amsfonts'], mathtools: ['amsmath'], biblatex: ['natbib'], tikz: ['pgf', 'xcolor'], pgfplots: ['tikz', 'pgf'],
  hyperref: ['url'], xcolor: ['color'], ctex: ['xeCJK', 'zhnumber', 'ctexhook'], xeCJK: ['fontspec'],
  caption: [], subcaption: ['caption'], algpseudocode: ['algorithmicx'], algorithmicx: ['algpseudocode'],
  enumitem: [], fontspec: [], graphicx: ['graphics'], eurosym: [], float: [], booktabs: [], multirow: [],
  bm: [], siunitx: [], listings: [], minted: [], cleveref: [], ulem: [], cancel: [], colortbl: ['xcolor'],
  beamer: ['hyperref', 'xcolor', 'translator', 'amsthm', 'pgf', 'enumitem', 'amsfonts', 'amssymb'], acmart: ['amsfonts', 'booktabs', 'natbib', 'hyperref', 'xcolor', 'graphicx'],
  elsarticle: ['natbib', 'graphicx'], tikzposter: ['tikz', 'xcolor'], ctexart: ['ctex'], ctexbook: ['ctex'], ctexbeamer: ['ctex', 'beamer'],
};

// command/environment → package(s) that provide it
const REQUIRES = [
  { re: /\\text\s*\{/g, pkgs: ['amsmath'], cmd: '\\text{}' },
  { re: /\\begin\{(align|align\*|gather|gather\*|flalign|multline|multline\*|aligned|gathered|alignedat|split|cases|subarray)\}/g, pkgs: ['amsmath'], cmd: '数学环境' },
  { re: /\\(dfrac|tfrac|eqref|xrightarrow|overset|underset|substack|operatorname|DeclareMathOperator|lVert|rVert|lvert|rvert)(?![a-zA-Z])/g, pkgs: ['amsmath'], cmd: 'amsmath 命令' },
  { re: /\\(mathbb|mathfrak|square|checkmark|varnothing|leqslant|geqslant|nmid|therefore|because|sqsubseteq|nleq|ngeq|circledR|Bbbk)(?![a-zA-Z])/g, pkgs: ['amsfonts', 'amssymb'], cmd: 'amsfonts 符号' },
  { re: /\\(toprule|midrule|bottomrule)(?![a-zA-Z])/g, pkgs: ['booktabs'], cmd: '\\toprule' },
  { re: /\\(multirow)(?![a-zA-Z])/g, pkgs: ['multirow'], cmd: '\\multirow' },
  { re: /\\bm\s*\{/g, pkgs: ['bm'], cmd: '\\bm{}' },
  { re: /\\boldsymbol\s*\{/g, pkgs: ['amsmath', 'bm'], cmd: '\\boldsymbol' },
  { re: /\\(url|href)(?![a-zA-Z])/g, pkgs: ['hyperref', 'url'], cmd: '超链接命令' },
  { re: /\\(phantomsection|autoref)(?![a-zA-Z])/g, pkgs: ['hyperref'], cmd: '超链接命令' },
  { re: /\\(textcolor|colorbox|definecolor)(?![a-zA-Z])/g, pkgs: ['xcolor', 'color'], cmd: '颜色命令' },
  { re: /\\(rowcolor|cellcolor)(?![a-zA-Z])/g, pkgs: ['colortbl', 'xcolor'], cmd: '表格着色命令' },
  { re: /\\(SI|si|num|unit|qty|ang)\s*\{/g, pkgs: ['siunitx'], cmd: 'siunitx 命令' },
  { re: /\\ce\s*\{/g, pkgs: ['mhchem'], cmd: '\\ce{}' },
  { re: /\\coloneqq/g, pkgs: ['mathtools'], cmd: '\\coloneqq' },
  { re: /\\includegraphics(?![a-zA-Z])/g, pkgs: ['graphicx'], cmd: '\\includegraphics' },
  { re: /\\begin\{(tabularx|xltabular)\}/g, pkgs: ['tabularx'], cmd: '环境' },
  { re: /\\begin\{longtable\}/g, pkgs: ['longtable'], cmd: 'longtable 环境' },
  { re: /\\begin\{algorithm\}/g, pkgs: ['algorithm', 'algorithm2e', 'algorithmicx', 'algpseudocode'], cmd: 'algorithm 环境' },
  { re: /\\begin\{algorithmic\}/g, pkgs: ['algpseudocode', 'algorithmicx', 'algorithmic'], cmd: 'algorithmic 环境' },
  { re: /\\begin\{lstlisting\}/g, pkgs: ['listings'], cmd: 'lstlisting 环境' },
  { re: /\\begin\{minted\}/g, pkgs: ['minted'], cmd: 'minted 环境' },
  { re: /\\begin\{subfigure\}/g, pkgs: ['subcaption', 'subfig'], cmd: 'subfigure 环境' },
  { re: /\\begin\{adjustbox\}/g, pkgs: ['adjustbox'], cmd: 'adjustbox 环境' },
  { re: /\\begin\{spacing\}/g, pkgs: ['setspace'], cmd: 'spacing 环境' },
  { re: /\\captionsetup(?![a-zA-Z])/g, pkgs: ['caption'], cmd: '\\captionsetup' },
  { re: /\\begin\{tikzpicture\}|\\draw(?![a-zA-Z])|\\node(?![a-zA-Z])/g, pkgs: ['tikz', 'pgf', 'tikz-cd'], cmd: 'TikZ 命令' },
  { re: /\\newcolumntype(?![a-zA-Z])/g, pkgs: ['array'], cmd: '\\newcolumntype' },
  { re: /\\begin\{(itemize|enumerate|description)\}\s*\[(?![<>+\-|])/g, pkgs: ['enumitem'], cmd: '列表的可选参数' },
  { re: /\\setlist(?![a-zA-Z])/g, pkgs: ['enumitem'], cmd: '\\setlist' },
  { re: /\\begin\{(figure|table)\*?\}\s*\[[^\]]*\bH\b[^\]]*\]/g, pkgs: ['float'], cmd: '[H] 浮动选项' },
  { re: /\\(citep|citet|citealt|citealp|parencite|textcite|autocite|smartcite)(?![a-zA-Z])/g, pkgs: ['natbib', 'biblatex', 'apacite'], cmd: '作者-年份引用命令' },
  { re: /\\(printbibliography|addbibresource)(?![a-zA-Z])/g, pkgs: ['biblatex'], cmd: 'biblatex 命令' },
  { re: /\\(cref|Cref|labelcref|cpageref)(?![a-zA-Z])/g, pkgs: ['cleveref'], cmd: 'cleveref 命令' },
  { re: /\\(uline|sout|uwave|xout)(?![a-zA-Z])/g, pkgs: ['ulem'], cmd: 'ulem 命令' },
  { re: /\\(cancel|cancelto)(?![a-zA-Z])/g, pkgs: ['cancel'], cmd: '\\cancel' },
  { re: /\\includepdf(?![a-zA-Z])/g, pkgs: ['pdfpages'], cmd: '\\includepdf' },
];

// ---------- helpers ----------
const ext = (p) => path.extname(p).toLowerCase();
const blank = (s) => s.replace(/[^\n]/g, ' ');

function walk(dir, base = '', out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (BUILD_ARTIFACTS.has(path.extname(e.name).toLowerCase())) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), rel, out);
    else {
      let st; try { st = fs.statSync(path.join(dir, e.name)); } catch { continue; }
      out.push({ path: rel, size: st.size, mtime: st.mtimeMs });
    }
  }
  return out;
}

function isArtifactLike(name) {
  return /\.(synctex\.gz|fdb_latexmk)$/.test(name) || BUILD_ARTIFACTS.has(path.extname(name).toLowerCase());
}

/** Same-length copy of the source with comments, \verb bodies and verbatim blocks blanked. */
function maskSource(src) {
  let s = String(src).replace(/\r\n?/g, '\n');
  s = s.replace(/(\\begin\{(verbatim\*?|lstlisting|minted|Verbatim\*?|BVerbatim|LVerbatim|alltt|comment|filecontents\*?)\}[^\n]*\n)([\s\S]*?)(?=\\end\{\2\}|$)/g,
    (m, head, _name, body) => head + blank(body));
  s = s.replace(/(\\verb\*?)([^a-zA-Z\s*{])([^\n]*?)\2/g, (m, head, d, body) => head + d + blank(body) + d);
  s = s.split('\n').map((line) => {
    const m = line.match(/(?:^|[^\\])(?:\\\\)*%/);
    if (!m) return line;
    const idx = m.index + m[0].length - 1;
    return line.slice(0, idx) + blank(line.slice(idx));
  }).join('\n');
  return s;
}

/** Read one balanced {…} group starting at index i (which must point at "{"). */
function readGroup(s, i) {
  if (s[i] !== '{') return [null, i];
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}') { depth--; if (depth === 0) return [s.slice(i + 1, j), j + 1]; }
  }
  return [s.slice(i + 1), s.length];
}

function specColumns(spec) {
  let s = String(spec || '').replace(/\*?\{(\d+)\}\{([^{}]*)\}/g, (m, n, inner) => inner.repeat(parseInt(n, 10) || 1));
  s = s.replace(/(@|!|>|<)\{[^{}]*\}/g, '').replace(/[|\s]+/g, '');
  return (s.match(/[lcrXmpb]/g) || []).length;
}

function analyzeProject(project, { compiler, mainFile } = {}) {
  const files = walk(project.dir);
  const contents = new Map();
  let newest = 0;
  for (const f of files) {
    if (f.mtime > newest) newest = f.mtime;
    if (!TEXT_EXTS.has(ext(f.path)) || f.size > MAX_FILE) continue;
    try { contents.set(f.path, fs.readFileSync(path.join(project.dir, f.path), 'utf8')); } catch { /* unreadable */ }
  }

  const packages = new Set();
  const addProvided = (names) => {
    for (const raw of names) {
      const n = raw.trim().toLowerCase();
      if (!n) continue;
      packages.add(n);
      if (PROVIDE[n]) addProvided(PROVIDE[n]);
    }
  };

  let projectSrc = '';
  let rootSrc = '';
  const labels = new Map();
  const bibKeys = new Set();
  const included = new Set();
  const graphicsPaths = [];
  const customEnvs = new Set();
  let usesBibitems = false;

  for (const [p, raw] of contents) {
    if (!/\.(tex|sty|cls|ltx|dtx)$/i.test(p)) continue;
    const m = maskSource(raw);
    projectSrc += m + '\n';
    if (p === mainFile) rootSrc = raw;
    let x;
    const pkgRe = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
    while ((x = pkgRe.exec(m))) addProvided(x[1].split(','));
    const clsRe = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
    while ((x = clsRe.exec(m))) addProvided(x[1].split(','));
    const labRe = /\\label\{([^}]*)\}/g;
    while ((x = labRe.exec(m))) {
      const key = x[1].trim();
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key).push({ file: p, line: m.slice(0, x.index).split('\n').length });
    }
    const bibRe = /\\bibitem\s*(?:\[[^\]]*\])?\{([^}]*)\}/g;
    while ((x = bibRe.exec(m))) { bibKeys.add(x[1].trim()); usesBibitems = true; }
    const envDefRe = /\\(?:newenvironment|NewDocumentEnvironment|RenewDocumentEnvironment|newlist|lstnewenvironment|declaretheorem)\s*\{?([^}\s,]+)/g;
    while ((x = envDefRe.exec(m))) if (x[1]) customEnvs.add(x[1].trim());
    const inRe = /\\(?:input|include|subfile|subfileinclude)\s*\{([^}]*)\}/g;
    while ((x = inRe.exec(m))) {
      const n = x[1].trim();
      for (const c of [n, `${n}.tex`]) if (contents.has(c)) included.add(c);
    }
    const gpRe = /\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}/g;
    while ((x = gpRe.exec(m))) for (const g of x[1].match(/\{([^}]*)\}/g) || []) graphicsPaths.push(g.slice(1, -1).trim());
  }
  for (const [p, raw] of contents) {
    if (ext(p) !== '.bib') continue;
    for (const e of parseBibFile(raw)) bibKeys.add(e.key);
  }
  const hasBibFile = [...contents.keys()].some((p) => ext(p) === '.bib');

  return {
    files, contents, newest,
    fileSet: new Set(files.map((f) => f.path.toLowerCase())),
    packages, labels, bibKeys, included, graphicsPaths, customEnvs,
    knowsBib: hasBibFile || usesBibitems,
    mainFile,
    compiler,
    engine: inferEngine(compiler, rootSrc, projectSrc),
  };
}

// ---------- the rule checker ----------
function lintFile(a, filePath, raw) {
  const markers = [];
  const masked = maskSource(raw);
  const lines = masked.split('\n');
  const starts = [0];
  for (let i = 0; i < masked.length; i++) if (masked[i] === '\n') starts.push(i + 1);
  const lineOf = (idx) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
  const push = (code, severity, line, col, endLine, endCol, params) =>
    markers.push({ code, severity, line, col, endLine, endCol, params: params || {} });

  // ----- environments -----
  const stack = [];
  const regions = [];
  const envRe = /\\(begin|end)\{([^}]*)\}/g;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let m;
    envRe.lastIndex = 0;
    while ((m = envRe.exec(line))) {
      const name = m[2].trim();
      const col = m.index + 1;
      if (!/^[A-Za-z*]+$/.test(name)) continue;
      if (m[1] === 'begin') { stack.push({ name, line: li + 1, col, idx: starts[li] + m.index }); continue; }
      let k = stack.length - 1;
      while (k >= 0 && stack[k].name !== name) k--;
      if (k < 0) { push('env-stray', 'error', li + 1, col, li + 1, col + m[0].length, { name }); continue; }
      for (let j = stack.length - 1; j > k; j--) {
        const o = stack[j];
        if (o.name === 'document') continue;
        push('env-unclosed', 'error', o.line, o.col, o.line, o.col + (`\\begin{${o.name}}`).length, { name: o.name, endLine: li + 1 });
      }
      regions.push({ name: stack[k].name, start: stack[k].idx + (`\\begin{${stack[k].name}}`).length, end: starts[li] + m.index, startLine: stack[k].line, endLine: li + 1 });
      stack.length = k;
    }
    const itemRe = /\\item(?![a-zA-Z])/g;
    while ((m = itemRe.exec(line))) {
      let ok = false;
      for (let j = stack.length - 1; j >= 0; j--) {
        const n = stack[j].name;
        if (LIST_ENVS.has(n) || /\*$/.test(n) || (a.customEnvs.has(n) && /item|list|enum|desc|task/i.test(n))) { ok = true; break; }
        if (!NO_ITEM_ENVS.has(n) && a.customEnvs.has(n)) continue; // user-defined wrapper environment
        if (NO_ITEM_ENVS.has(n)) break;
      }
      if (!ok) push('item-outside', 'error', li + 1, m.index + 1, li + 1, m.index + 6, {});
    }
  }
  for (const o of stack) {
    if (o.name === 'document') continue;
    push('env-unclosed', 'error', o.line, o.col, o.line, o.col + (`\\begin{${o.name}}`).length, { name: o.name, endLine: null });
  }

  // ----- braces & math delimiters -----
  const braces = [];
  let inMath = null;
  let lr = 0, lrLine = null;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    for (let ci = 0; ci < line.length; ci++) {
      const ch = line[ci];
      if (ch === '\\') {
        const nx = line[ci + 1];
        if (nx === '[' && !inMath) { inMath = { line: li + 1, col: ci + 1, kind: '\\[' }; ci++; continue; }
        if (nx === ']' && inMath && inMath.kind === '\\[') { inMath = null; ci++; continue; }
        if (nx === '(' && !inMath) { inMath = { line: li + 1, col: ci + 1, kind: '\\(' }; ci++; continue; }
        if (nx === ')' && inMath && inMath.kind === '\\(') { inMath = null; ci++; continue; }
        const cm = line.slice(ci + 1).match(/^([a-zA-Z]+)/);
        if (cm) {
          if (cm[1] === 'left') { if (lr === 0) lrLine = li + 1; lr++; }
          else if (cm[1] === 'right') lr--;
          ci += cm[0].length;
          continue;
        }
        ci++; // escaped symbol such as \{ \} \% \$
        continue;
      }
      if (ch === '{') braces.push({ line: li + 1, col: ci + 1 });
      else if (ch === '}') { if (braces.length) braces.pop(); else push('extra-brace', 'error', li + 1, ci + 1, li + 1, ci + 2); }
      else if (ch === '$') {
        if (line[ci + 1] === '$') {
          if (inMath && inMath.kind === '$$') inMath = null;
          else { if (inMath) push('math-unclosed', 'error', inMath.line, inMath.col, inMath.line, inMath.col + 1, { delim: inMath.kind }); inMath = { line: li + 1, col: ci + 1, kind: '$$' }; }
          ci++;
        } else if (inMath && inMath.kind === '$') inMath = null;
        else { if (inMath) push('math-unclosed', 'error', inMath.line, inMath.col, inMath.line, inMath.col + 1, { delim: inMath.kind }); inMath = { line: li + 1, col: ci + 1, kind: '$' }; }
      }
    }
    const blankLine = /^\s*$/.test(line);
    if (blankLine && inMath && inMath.kind !== '$$') { push('math-unclosed', 'error', inMath.line, inMath.col, inMath.line, inMath.col + 1, { delim: inMath.kind }); inMath = null; }
    if (blankLine && lr !== 0) { push('leftright-mismatch', 'warning', lrLine, 1, lrLine, (lines[lrLine - 1] || '').length + 1, { count: lr }); lr = 0; }
  }
  if (inMath) push('math-unclosed', 'error', inMath.line, inMath.col, inMath.line, inMath.col + 2, { delim: inMath.kind });
  if (braces.length) { const b = braces[0]; push('brace-unclosed', 'warning', b.line, b.col, b.line, b.col + 1, { count: braces.length }); }
  if (lr !== 0 && lrLine) push('leftright-mismatch', 'warning', lrLine, 1, lrLine, (lines[lrLine - 1] || '').length + 1, { count: lr });

  // ----- line rules -----
  const isRoot = /\\documentclass/.test(masked);
  let reportedNoBib = false;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const ln = li + 1;
    let m;

    const refRe = /\\(ref|eqref|pageref|autoref|cref|Cref|vref|labelcref)\{([^}]*)\}/g;
    while ((m = refRe.exec(line))) {
      for (const key of m[2].split(',')) {
        const k = key.trim();
        // labels generated by packages (lastpage → LastPage) are always defined
        if (k && k !== 'LastPage' && !k.includes('\\') && !a.labels.has(k)) push('ref-undefined', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1, { key: k });
      }
    }
    const labRe = /\\label\{([^}]*)\}/g;
    while ((m = labRe.exec(line))) {
      const k = m[1].trim();
      if (!k) push('label-empty', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1);
      else if ((a.labels.get(k) || []).length > 1) push('label-duplicate', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1, { key: k });
    }
    const citeRe = /\\[a-zA-Z]*cite[a-zA-Z]*(?![a-zA-Z])(?:\[[^\]]*\]){0,2}\{([^}]*)\}/g;
    while ((m = citeRe.exec(line))) {
      if (!a.knowsBib) {
        if (!reportedNoBib && !/citetitle|citefield/.test(m[0])) { push('no-bibliography', 'info', ln, m.index + 1, ln, m.index + m[0].length + 1); reportedNoBib = true; }
        continue;
      }
      for (const key of m[1].split(',')) {
        const k = key.trim();
        if (k && !k.includes('\\') && !a.bibKeys.has(k)) push('cite-undefined', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1, { key: k });
      }
    }
    const tildeRe = /([A-Za-z0-9)\]}]) +\\(ref|eqref|autoref|cite|citep|citet|cref|Cref)\{/g;
    while ((m = tildeRe.exec(line))) {
      const bs = m[0].indexOf('\\');
      push('tilde-ref', 'hint', ln, m.index + 2, ln, m.index + 1 + bs);
    }
    const pctRe = /(\d)%(?=[^\sA-Za-z])/g;
    while ((m = pctRe.exec(line))) push('percent-unescaped', 'hint', ln, m.index + 2, ln, m.index + 3);
    const oldFontRe = /\\(bf|it|rm|tt|sf|sc|sl)(?![a-zA-Z])/g;
    while ((m = oldFontRe.exec(line))) push('old-font-cmd', 'hint', ln, m.index + 1, ln, m.index + m[0].length + 1, { cmd: m[1] });
    const overRe = /\\(over|atop|above)(?![a-zA-Z])/g;
    while ((m = overRe.exec(line))) push('over-cmd', 'hint', ln, m.index + 1, ln, m.index + m[0].length + 1);
    if (/\$\$/.test(line)) push('double-dollar', 'hint', ln, 1, ln, line.length + 1);
    const footRe = /\\caption\{[^}]*\\footnote/g;
    if (footRe.test(line)) push('footnote-in-caption', 'warning', ln, 1, ln, line.length + 1);

    const gfxRe = /\\includegraphics\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
    while ((m = gfxRe.exec(line))) {
      const name = m[1].trim();
      if (!name || /[\\#]/.test(name)) continue;
      if (/^[A-Za-z]:[\\/]|^\//.test(name)) { push('graphics-abs-path', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1, { name }); continue; }
      const bases = [...a.graphicsPaths, ''].map((p) => (p ? `${p.replace(/\/$/, '')}/` : ''));
      const found = bases.some((b) => [name, ...GRAPHICS_EXTS.map((e) => `${name}.${e}`)].some((c) => a.fileSet.has((b + c).toLowerCase())));
      if (!found) push('graphics-missing', 'error', ln, m.index + 1, ln, m.index + m[0].length + 1, { name });
    }
    const inRe = /\\(?:input|include|subfile|subfileinclude)\s*\{([^}]*)\}/g;
    while ((m = inRe.exec(line))) {
      const name = m[1].trim();
      if (!name || /[\\#]/.test(name)) continue;
      if (![name, `${name}.tex`].some((c) => a.fileSet.has(c.toLowerCase()))) push('input-missing', 'error', ln, m.index + 1, ln, m.index + m[0].length + 1, { name });
    }
    const bibRe = /\\bibliography\{([^}]*)\}/g;
    while ((m = bibRe.exec(line))) {
      for (const n of m[1].split(',')) {
        const k = n.trim();
        if (k && !a.fileSet.has(`${k}.bib`.toLowerCase())) push('bib-missing', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1, { name: k });
      }
    }
    const abrRe = /\\addbibresource\{([^}]*)\}/g;
    while ((m = abrRe.exec(line))) {
      const k = m[1].trim();
      if (k && ![k, `${k}.bib`].some((c) => a.fileSet.has(c.toLowerCase()))) push('bib-missing', 'warning', ln, m.index + 1, ln, m.index + m[0].length + 1, { name: k });
    }
  }

  // ----- tabular column counts -----
  for (const r of regions) {
    if (!TABULAR_ENVS.test(r.name)) continue;
    let i = r.start;
    while (i < masked.length && /\s/.test(masked[i])) i++;
    let [g1, next] = readGroup(masked, i);
    let spec = g1;
    if (/^(tabular\*|tabularx|xltabular)$/.test(r.name)) { let j = next; while (j < masked.length && /\s/.test(masked[j])) j++; [spec, next] = readGroup(masked, j); }
    const cols = specColumns(spec);
    if (!cols || g1 == null) continue;
    const body = masked.slice(next, r.end);
    let depth = 0, rowStart = 0, rowNo = 0;
    const checkRow = (text, startIdx) => {
      const t = text.trim();
      rowNo++;
      if (!t) return;
      if (/^(?:\\(?:hline|cline\{[^}]*\}|toprule|midrule|bottomrule|endfirsthead|endhead|endfoot|endlastfoot|caption(?:\[[^\]]*\])?\{[^}]*\}|label\{[^}]*\}|noalign\{[^}]*\}|addlinespace(?:\[[^\]]*\])?|rowcolor\{[^}]*\}|arrayrulecolor\{[^}]*\}|input\{[^}]*\}|strut)\s*)+$/.test(t)) return;
      const plain = text.replace(/\\multicolumn\s*\{(\d+)\}/g, (mm, n) => '&'.repeat(Math.max((parseInt(n, 10) || 1) - 1, 0)));
      let d = 0, amps = 0;
      for (const ch of plain) { if (ch === '{') d++; else if (ch === '}') d--; else if (ch === '&' && d === 0) amps++; }
      const cells = amps + 1;
      if (cells !== cols) {
        const ln = lineOf(next + startIdx);
        push('tabular-columns', 'warning', ln, 1, ln, (lines[ln - 1] || '').length + 1, { row: rowNo, cells, cols });
      }
    };
    for (let k = 0; k < body.length - 1; k++) {
      const ch = body[k];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '\\' && body[k + 1] === '\\' && depth === 0) { checkRow(body.slice(rowStart, k), rowStart); rowStart = k + 2; k++; }
    }
    checkRow(body.slice(rowStart), rowStart);
  }

  // ----- \label must come after \caption inside floats -----
  for (const r of regions) {
    if (!FLOAT_ENVS.test(r.name)) continue;
    const body = masked.slice(r.start, r.end);
    const li = body.search(/\\label\{/);
    const ci = body.search(/\\caption\{|\\captionof\{|\\subcaption\{/);
    if (li !== -1 && ci !== -1 && li < ci) {
      const ln = lineOf(r.start + li);
      push('label-before-caption', 'warning', ln, 1, ln, (lines[ln - 1] || '').length + 1);
    }
  }

  // ----- command → required package -----
  if (/\.(tex|ltx|dtx|tikz)$/i.test(filePath)) {
    for (const rule of REQUIRES) {
      rule.re.lastIndex = 0;
      const m = rule.re.exec(masked);
      if (!m) continue;
      if (rule.pkgs.some((p) => a.packages.has(p.toLowerCase()))) continue;
      const ln = lineOf(m.index);
      push('pkg-missing', 'warning', ln, m.index - starts[ln - 1] + 1, ln, m.index - starts[ln - 1] + m[0].length + 1, { pkg: rule.pkgs[0], cmd: rule.cmd });
    }
  }

  // ----- document structure -----
  if (isRoot) {
    const all = [...masked.matchAll(/\\documentclass/g)];
    if (all.length > 1) { const ln = lineOf(all[1].index); push('documentclass-duplicate', 'error', ln, all[1].index - starts[ln - 1] + 1, ln, all[1].index - starts[ln - 1] + 15); }
    const begin = masked.indexOf('\\begin{document}');
    if (begin === -1) push('no-document-begin', 'error', 1, 1, 1, 2);
    else {
      const upRe = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^}]*\}/g;
      upRe.lastIndex = begin;
      let m;
      while ((m = upRe.exec(masked))) {
        const ln = lineOf(m.index);
        push('usepackage-after-begin', 'error', ln, m.index - starts[ln - 1] + 1, ln, m.index - starts[ln - 1] + m[0].length + 1);
      }
    }
    const end = masked.lastIndexOf('\\end{document}');
    if (end !== -1 && masked.slice(end + '\\end{document}'.length).trim()) {
      const idx = end + '\\end{document}'.length + masked.slice(end + '\\end{document}'.length).search(/\S/);
      push('content-after-end', 'info', lineOf(idx), 1, lineOf(idx), (lines[lineOf(idx) - 1] || '').length + 1);
    }
  }
  if (a.mainFile && filePath === a.mainFile && !isRoot) push('no-documentclass', 'error', 1, 1, 1, 2);
  if (a.mainFile && filePath !== a.mainFile && isRoot && a.included.has(filePath)) {
    const idx = masked.indexOf('\\documentclass');
    push('documentclass-in-include', 'error', lineOf(idx), idx - starts[lineOf(idx) - 1] + 1, lineOf(idx), idx - starts[lineOf(idx) - 1] + 15);
  }

  // ----- Chinese text under pdflatex -----
  if (a.engine === 'pdflatex') {
    const cjkPackages = ['ctex', 'xeCJK'.toLowerCase(), 'cjk', 'cjkutf8', 'zhfont', 'cjk-ko', 'cjk-jp', 'cjk-tc', 'cjk-sc'];
    const exempt = [...a.packages].some((p) => cjkPackages.includes(p));
    if (!exempt) {
      for (let li = 0; li < lines.length; li++) {
        const m = lines[li].match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/);
        if (m) { push('cjk-pdflatex', 'warning', li + 1, m.index + 1, li + 1, m.index + 2, {}); break; }
      }
    }
  }

  markers.sort((x, y) => x.line - y.line || x.col - y.col);
  return markers;
}

function lintProject(project, analysis) {
  const out = {};
  for (const [p, raw] of analysis.contents) {
    if (!LINT_EXTS.has(ext(p))) continue;
    try { out[p] = lintFile(analysis, p, raw); } catch (e) { out[p] = [{ code: 'lint-failed', severity: 'warning', line: 1, col: 1, endLine: 1, endCol: 2, params: { message: e.message } }]; }
  }
  return out;
}

// ---------- project-wide text search ----------
function searchProject(project, { q, regex, caseSensitive, wholeWord, filePattern } = {}) {
  const results = [];
  if (!q) return results;
  let re;
  try {
    const src = regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    re = new RegExp(wholeWord ? `\\b(?:${src})\\b` : src, caseSensitive ? 'g' : 'gi');
  } catch (e) { throw new Error(`Invalid pattern: ${e.message}`); }
  const fileRe = filePattern ? new RegExp(filePattern, 'i') : null;
  const files = walk(project.dir);
  for (const f of files) {
    if (!TEXT_EXTS.has(ext(f.path)) || f.size > MAX_FILE) continue;
    if (fileRe && !fileRe.test(f.path)) continue;
    let text;
    try { text = fs.readFileSync(path.join(project.dir, f.path), 'utf8'); } catch { continue; }
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length && results.length < 500; i++) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(lines[i])) && results.length < 500) {
        const start = Math.max(0, m.index - 40);
        results.push({
          path: f.path, line: i + 1, col: m.index + 1, length: m[0].length,
          preview: (start > 0 ? '…' : '') + lines[i].slice(start, m.index + m[0].length + 60).trim(),
          range: [m.index - start, m.index - start + m[0].length],
        });
        if (m[0].length === 0) re.lastIndex++;
      }
    }
  }
  return results;
}

module.exports = {
  TEXT_EXTS, LINT_EXTS, GRAPHICS_EXTS, walk, maskSource, inferEngine,
  analyzeProject, lintFile, lintProject, searchProject, isArtifactLike,
};
