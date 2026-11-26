/**
 * Generate the GitHub-readable manual from the in-app help content:
 *   docs/manual/index.md          — landing page with the table of contents (zh + en)
 *   docs/manual/zh/<id>.md        — one Chinese markdown page per help page
 *   docs/manual/en/<id>.md        — one English markdown page per help page
 * Run:  node scripts/build-manual.mjs
 * The in-app content stays the single source of truth.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'manual');

// The content module is a plain ESM module with no imports — import it directly.
const { HELP_PAGES, HELP_GROUPS } = await import(path.join(ROOT, 'web', 'src', 'lib', 'help', 'content.js').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:').replace(/^file\/\/\/([a-z])/, (m, d) => 'file:///' + d));

const slug = (id) => id;

// ---------- inline: `code`, **bold**, <url> → markdown ----------
/**
 * Inline markup → Markdown. Backslashes outside code spans are escaped, because
 * `\b` or `\h` inside a LaTeX error message would otherwise be eaten as Markdown
 * escapes (`\begin{document}` → `egin{document}`).
 * [label](page:id) becomes a relative link to the generated page.
 */
function inline(text) {
  const protect = [], spans = [];
  let s = String(text)
    // bare <https://…> links → markdown links
    .replace(/<https?:\/\/[^\s>]+>/g, (m) => { spans.push(m.slice(1, -1)); return `\u0000L${spans.length - 1}\u0000`; })
    // links to other help pages
    .replace(/\[([^\]\n]+)\]\(page:([a-z0-9-]+)\)/g, (_, label, id) => `[${label}](${slug(id)}.md)`);
  // code spans, bold and markdown links are kept verbatim; the remaining prose gets its backslashes escaped
  s = s.replace(/`[^`\n]+`|\*\*[^*]+\*\*|\[[^\]\n]+\]\([^)\n]+\)/g, (m) => { protect.push(m); return `\u0000P${protect.length - 1}\u0000`; });
  s = s.replace(/\\/g, '\\\\');
  s = s.replace(/\u0000P(\d+)\u0000/g, (_, i) => protect[i]);
  s = s.replace(/\u0000L(\d+)\u0000/g, (_, i) => { const u = spans[i]; return `[${u.replace(/^https?:\/\//, '').replace(/\/$/, '')}](${u})`; });
  return s;
}

function blockToMd(n, lang, pageId) {
  const T = (zh, en) => (lang === 'zh' ? zh : en);
  const L2 = (v) => (Array.isArray(v) ? (lang === 'zh' ? v[0] : (v[1] || v[0])) : v);
  const [kind] = n;
  switch (kind) {
    case 'p': return inline(lang === 'zh' ? n[1] : n[2], lang);
    case 'h': return `### ${inline(lang === 'zh' ? n[1] : n[2], lang)}`;
    case 'ul':
    case 'ol':
      return n[1].map((it, i) => {
        const lead = Array.isArray(it[0]) ? it[0] : null;
        const body = lead ? (lang === 'zh' ? it[1] : it[2]) : (lang === 'zh' ? it[0] : it[1]);
        let prefix = '';
        if (lead) {
          if (lead.length === 1) prefix = `\`${lead[0].split('+').join('` + `')}\` `;
          else prefix = `**${inline(L2(lead), lang)}** `;
        }
        return `${kind === 'ol' ? `${i + 1}.` : '-'} ${prefix}${inline(body, lang)}`;
      }).join('\n');
    case 'tip': case 'warn': case 'info': {
      const head = kind === 'tip' ? T('提示', 'Tip') : kind === 'warn' ? T('注意', 'Note') : T('说明', 'Info');
      return `> **${head}**  \n> ${inline(lang === 'zh' ? n[1] : n[2], lang)}`;
    }
    case 'code': {
      const text = n.length === 4 ? (lang === 'zh' ? n[2] : n[3]) : n[2];
      return `\`\`\`${n[1]}\n${text}\n\`\`\``;
    }
    case 'keys':
      return n[1].map((row) => `- \`${row[0].join(' + ')}\` — ${inline(lang === 'zh' ? row[1] : row[2], lang)}`).join('\n');
    case 'table': {
      const head = n[1].map((h) => inline(L2(h), lang).replace(/\|/g, '\\|'));
      const rows = n[2].map((r) => r.map((c) => inline(L2(c), lang).replace(/\|/g, '\\|')));
      return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
    }
    case 'page': {
      const target = HELP_PAGES.find((p) => p.id === n[1]);
      if (!target) return '';
      const title = lang === 'zh' ? target.title.zh : target.title.en;
      return `→ [${inline(lang === 'zh' ? n[2] : n[3], lang).replace(/^.*?→\s*$/, '') || title}](${slug(n[1])}.md)`.replace(/\[([^\]]*)\]\//, '[$1](');
    }
    default: return '';
  }
}

function pageToMd(p, lang, prev, next) {
  const T = (o) => (lang === 'zh' ? o.zh : o.en);
  const group = HELP_GROUPS.find((g) => g.id === p.group);
  const lines = [];
  lines.push(`# ${p.icon} ${T(p.title)}`);
  lines.push('');
  lines.push(`> ${T(p.summary)}`);
  lines.push('');
  lines.push(`[← ${lang === 'zh' ? '目录' : 'Contents'}](../index.md)`);
  lines.push('');
  let pendingCaption = null;
  for (const n of p.body) {
    if (n[0] === 'latex') { pendingCaption = lang === 'zh' ? n[1] : n[2]; continue; }
    if (n[0] === 'page') continue; // collected as "see also" below
    if (pendingCaption) { lines.push(pendingCaption); lines.push(''); pendingCaption = null; }
    const md = blockToMd(n, lang, p.id);
    if (md) { lines.push(md); lines.push(''); }
  }
  const links = p.body.filter((n) => n[0] === 'page');
  if (links.length) {
    lines.push(lang === 'zh' ? '**相关章节**' : '**See also**');
    lines.push('');
    for (const n of links) {
      const t = HELP_PAGES.find((x) => x.id === n[1]);
      if (!t) continue;
      lines.push(`- ${t.icon} [${lang === 'zh' ? n[2] : n[3]}](${slug(n[1])}.md)`);
    }
    lines.push('');
  }
  const nav = [];
  if (prev) nav.push(`← [${T(prev.title)}](${slug(prev.id)}.md)`);
  if (next) nav.push(`[${T(next.title)}](${slug(next.id)}.md) →`);
  if (nav.length) { lines.push('---'); lines.push(''); lines.push(nav.join(' · ')); lines.push(''); }
  return lines.join('\n');
}

// ---------- write ----------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'zh'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'en'), { recursive: true });

for (const lang of ['zh', 'en']) {
  HELP_PAGES.forEach((p, i) => {
    const md = pageToMd(p, lang, HELP_PAGES[i - 1], HELP_PAGES[i + 1]);
    fs.writeFileSync(path.join(OUT, lang, `${p.id}.md`), md, 'utf8');
  });
}

const toc = (lang) => HELP_GROUPS.map((g) => {
  const title = lang === 'zh' ? g.zh : g.en;
  const rows = HELP_PAGES.filter((p) => p.group === g.id).map((p) => `- ${p.icon} [${lang === 'zh' ? p.title.zh : p.title.en}](${lang}/${p.id}.md) — ${lang === 'zh' ? p.summary.zh : p.summary.en}`);
  return `**${title}**\n\n${rows.join('\n')}`;
}).join('\n\n');

const index = `# CSleaf 用户手册 / User Manual

这是 CSleaf 应用内「帮助中心」的同一份文档（按 \`web/src/lib/help/content.js\` 自动生成，修改请编辑源文件后运行 \`node scripts/build-manual.mjs\`）。

This is the same documentation as the in-app Help Center, generated from \`web/src/lib/help/content.js\`. Edit the source and run \`node scripts/build-manual.mjs\`.

**快捷键：在应用内随时按 \`F1\` 打开帮助中心（支持全文搜索）。**
**Press \`F1\` anywhere in the app to open the searchable Help Center.**

[在线版落地页 / Landing page](https://jensen-yao.github.io/CSleaf/)

---

## 中文

${toc('zh')}

---

## English

${toc('en')}
`;
fs.writeFileSync(path.join(OUT, 'index.md'), index, 'utf8');

console.log(`manual generated: ${HELP_PAGES.length} pages × 2 languages → docs/manual/`);
