/* CSleaf interactive demo — a faithful, self-contained simulation of the app.
   Everything here runs in the page: nothing is compiled, fetched or sent anywhere. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ico = (n, cls = 'i') => `<svg class="${cls}"><use href="#${n}"/></svg>`;

  /* ================================================================
     State
     ================================================================ */
  const ORIGINAL = String.raw`\documentclass[11pt]{article}
\usepackage{amsmath, amssymb}
\usepackage{graphicx, booktabs}
\usepackage[numbers]{natbib}
\usepackage{tikz}

\title{\bfseries LeafNet: Leaf Image Classification}
\author{Jane Doe \and John Smith}

\begin{document}
\maketitle

\begin{abstract}
We present \textbf{LeafNet}, a compact classifier for
leaf images, with a lightweight attention head.
\end{abstract}

\section{Introduction}
Local-first tools keep your data on your machine.
Following residual learning~\citep{he2016}, the backbone
interleaves convolutional blocks with skip connections,
and self-attention~\citep{vaswani2017} aggregates context.

\section{Method}
Given an input $x$, LeafNet predicts $p(y \mid x)$:
\begin{equation}
  p(y \mid x) = \operatorname{softmax}(W z + b).
\end{equation}

\section{Experiments}
Table~\ref{tab:results} reports accuracy on LeafBench-44.`.split('\n');
  // 0-based line indexes into ORIGINAL (count them again if the text above changes).
  // The Introduction is four source lines; p2 is the last of them, the one with the second
  // citation — the line the demo breaks and fixes.
  const L = { abstract: 13, secIntro: 17, p1: 18, citeA: 19, citeB: 20, p2: 21, secMethod: 23, p3: 24, secExp: 29, p4: 30 };
  const ADDED = ' It runs entirely offline.';          // typed at the end of the Introduction, chapter 1
  const GUEST_ADD = ' (see Table 1)';                  // what the collaborator adds to the first line, chapter 4

  const S = {
    lines: ORIGINAL.slice(), cur: L.p2, broken: false, dirty: false,
    problems: [], compiling: false, sharing: false, guestIn: false,
    time: '1.2s', view: 'code', hist: null,
  };

  /* ================================================================
     Syntax colouring
     ================================================================ */
  const TOKEN = /(%.*)|(\\[a-zA-Z@]+\*?)|(\$[^$]*\$)|([{}[\]])|(&)|(~)/g;
  const ARG_CMD = /^\\(citep|citet|cite|citepp|ref|label|eqref|usepackage|textbf|textit)\b/;
  function tex(text) {
    let out = '', last = 0, m, inArg = false, depth = 0;
    while ((m = TOKEN.exec(text))) {
      const plain = text.slice(last, m.index);
      out += plain ? (inArg ? `<span class="tok-a">${esc(plain)}</span>` : esc(plain)) : '';
      const s = m[0];
      if (m[1]) out += `<span class="tok-c">${esc(s)}</span>`;
      else if (m[2]) { out += `<span class="tok-k">${esc(s)}</span>`; inArg = ARG_CMD.test(s); depth = 0; }
      else if (m[3]) out += `<span class="tok-m">${esc(s)}</span>`;
      else if (m[4]) { if (s === '{') depth++; else if (s === '}') { depth--; if (depth <= 0) inArg = false; } out += `<span class="tok-b">${esc(s)}</span>`; }
      else out += `<span class="tok-x">${esc(s)}</span>`;
      last = m.index + s.length;
    }
    const rest = text.slice(last);
    out += rest ? (inArg ? `<span class="tok-a">${esc(rest)}</span>` : esc(rest)) : '';
    return out;
  }

  /* ================================================================
     Editor
     ================================================================ */
  const code = $('#code');
  let caret = -1;                 // line showing the text caret, -1 = none
  let mark = null;                // { line, text } — the underlined token

  function renderCode() {
    code.innerHTML = S.lines.map((t, i) => {
      let body = tex(t);
      if (mark && i === mark.line) body = underline(body, t);
      if (i === caret) body += '<span class="caret"></span>';
      return `<div class="ln${i === S.cur ? ' cur' : ''}" data-l="${i}"><span class="g${mark && mark.line === i ? ' bulb' : ''}" data-g="${i}">${mark && mark.line === i ? '💡' : ''}</span><span class="no">${i + 1}</span><span class="tx">${body}</span></div>`;
    }).join('');
    $('#st-ln').textContent = S.cur + 1;
    const words = S.lines.join(' ').match(/[A-Za-z0-9']+|[\u4e00-\u9fff]/g);
    $('#st-words').textContent = words ? words.length : 0;
  }
  /* Wrap the characters [from, to) of a line's plain text in the underline span, across token spans. */
  function underline(html, text) {
    const from = text.indexOf(mark.text); if (from < 0) return html;
    const to = from + mark.text.length;
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const out = []; let pos = 0;
    for (const n of [...tmp.childNodes]) {
      const s = n.textContent, a = pos, b = pos + s.length; pos = b;
      if (b <= from || a >= to) { out.push(n.outerHTML); continue; }
      const cls = n.nodeType === 3 ? '' : ` class="${n.className}"`;
      const lead = s.slice(0, Math.max(0, from - a)), hit = s.slice(Math.max(0, from - a), Math.min(s.length, to - a)), tail = s.slice(Math.max(0, to - a));
      if (lead) out.push(cls ? `<span${cls}>${esc(lead)}</span>` : esc(lead));
      if (hit) out.push(`<span class="sq" data-sq="1">${esc(hit)}</span>`);
      if (tail) out.push(cls ? `<span${cls}>${esc(tail)}</span>` : esc(tail));
    }
    return out.join('');
  }
  function showCaret(i) { caret = i; S.cur = i; renderCode(); scrollLine(i); }
  // Scroll inside one box only. `scrollIntoView` would also scroll every ancestor — including the
  // host page, when the demo is embedded in the landing page — and yank the visitor's position.
  function scrollWithin(box, el, where) {
    if (!box || !el) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    let delta = 0;
    if (where === 'center') delta = r.top - b.top - (b.height - r.height) / 2;
    else if (where === 'nearest') { if (r.top < b.top) delta = r.top - b.top - 24; else if (r.bottom > b.bottom) delta = r.bottom - b.bottom + 24; else return; }
    else delta = r.top - b.top;
    box.scrollBy({ top: delta, behavior: 'smooth' });
  }
  function scrollLine(i, where = 'nearest') { scrollWithin(code, code.children[i], where); }
  function flashLine(i) { const r = code.children[i]; if (!r) return; r.classList.add('hl'); setTimeout(() => r.classList.remove('hl'), 1500); }
  function setDirty(v) { S.dirty = v; $('#ftab').classList.toggle('dirty', v); $('#tree-main').classList.toggle('dirty', v); }

  async function type(i, text, ms = 28) {
    showCaret(i);
    for (let k = 0; k < text.length; k++) { S.lines[i] += text[k]; renderCode(); if (k % 2) await sleep(ms); }
  }

  /* ================================================================
     Problems
     ================================================================ */
  const BAD = { msg: 'Undefined control sequence.', zh: 'LaTeX 不认识这个命令。常见原因：拼写错误、没有载入提供该命令的宏包。', line: L.p2 + 1, src: 'compile(compile:undefined-cs)' };
  const OVER = { msg: 'Overfull \\hbox (3.2pt too wide) in paragraph', zh: '这一行内容略微超出了页边距。', line: L.p1 + 1, info: true, src: 'compile(compile:overfull)' };
  function setProblems(list, open = list.length > 0) {
    S.problems = list;
    $('#problems').classList.toggle('open', open && list.length > 0);
    const n = list.length;
    const dot = $('#issues'); dot.textContent = n || '0'; dot.classList.toggle('warn', n > 0); dot.classList.toggle('ok', false); dot.title = `问题 ${n}`;
    $('#st-issues').innerHTML = n ? `<span class="warn">⚠ ${n}</span>` : '<span class="ok">✓</span>';
    $('#p-count').textContent = n;
    $('#pr-list').innerHTML = n ? list.map((p, i) => `<div class="pr${p.info ? ' info' : ''}" data-i="${i}"><span class="ic">${p.info ? '–' : '⊗'}</span><span><span class="m">${esc(p.msg)}</span><br><span class="z">${esc(p.zh)}</span></span><span class="l">main.tex:${p.line}</span></div>`).join('')
      : '<div class="pr none"><span class="ic">✓</span><span>没有错误和警告（规则检查与编译均已通过）</span></div>';
  }
  $('#pr-list').addEventListener('click', (e) => {
    const row = e.target.closest('.pr[data-i]'); if (!row) return;
    const p = S.problems[+row.dataset.i]; showFiles(); showCaret(p.line - 1); flashLine(p.line - 1);
  });

  /* ================================================================
     PDF
     ================================================================ */
  const paper = $('#paper');
  const FIGURE = `<svg viewBox="0 0 190 36" font-family="Helvetica, Arial, sans-serif" font-size="6"><defs><marker id="ar" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0 6 3 0 6z" fill="#333"/></marker></defs><g stroke-width=".7"><rect x="1" y="10" width="30" height="15" rx="2" fill="#eef6f1" stroke="#0e9f6e"/><rect x="41" y="10" width="30" height="15" rx="2" fill="#eef4fb" stroke="#3b6fd4"/><rect x="81" y="10" width="30" height="15" rx="2" fill="#fdf1e6" stroke="#d97a1a"/><rect x="121" y="10" width="30" height="15" rx="2" fill="#f3edfb" stroke="#7a4fd1"/><rect x="161" y="10" width="28" height="15" rx="2" fill="#fdecec" stroke="#d43a3a"/></g><g fill="#222" text-anchor="middle"><text x="16" y="19.5">Leaf images</text><text x="56" y="19.5">Augment</text><text x="96" y="19.5">CNN</text><text x="136" y="19.5">Attention</text><text x="175" y="19.5">Species</text></g><g stroke="#333" stroke-width=".6" marker-end="url(#ar)"><path d="M31 17.5h8"/><path d="M71 17.5h8"/><path d="M111 17.5h8"/><path d="M151 17.5h8"/></g><path d="M175 25c-10 9-150 9-159-8" fill="none" stroke="#333" stroke-width=".6" stroke-dasharray="2 1.4" marker-end="url(#ar)"/><text x="95" y="35" text-anchor="middle" font-size="5" fill="#444">self-training</text></svg>`;
  /** Source lines [a, b] as the prose they typeset: citations dropped (they are put back as [n]), commands and braces removed. */
  function pdfText(a, b = a) { return S.lines.slice(a, b + 1).join(' ').replace(/~?\\citepp?\{[^}]*\}/g, '').replace(/\\/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim(); }
  function renderPdf(flash = false) {
    const cite = S.broken ? '<b style="color:#b91c1c">[?]</b>' : '<b>[3]</b>';
    // the Introduction paragraph is four source lines: the first citation resolves, the second is the one that breaks
    const intro = `${esc(pdfText(L.p1, L.citeB))} <b>[2]</b> ${esc(pdfText(L.p2))}`;
    paper.innerHTML = `
      <h1>LeafNet: A Demonstration Paper Compiled Inside CSleaf</h1>
      <div class="au">Jane Doe, John Smith<br>School of Computer Science, Example University</div>
      <div class="ab"><b>Abstract</b><br>We present <i>LeafNet</i>, a compact classifier for leaf images with a lightweight attention head.</div>
      <h2 data-l="${L.secIntro}">1&nbsp;&nbsp;Introduction</h2>
      <p data-l="${L.p1}">Local-first tools keep your data on your machine and your workflow fast. CSleaf follows this philosophy for academic writing: the editor, the compiler and the PDF live on your computer, while the interface stays as familiar as Overleaf’s.</p>
      <p data-l="${L.p2}">${intro} ${cite}</p>
      <div class="fig">${FIGURE}</div>
      <div class="cap"><b>Figure 1:</b> The <i>LeafNet</i> pipeline, drawn natively with TikZ.</div>
      <h2 data-l="${L.secMethod}">2&nbsp;&nbsp;Method</h2>
      <p data-l="${L.p3}">Given an input image <i>x</i>, <i>LeafNet</i> learns a representation <i>z</i> and predicts</p>
      <div class="eq" data-l="${L.secExp}"><i>p</i>(<i>y</i> | <i>x</i>) = softmax(<i>W z</i> + <i>b</i>).</div>
      <h2 data-l="${L.secExp}">3&nbsp;&nbsp;Experiments</h2>
      <p data-l="${L.p4}">Table 1 reports accuracy on the fictional LeafBench-44 test split.</p>
      <div class="pgn">1</div>`;
    if (flash) { paper.classList.remove('flash'); void paper.offsetWidth; paper.classList.add('flash'); }
  }
  function pdfHighlight(line) {
    $$('[data-l]', paper).forEach((el) => el.classList.toggle('hl', +el.dataset.l === line));
    const el = $(`[data-l="${line}"]`, paper); if (el) scrollWithin($('#pv'), el, 'center');
  }
  $('#pg').textContent = '1';
  paper.addEventListener('click', (e) => {
    const el = e.target.closest('[data-l]'); if (!el) return;
    const line = +el.dataset.l; showCaret(line); flashLine(line); pdfHighlight(line); emit('pdf');
  });

  /* ================================================================
     Compile
     ================================================================ */
  function setTime(t, skipped = false) {
    S.time = t; const el = $('#st-time'); el.textContent = t; el.classList.toggle('skip', skipped);
    el.title = skipped ? '源文件自上次编译后没有变化，已跳过编译。' : `编译耗时 ${t}`;
    $('#p-time').textContent = skipped ? '1ms' : t;
  }
  function setCompiling(on, label = '编译中…', remote = false) {
    S.compiling = on;
    $('#c-ico').style.display = on ? 'none' : '';
    $('#c-txt').textContent = on ? label : '编译';
    if (on) $('#c-txt').insertAdjacentHTML('beforebegin', '<span class="spin" id="c-spin"></span>'); else { const s = $('#c-spin'); if (s) s.remove(); }
    $('#st-collab').hidden = !remote;
  }
  function finishCompile(ms) {
    setCompiling(false);
    const t = ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
    setTime(t); renderPdf(true); toast('编译成功');
  }
  async function compile(opts = {}) {
    emit('compile');
    if (S.compiling) return;
    if (!S.dirty && !opts.force) { setTime('已是最新', true); toast('源文件没有变化，已跳过编译', 'info'); return; }
    setCompiling(true, opts.remote ? '编译中…' : '编译中…', !!opts.remote); setDirty(false);
    await sleep(1150);
    finishCompile(1080 + Math.round(Math.random() * 260));
  }
  $('#b-compile').addEventListener('click', () => compile());

  /* ================================================================
     Toasts
     ================================================================ */
  function toast(msg, kind = 'ok') {
    const el = document.createElement('div'); el.className = 'toast' + (kind === 'info' ? ' info' : '');
    el.innerHTML = `<i>${kind === 'info' ? 'ℹ' : '✓'}</i>${esc(msg)}`;
    $('#toasts').appendChild(el);
    setTimeout(() => el.classList.add('bye'), 2400); setTimeout(() => el.remove(), 2800);
  }

  /* ================================================================
     Diagnostics: hover card and quick fix
     ================================================================ */
  let pop = null;
  function popover(html, x, y, cls) {
    hidePop();
    pop = document.createElement('div'); pop.className = `pop ${cls}`; pop.innerHTML = html;
    $('#stage').appendChild(pop);
    const w = cls === 'card' ? 356 : 212;
    pop.style.left = `${Math.max(8, Math.min(x, 1120 - w - 12))}px`; pop.style.top = `${Math.max(44, y)}px`;
    requestAnimationFrame(() => pop.classList.add('show'));
    return pop;
  }
  function hidePop() { if (pop) { pop.remove(); pop = null; } }
  function stagePos(el, dx = 0, dy = 0) {
    const r = el.getBoundingClientRect(), st = $('#stage').getBoundingClientRect(), sc = st.width / 1120;
    return { x: (r.left - st.left) / sc + dx, y: (r.bottom - st.top) / sc + dy, right: (r.right - st.left) / sc + dx };
  }
  function showCard(line) {
    const sq = $(`.ln[data-l="${line}"] .sq`); if (!sq) return;
    const p = stagePos(sq, 0, 8);
    popover(`<div class="raw">${esc(BAD.msg)}</div><div class="idea"><b>💡</b><span>${esc(BAD.zh)}</span></div><div class="src">${esc(BAD.src)}</div><div class="rule"><span style="color:#8b98a5">规则检查也会标记它：</span><span class="src" style="margin:0">compile(compile:undefined-cs)</span></div>`, p.x, p.y, 'card');
  }
  function showMenu(line) {
    const g = $(`.ln[data-l="${line}"] .g.bulb`); if (!g) return;
    const p = stagePos(g, 6, 2);
    const m = popover(`<button class="mi" data-f="cite">${ico('i-check')}改为 <code>\citep</code><small>快速修复</small></button><button class="mi" data-f="pkg">${ico('i-package')}载入 natbib 宏包</button>`, p.right, p.y, 'menu');
    $$('.mi', m).forEach((b, i, all) => { if (i === 0) b.classList.add('hot'); b.addEventListener('click', () => { all.forEach((x) => x.classList.remove('hot')); b.classList.add('hot'); setTimeout(() => { hidePop(); applyFix(b.dataset.f); }, 160); }); });
  }
  function applyFix(kind) {
    const i = L.p2; S.lines[i] = S.lines[i].replace('\\citepp{', '\\citep{');
    S.broken = false; mark = null; caret = i; S.cur = i; renderCode(); setDirty(true);
    setProblems(S.problems.filter((p) => p !== BAD));
    toast(kind === 'cite' ? '已修复：\\citepp → \\citep' : '已在导言区添加 \\usepackage{natbib}');
    emit('fix');
  }
  // the PDF only shows the fix once the project is compiled again: that is the next step
  function breakCite() {
    const i = L.p2; S.lines[i] = S.lines[i].replace('\\citep{vaswani2017}', '\\citepp{vaswani2017}');
    S.broken = true; mark = { line: i, text: '\\citepp' }; caret = -1; S.cur = i;
    renderCode(); renderPdf(); setProblems([BAD, OVER]); setDirty(false);
  }
  code.addEventListener('click', (e) => {
    const sq = e.target.closest('.sq');
    if (sq) { showCard(+sq.closest('.ln').dataset.l); emit('sq'); return; }
    const bulb = e.target.closest('.g.bulb');
    if (bulb) { if (pop && pop.classList.contains('menu')) hidePop(); else showMenu(+bulb.dataset.g); emit('bulb'); return; }
    hidePop();
    const row = e.target.closest('.ln'); if (!row) return;
    const i = +row.dataset.l; showCaret(i); pdfHighlight(i); emit('line', i);
  });
  code.addEventListener('mouseover', (e) => {
    const sq = e.target.closest('.sq');
    // hovering the underline is enough to explain the error; a popover that is already open stays
    if (sq && !pop) { showCard(+sq.closest('.ln').dataset.l); emit('sq'); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { hidePop(); $('#share').classList.remove('show'); } });

  /* ================================================================
     Collaboration
     ================================================================ */
  function drawQr() {
    let seed = 20241127; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const eye = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#111"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#111"/>`;
    let cells = '';
    for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) {
      if ((x < 8 && y < 8) || (x > 20 && y < 8) || (x < 8 && y > 20)) continue;
      if (rnd() < 0.46) cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="#111"/>`;
    }
    $('#qr').innerHTML = cells + eye(0, 0) + eye(22, 0) + eye(0, 22);
  }
  function setShareBadge(on) {
    $('#share-badge').hidden = !on;
    $('#share-badge').textContent = $('#perm .on').dataset.p === 'edit' ? '协作中' : '只读协作';
    $('#share-badge').classList.toggle('ro', $('#perm .on').dataset.p === 'view');
  }
  $('#b-share').addEventListener('click', () => {
    const open = $('#share').classList.toggle('show');
    if (open) { S.sharing = true; setShareBadge(true); emit('share'); }
  });
  $('#b-copy').addEventListener('click', () => toast('链接已复制'));
  $$('#perm button').forEach((b) => b.addEventListener('click', () => {
    $$('#perm button').forEach((x) => x.classList.toggle('on', x === b)); setShareBadge(!$('#share-badge').hidden);
    toast(b.dataset.p === 'edit' ? '协作者可以编辑' : '协作者只能查看', 'info'); emit('perm');
  }));
  async function guestJoins() {
    $('#share').classList.remove('show');
    await sleep(350);
    $('#guest-av').classList.add('in'); S.guestIn = true;
    await sleep(450);
    const row = code.children[L.p1], p = stagePos(row, -6, 2);
    const cur = document.createElement('div'); cur.className = 'rcur'; cur.dataset.n = 'Zhang';
    cur.style.left = `${p.right}px`; cur.style.top = `${p.y}px`; $('#stage').appendChild(cur);
    await sleep(700); cur.classList.add('typing'); cur.dataset.t = 'typing…';
    await sleep(500); cur.classList.remove('typing');
    await type(L.p1, GUEST_ADD, 60); cur.remove();
    setDirty(true); toast('Zhang 编辑了 main.tex', 'info');
  }

  /* ================================================================
     History and diff
     ================================================================ */
  const HIST = [
    { id: 'h3', t: '14:02', why: '编译前自动快照', ok: true },
    { id: 'h2', t: '13:58', why: '编译前自动快照', ok: false },
    { id: 'h1', t: '13:40', why: '手动快照', ok: true },
  ];
  const version = (id) => {
    const lines = ORIGINAL.slice();
    if (id === 'h3') lines[L.p2] += ADDED;
    if (id === 'h2') { lines[L.p2] = lines[L.p2].replace('\\citep{vaswani2017}', '\\citepp{vaswani2017}'); lines[L.p2] += ADDED; }
    return lines;
  };
  function showFiles() { S.view = 'code'; $('#pane-files').hidden = false; $('#pane-history').hidden = true; $('#diff').hidden = true; code.hidden = false; $$('#side-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'files')); }
  function renderHistory(sel) {
    S.view = 'history';
    $('#pane-files').hidden = true; $('#pane-history').hidden = false;
    $$('#side-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'history'));
    $('#pane-history').innerHTML = '<div class="hist-h">版本历史 · 3 个快照</div>' + HIST.map((h) => `<button class="hist-item${sel.includes(h.id) ? ' sel' : ''}" data-h="${h.id}"><span class="t">${h.t}</span><span class="m">${h.why}</span><span class="b ${h.ok ? 'ok' : 'bad'}">${h.ok ? '成功' : '失败'}</span></button>`).join('');
    $$('.hist-item').forEach((b) => b.addEventListener('click', () => { openDiff(b.dataset.h === sel[0] ? sel[1] : b.dataset.h, sel[0]); emit('hist'); }));
  }
  function openDiff(older, newer) {
    S.hist = [older, newer]; S.view = 'diff';
    const a = version(older), b = version(newer);
    const hi = HIST.find((h) => h.id === older), hn = HIST.find((h) => h.id === newer);
    const rows = [];
    for (let i = L.secIntro; i <= L.p2; i++) {
      if (a[i] === b[i]) rows.push(`<div class="dl ctx"><span class="no">${i + 1}</span><span class="tx">${tex(a[i])}</span></div>`);
      else { rows.push(`<div class="dl del"><span class="no">${i + 1}</span><span class="tx">${tex(a[i])}</span></div><div class="dl add"><span class="no">${i + 1}</span><span class="tx">${tex(b[i])}</span></div>`); }
    }
    $('#diff').innerHTML = `<div class="diff-head"><b>${hi.t}</b><span class="arr">→</span><b>${hn.t}</b><span>· 1 处改动</span><button class="restore" id="b-restore">${ico('i-history')}恢复到 ${hn.t}</button></div><div class="dl-head"><span class="no"></span><span class="tx">main.tex</span></div>${rows.join('')}`;
    code.hidden = true; $('#diff').hidden = false;
    renderHistory([older, newer]);
    $('#b-restore').addEventListener('click', () => restore(newer));
  }
  function restore(id) {
    const h = HIST.find((x) => x.id === id);
    S.lines = version(id); S.broken = id === 'h2'; mark = S.broken ? { line: L.p2, text: '\\citepp' } : null;
    caret = -1; S.cur = L.p2; S.view = 'code';
    showFiles(); renderCode(); renderPdf(true); setDirty(true);
    setProblems(S.broken ? [BAD, OVER] : []);
    toast(`已恢复到 ${h.t} 的版本（恢复前的内容已另存为快照）`);
    emit('restore');
  }
  $$('#side-tabs button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab === 'history') { renderHistory(['h3', 'h1']); openDiff('h1', 'h3'); emit('hist-tab'); } else if (b.dataset.tab === 'files') showFiles(); }));

  /* ================================================================
     Guidance: ghost pointer, ripple, "try this" highlight
     ================================================================ */
  const ghost = $('#ghost'), ripple = $('#ripple');
  async function ghostClick(el) {
    const p = stagePos(el); const r = el.getBoundingClientRect(), st = $('#stage').getBoundingClientRect(), sc = st.width / 1120;
    const x = (r.left + r.width / 2 - st.left) / sc, y = (r.top + r.height / 2 - st.top) / sc;
    void p;
    ghost.classList.add('show'); ghost.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
    await sleep(600);
    ripple.style.left = `${x}px`; ripple.style.top = `${y}px`; ripple.classList.remove('go'); void ripple.offsetWidth; ripple.classList.add('go');
    el.click(); await sleep(280);
  }
  function ghostAway() { ghost.classList.remove('show'); }
  function markEl(el, on) { if (el) el.classList.toggle('mark', on); }
  function keys(html, on) { const k = $('#keys'); if (html) k.innerHTML = html; k.classList.toggle('show', !!on); }

  /* The runner waits for these; the user's own clicks raise them too. */
  const waiters = new Map();
  const emit = (name) => { const w = waiters.get(name); if (!w) return; waiters.delete(name); w.forEach((r) => r()); };
  const waitFor = (name) => new Promise((r) => { if (!waiters.has(name)) waiters.set(name, []); waiters.get(name).push(r); });

  /* ================================================================
     Chapters
     ================================================================ */
  function reset(o = {}) {
    S.lines = version(o.version || 'base'); S.broken = !!o.broken; if (o.broken) S.lines[L.p2] = S.lines[L.p2].replace('\\citep{vaswani2017}', '\\citepp{vaswani2017}');
    mark = o.broken ? { line: L.p2, text: '\\citepp' } : null;
    caret = -1; S.cur = o.cur ?? L.p2; S.view = 'code'; S.hist = null; S.dirty = !!o.dirty;
    hidePop(); ghostAway(); keys('', false); $('#share').classList.remove('show'); $('#share-badge').hidden = true;
    $('#guest-av').classList.remove('in'); S.guestIn = false; S.sharing = false;
    $$('#perm button').forEach((x) => x.classList.toggle('on', x.dataset.p === 'edit'));
    $$('.rcur', $('#stage')).forEach((r) => r.remove()); $('#toasts').innerHTML = '';
    setCompiling(false); showFiles(); setProblems(o.problems || []); setDirty(!!o.dirty); setTime(o.time || '1.2s');
    renderCode(); renderPdf();
  }
  const CHAPTERS = [
    { id: 'write', title: '写作与自动编译', icon: 'i-edit', setup: () => reset({ version: 'base', cur: L.p2 }),
      steps: [
        { cap: '接着写：不用按保存', text: '光标停在段落末尾，直接敲字。CSleaf 会在你停下片刻后自动保存，标签页上的圆点表示「尚未保存」。',
          run: async () => { showCaret(L.p2); await sleep(350); setDirty(true); await type(L.p2, ADDED); await sleep(900); } },
        { cap: '保存后自动编译', text: '编译按钮变成「编译中…」，状态栏同步显示进度；期间你可以继续写，新的编译请求会排队而不是被丢弃。',
          run: async () => { await compile({ force: true }); await sleep(400); } },
        { cap: 'PDF 原位刷新', text: '新写的句子立刻出现在右侧预览里，页码、缩放、滚动位置都保持不变。',
          run: async () => { pdfHighlight(L.p2); await sleep(1800); pdfHighlight(-1); } },
        { cap: '再点一次「编译」', text: '源文件没有任何变化，CSleaf 直接跳过（约 1 毫秒），状态栏显示「已是最新」。想强制重编，按 <code>Ctrl+Shift+Enter</code>。',
          when: 'compile', via: '#b-compile', try: '点一下右上角的「编译」按钮', manual: true },
      ] },
    { id: 'fix', title: '看懂报错，一键修复', icon: 'i-bug', setup: () => reset({ version: 'base', broken: true, problems: [BAD, OVER], cur: L.p2 }),
      steps: [
        { cap: '手滑敲错一个命令', text: '把 <code>\\citep</code> 敲成了 <code>\\citepp</code>。保存后，规则检查和编译都会发现它。',
          run: async () => { showCaret(L.p2); caret = -1; renderCode(); scrollLine(L.p2, 'center'); await sleep(500); flashLine(L.p2); await sleep(1500); } },
        { cap: '波浪线精确到出错的命令', text: '不是「第 20 行有问题」，而是正好框住 <code>\\citepp</code> 这 7 个字符；下方的问题面板同步给出中文解释。',
          run: async () => { await sleep(2200); } },
        { cap: '悬停看说明', text: '鼠标停在波浪线上：原始报错、中文解释、来源（编译 / 规则检查）一目了然。',
          when: 'sq', via: '.sq', try: '把鼠标移到红色波浪线上，或点一下它' },
        { cap: '行首的灯泡：一键修复', text: '灯泡里是针对这条错误的修法。选「改为 <code>\\citep</code>」，错误当即消失，不用手动改。',
          when: 'fix', via: '.g.bulb', then: '.pop.menu .mi:first-child', try: '点行首的 💡，再选第一项修复' },
        { cap: '重新编译，引用恢复', text: 'PDF 里的引用从 <code>[?]</code> 变回 <code>[3]</code>，问题面板随之清空。',
          run: async () => { keys('<kbd>Ctrl</kbd><kbd>Enter</kbd>'); await sleep(500); await compile({ force: true }); keys('', false); setProblems(S.problems.filter((p) => !p.info)); await sleep(600); setProblems([]); await sleep(900); } },
      ] },
    { id: 'sync', title: '源码 ⇄ PDF 双向跳转', icon: 'i-jump', setup: () => reset({ version: 'base', cur: L.secMethod }),
      steps: [
        { cap: '把光标放到目标行', text: '点击编辑器里的 <code>\\section{Method}</code>。在真实产品里，这一步之后按 <code>Alt+S</code>，PDF 就跳到对应位置并高亮。',
          when: 'line', via: '.ln[data-l="' + L.secMethod + '"]', try: '点一下编辑器里的 \\section{Method} 这一行', want: L.secMethod,
          post: async () => { keys('<kbd>Alt</kbd><kbd>S</kbd>'); pdfHighlight(L.secMethod); $('#pv').scrollTop = 330; await sleep(1700); keys('', false); } },
        { cap: '从 PDF 回到源码', text: '在 PDF 里点一段文字，编辑器立刻跳到写出它的那一行——改稿时来回找位置再也不用滚动。',
          when: 'pdf', via: '.paper [data-l="' + L.p3 + '"]', try: '点一下 PDF 里「Given an input image…」这一段', want: L.p3,
          post: async () => { pdfHighlight(L.p3); await sleep(1900); } },
      ] },
    { id: 'collab', title: '局域网实时协作', icon: 'i-users', setup: () => reset({ version: 'base', cur: L.p2 }),
      steps: [
        { cap: '点「协作」生成链接', text: '同一局域网（同一个 Wi-Fi）的同伴用浏览器打开链接即可加入，无需安装任何东西。',
          when: 'share', via: '#b-share', try: '点一下顶栏的「协作」按钮' },
        { cap: '同伴加入，实时同编', text: '你们看到彼此带姓名的彩色光标，同时编辑互不覆盖——基于 CRDT，不需要中心服务器协调。',
          run: async () => { await sleep(900); await guestJoins(); await sleep(700); } },
        { cap: '任何一方编译，所有人的 PDF 同步刷新', text: '状态栏提示「协作者正在编译…」，随后每个人的预览同时更新。',
          run: async () => { setCompiling(true, '编译中…', true); await sleep(1300); finishCompile(1240); toast('Zhang 编译了项目', 'info'); await sleep(1300); } },
        { cap: '权限随时切换', text: '「可编辑」或「仅查看」一键切换，链接也可以随时重置；关闭协作即断开所有访客。',
          when: 'perm', via: '#perm button[data-p="view"]', try: '切到「仅查看」（先点「协作」打开面板）', pre: async () => { $('#share').classList.add('show'); await sleep(400); }, post: async () => { await sleep(1500); $('#share').classList.remove('show'); } },
      ] },
    { id: 'history', title: '版本历史：对比与恢复', icon: 'i-history', setup: () => reset({ version: 'h3', cur: L.p2 }),
      steps: [
        { cap: '每次编译前自动快照', text: '打开侧栏的「历史」：每一次编译前的状态都在这里，并标注当时编译成功还是失败。',
          when: 'hist-tab', via: '#side-tabs button[data-tab="history"]', try: '点侧栏顶部的「历史」图标（时钟）' },
        { cap: '选两个版本并排对比', text: '点时间线里的任意一个快照，就能和当前选中的版本对比：删掉的内容标红，新增的标绿。',
          when: 'hist', via: '.hist-item', try: '点时间线里的任意一个快照', pre: async () => { await sleep(500); }, post: async () => { await sleep(2200); } },
        { cap: '改坏了？一键恢复', text: '「恢复」会先把当前内容另存为快照，再回到选中的版本，所以恢复本身也可以撤销。',
          when: 'restore', via: '#b-restore', try: '点对比视图右上角的「恢复」按钮', post: async () => { await sleep(1800); } },
      ] },
  ];

  /* ================================================================
     Runner
     ================================================================ */
  let ch = 0, step = -1, runId = 0, playing = true, auto = true, finished = false, lastReported = -1;
  const el = {};
  function caption(s, i, n, done) {
    $('#cap-step').textContent = done ? `第 ${ch + 1} 章 · 演示完毕` : `第 ${ch + 1} 章 · 步骤 ${i + 1} / ${n}`;
    $('#cap-title').textContent = done ? '这一章到这里' : s.cap;
    $('#cap-text').innerHTML = done
      ? (ch < CHAPTERS.length - 1 ? `换一章继续，或者点「重播」再看一遍。下一章：${CHAPTERS[ch + 1].title}。` : '五章都走完了。<a href="https://github.com/Jensen-Yao/CSleaf#-快速开始-quick-start">两条命令就能在你自己的电脑上跑起来</a>。')
      : s.text;
  }
  function renderTabs() {
    $('#tabs').innerHTML = CHAPTERS.map((c, i) => `<button class="tab${i === ch ? ' on' : ''}" data-ch="${i}" aria-pressed="${i === ch}">${ico(c.icon)}<span>${c.title}</span><span class="n">${String(i + 1).padStart(2, '0')}</span></button>`).join('');
    $$('#tabs .tab').forEach((b) => b.addEventListener('click', () => start(+b.dataset.ch)));
  }
  function renderDots() {
    $('#dots').innerHTML = CHAPTERS[ch].steps.map((_, i) => `<i class="${i === step && !finished ? 'on' : i <= step || finished ? 'done' : ''}" data-s="${i}" title="步骤 ${i + 1}"></i>`).join('');
    $$('#dots i').forEach((d) => d.addEventListener('click', () => jump(+d.dataset.s)));
  }
  function setTry(on, txt) { $('#try').classList.toggle('show', on); $('#try-txt').textContent = txt || ''; }
  function updatePlay() {
    $('#b-play-txt').textContent = playing ? '暂停' : '继续';
    $('#b-play-ico').innerHTML = `<use href="#${playing ? 'i-pause' : 'i-play'}"/>`;
    $('#b-play').setAttribute('aria-label', playing ? '暂停' : '继续');
    $('#b-prev').disabled = $('#b-next').disabled = false;
    $('#b-next').disabled = finished;
  }
  async function runSteps(from) {
    const my = ++runId; finished = false;
    const steps = CHAPTERS[ch].steps;
    for (let i = from; i < steps.length; i++) {
      if (my !== runId) return;
      step = i; renderDots(); caption(steps[i], i, steps.length, false); setTry(false); ghostAway();
      const s = steps[i];
      if (s.pre) { await s.pre(); if (my !== runId) return; }
      if (s.pre) { await s.pre(); if (my !== runId) return; }         // e.g. open a panel the target lives in
      if (s.when) {
        const target = $(s.via);
        if (target) {
          if (auto) { await sleep(700); if (my !== runId) return; await ghostClick(target); if (my !== runId) return; }
          else { markEl(target, true); setTry(true, s.try); }
          // a two-click step (bulb, then a fix): the first click only opens the menu, the second does the work
          if (s.then) {
            await sleep(450); if (my !== runId) return;
            const second = $(s.then);
            if (auto) { if (second) { await ghostClick(second); if (my !== runId) return; } }
            else if (second) markEl(second, true);
          }
        }
        // every step waits for the one signal it is named after — raised by the ghost or by the user
        if (!auto) { await waitFor(s.when); if (my !== runId) return; $$('.mark').forEach((m) => m.classList.remove('mark')); setTry(false); }
        if (s.post) { await s.post(); if (my !== runId) return; }
      }
      if (s.run) { await s.run(); if (my !== runId) return; }
    }
    finished = true; step = steps.length - 1; renderDots(); caption(null, 0, steps.length, true); updatePlay();
  }
  function start(i) {
    ch = i; playing = true;
    renderTabs(); CHAPTERS[ch].setup(); runSteps(0); updatePlay();
  }
  function jump(i) { CHAPTERS[ch].setup(); playing = true; runSteps(i); updatePlay(); }
  function togglePlay() {
    if (playing) { playing = false; runId++; setTry(false); $$('.mark').forEach((m) => m.classList.remove('mark')); ghostAway(); }
    else { if (finished) { start(ch); return; } playing = true; runSteps(step); updatePlay(); }
  }
  $('#b-play').addEventListener('click', togglePlay);
  $('#b-replay').addEventListener('click', () => start(ch));
  $('#b-prev').addEventListener('click', () => jump(Math.max(0, step - 1)));
  $('#b-next').addEventListener('click', () => { if (!finished) jump(Math.min(CHAPTERS[ch].steps.length - 1, step + 1)); });
  $('#auto').addEventListener('change', (e) => {
    auto = e.target.checked;
    if (!auto) { ghostAway(); } else { setTry(false); $$('.mark').forEach((m) => m.classList.remove('mark')); jump(step); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.target.closest('button, input, [role="dialog"]') && document.activeElement !== code) { e.preventDefault(); togglePlay(); }
  });

  /* ================================================================
     Fit the 1120px stage into the available width
     ================================================================ */
  function fit() {
    const w = Math.max($('#wrap').clientWidth, 320); const s = Math.min(w / 1120, 1.15);
    $('#stage').style.transform = `scale(${s})`;
    $('#holder').style.height = `${Math.round(648 * s)}px`;
    $('#holder').style.minWidth = `${Math.round(1120 * s)}px`;
  }
  new ResizeObserver(fit).observe($('#wrap'));

  drawQr(); renderTabs(); fit();
  // Embedded in the landing page (?embed=1): the host shows the chapter buttons and the title,
  // so the demo drops its own and tells the host when the chapter changes inside the frame.
  if (new URLSearchParams(location.search).get('embed') === '1') {
    document.body.classList.add('embed');
    start(0);
    setInterval(() => { const on = ch; if (on !== lastReported) { lastReported = on; try { parent.postMessage({ csleaf: 'demo-chapter', chapter: on }, '*'); } catch { /* not embedded */ } } }, 300);
  } else start(0);
  // a host page may embed the demo and pick a chapter
  window.addEventListener('message', (e) => { const d = e.data; if (d && d.csleaf === 'demo' && Number.isInteger(d.chapter) && CHAPTERS[d.chapter]) start(d.chapter); });
})();
