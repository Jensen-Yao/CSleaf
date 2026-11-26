'use strict';
/**
 * Turn a DOI / arXiv identifier into a BibTeX entry (content negotiation with
 * doi.org, arXiv's bibtex export with its Atom API as fallback).
 */
const TIMEOUT = 20000;
const UA = { 'User-Agent': 'CSleaf/1.4 (LaTeX editor; +https://github.com/Jensen-Yao/CSleaf)' };

const decodeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&');

async function fetchArxiv(id) {
  try {
    const r = await fetch(`https://arxiv.org/bibtex/${id}`, { headers: UA, signal: AbortSignal.timeout(TIMEOUT) });
    if (r.ok) {
      const t = (await r.text()).trim();
      if (t.startsWith('@') && t.length > 40) return t;
    }
  } catch { /* fall through to the API */ }
  const r = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, { headers: UA, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`arXiv 查询失败（HTTP ${r.status}）`);
  const xml = await r.text();
  const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/);
  if (!entry) throw new Error('arXiv 上没有找到这篇文章');
  const e = entry[1];
  const title = decodeXml((e.match(/<title>([\s\S]*?)<\/title>/) || [, ''])[1]).replace(/\s+/g, ' ').trim();
  const authors = [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => decodeXml(m[1]).trim());
  const year = (e.match(/<published>(\d{4})/) || [, ''])[1];
  const cat = decodeXml((e.match(/<arxiv:primary_category[^>]*term="([^"]+)"/) || [, ''])[1]);
  const bare = id.replace(/v\d+$/, '');
  const key = authors[0] ? `${authors[0].split(' ').pop().toLowerCase().replace(/[^a-z]/g, '')}${year}${title.split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '')}` : `arxiv${bare.replace('.', '')}`;
  return [
    `@misc{${key},`,
    `  title         = {${title}},`,
    `  author        = {${authors.join(' and ')}},`,
    `  year          = {${year}},`,
    `  eprint        = {${bare}},`,
    `  archivePrefix = {arXiv},`,
    `  primaryClass  = {${cat}},`,
    `  url           = {https://arxiv.org/abs/${bare}},`,
    `}`,
  ].join('\n');
}

async function fetchDoi(doi) {
  const r = await fetch(`https://doi.org/${doi}`, {
    headers: { ...UA, Accept: 'application/x-bibtex; charset=utf-8' },
    signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow',
  });
  if (!r.ok) throw new Error(r.status === 404 ? '没有找到这个 DOI，请检查是否输入正确' : `DOI 查询失败（HTTP ${r.status}）`);
  const t = (await r.text()).trim();
  if (!t.startsWith('@')) throw new Error('该 DOI 没有提供 BibTeX 格式，请到出版商页面手动复制');
  return t;
}

async function fetchBibtex(input) {
  const s = String(input || '').trim();
  if (!s) throw new Error('请输入 DOI 或 arXiv 编号');
  let m = s.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})(v\d+)?/i)
    || s.match(/^arxiv:\s*(\d{4}\.\d{4,5})(v\d+)?/i)
    || s.match(/^(\d{4}\.\d{4,5})(v\d+)?$/);
  if (m) return { bib: await fetchArxiv(m[1] + (m[2] || '')), source: 'arXiv' };
  m = s.match(/doi\.org\/(10\.\d{4,9}\/[^\s#"<>]+)/i) || s.match(/^(10\.\d{4,9}\/[^\s#"<>]+)$/);
  if (m) return { bib: await fetchDoi(m[1].replace(/[.,;)\]]+$/, '')), source: 'DOI' };
  throw new Error('无法识别：请粘贴 DOI（如 10.1109/5.771073）、DOI / arXiv 链接或 arXiv 编号');
}

const keyOf = (bib) => { const m = String(bib).match(/@\w+\s*[{(]\s*([^,\s{}]+)\s*,/); return m ? m[1] : null; };

module.exports = { fetchBibtex, keyOf };
