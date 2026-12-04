// Markdown → sanitised HTML with KaTeX math and highlighted code blocks.
// Loaded on demand (the KaTeX + highlight.js payload is sizeable).
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github.css';
import { marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import katex from 'katex';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import markdown from 'highlight.js/lib/languages/markdown';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import java from 'highlight.js/lib/languages/java';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import yaml from 'highlight.js/lib/languages/yaml';
import sql from 'highlight.js/lib/languages/sql';
import latex from 'highlight.js/lib/languages/latex';
import ini from 'highlight.js/lib/languages/ini';
import diff from 'highlight.js/lib/languages/diff';
import r from 'highlight.js/lib/languages/r';
import matlab from 'highlight.js/lib/languages/matlab';
import powershell from 'highlight.js/lib/languages/powershell';
import makefile from 'highlight.js/lib/languages/makefile';
import plaintext from 'highlight.js/lib/languages/plaintext';

for (const [name, lang] of Object.entries({
  javascript, typescript, python, bash, json, xml, css, markdown, c, cpp, java, rust, go, yaml, sql,
  latex, ini, diff, r, matlab, powershell, makefile, plaintext,
})) hljs.registerLanguage(name, lang);

marked.use(markedKatex({ throwOnError: false, nonStandard: true }));
marked.use({ gfm: true, breaks: false });

/** Render markdown to a sanitised HTML string. */
export function renderMarkdown(md, { allowImages = true } = {}) {
  const raw = marked.parse(String(md ?? ''), { async: false });
  const clean = DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target', 'rel', 'data-line', 'aria-hidden'],
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', ...(allowImages ? [] : ['img', 'picture', 'source', 'video', 'audio'])],
    FORBID_ATTR: ['onerror', 'onload', 'onclick'],
  });
  return postProcess(clean);
}

/** Sanitise any HTML that comes from a document (docx → HTML). */
export function sanitizeHtml(html) {
  return DOMPurify.sanitize(String(html ?? ''), {
    ADD_ATTR: ['target', 'rel'],
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick'],
  });
}

function postProcess(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  for (const a of tpl.content.querySelectorAll('a[href]')) {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  }
  for (const code of tpl.content.querySelectorAll('pre code')) {
    try { hljs.highlightElement(code); } catch { /* leave unstyled */ }
  }
  // make tables scrollable
  for (const t of tpl.content.querySelectorAll('table')) {
    const wrap = document.createElement('div');
    wrap.className = 'md-table-wrap';
    t.replaceWith(wrap);
    wrap.appendChild(t);
  }
  return tpl.innerHTML;
}
