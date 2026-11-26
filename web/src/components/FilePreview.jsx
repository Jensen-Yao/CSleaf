import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';

/** What kind of preview fits a file. */
export function previewKind(path) {
  const p = String(path).toLowerCase();
  if (/\.(md|markdown)$/.test(p)) return 'md';
  if (/\.docx$/.test(p)) return 'docx';
  if (/\.(doc|pptx?|xlsx?|xlsm|pptm|odt|ods|odp|rtf|epub|wps)$/.test(p)) return 'office';
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/.test(p)) return 'image';
  if (/\.pdf$/.test(p)) return 'pdf';
  if (/\.html?$/.test(p)) return 'html';
  if (/\.(csv|tsv)$/.test(p)) return 'csv';
  if (/\.(mp4|webm|mp3|wav|ogg)$/.test(p)) return 'media';
  return 'other';
}

const NO_CONVERT = {
  doc: '旧版 .doc 需要 LibreOffice 才能转换预览。安装 LibreOffice 后重启 CSleaf 即可；或先另存为 .docx。',
  ppt: '演示文稿需要 LibreOffice 才能转换预览。安装 LibreOffice 后重启 CSleaf 即可。',
  pptx: '演示文稿需要 LibreOffice 才能转换预览。安装 LibreOffice 后重启 CSleaf 即可。',
  xlsx: '电子表格需要 LibreOffice 才能转换预览。安装 LibreOffice 后重启 CSleaf 即可。',
  xls: '电子表格需要 LibreOffice 才能转换预览。安装 LibreOffice 后重启 CSleaf 即可。',
};

function extOf(path) { return (path.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase(); }

export default function FilePreview({ tab }) {
  const lang = useStore(s => s.lang);
  const project = useStore(s => s.project);
  const kind = previewKind(tab.path);
  const tr = (zh, en) => (lang === 'zh' ? zh : en);

  if (!project) return null;

  if (kind === 'md') return <MarkdownView content={tab.content} />;
  if (kind === 'html') return (
    <iframe className="fp-frame" title={tab.name} sandbox="" srcDoc={tab.content} />
  );
  if (kind === 'csv') return <CsvView content={tab.content} />;
  if (kind === 'pdf') return <iframe className="fp-frame" title={tab.name} src={api.rawUrl(project.id, tab.path, tab.mtime || '')} />;
  if (kind === 'image') return <ImageView path={tab.path} name={tab.name} />;
  if (kind === 'docx' || kind === 'office') {
    const canConvert = useStore.getState().systemInfo?.convert;
    if (!canConvert && kind === 'office') {
      return <Message title={tr('无法预览此格式', 'Cannot preview this format')} body={NO_CONVERT[extOf(tab.path)]} />;
    }
    if (!canConvert && kind === 'docx') return <DocxHtml path={tab.path} />;
    return <OfficePdf path={tab.path} name={tab.name} />;
  }
  if (kind === 'media') return (
    <div className="fp-center">
      {/mp4|webm/.test(tab.path) ? <video className="fp-media" controls src={api.rawUrl(project.id, tab.path)} /> : <audio controls src={api.rawUrl(project.id, tab.path)} />}
    </div>
  );
  const size = tab.base64 ? Math.round(tab.base64.length * 0.75) : 0;
  return (
    <Message title={tr('此文件无法预览', 'This file cannot be previewed')} body={tr(
      `二进制文件（${(size / 1024).toFixed(1)} KB）。你可以下载后用其他程序打开。`,
      `Binary file (${(size / 1024).toFixed(1)} KB). Download it to open with another program.`,
    )}>
      <a className="btn" href={api.rawUrl(project.id, tab.path)} download={tab.name}>{tr('下载', 'Download')}</a>
    </Message>
  );
}

function Message({ title, body, children }) {
  return (
    <div className="fp-message">
      <div className="fp-message-ico">📄</div>
      <div className="fp-message-title">{title}</div>
      {body && <div className="fp-message-body">{body}</div>}
      {children}
    </div>
  );
}

function MarkdownView({ content }) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    let alive = true;
    import('../lib/markdown.js').then((m) => { if (alive) setHtml(m.renderMarkdown(content)); }).catch(() => alive && setHtml('<p>Failed to render markdown.</p>'));
    return () => { alive = false; };
  }, [content]);
  return (
    <div className="file-preview md-body">
      <div className="fp-pad" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

function CsvView({ content }) {
  const rows = parseCsv(content);
  return (
    <div className="file-preview fp-pad">
      <table className="fp-table">
        <thead><tr>{(rows[0] || []).map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function parseCsv(text) {
  const sep = text.includes('\t') && !/,/.test(text.split('\n')[0]) ? '\t' : ',';
  const rows = [];
  let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

function ImageView({ path, name }) {
  const project = useStore(s => s.project);
  const [actual, setActual] = useState(false);
  const [zoom, setZoom] = useState(1);
  const src = api.rawUrl(project.id, path);
  return (
    <div className={`file-preview fp-center fp-image ${actual ? 'actual' : ''}`} onClick={() => setActual(a => !a)}>
      <img src={src} alt={name} style={actual ? { transform: `scale(${zoom})` } : undefined} draggable={false}
        title={useStore.getState().tr('点击切换 适应窗口 / 实际大小', 'Click to toggle fit / actual size')} />
      {actual && (
        <div className="fp-zoombar" onClick={e => e.stopPropagation()}>
          <button className="btn small" onClick={() => setZoom(z => Math.max(0.2, +(z - 0.2).toFixed(1)))}>−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button className="btn small" onClick={() => setZoom(z => Math.min(6, +(z + 0.2).toFixed(1)))}>+</button>
          <button className="btn small" onClick={() => setZoom(1)}>1:1</button>
        </div>
      )}
    </div>
  );
}

/** Office document rendered to PDF by the local LibreOffice. */
function OfficePdf({ path, name }) {
  const project = useStore(s => s.project);
  const [failed, setFailed] = useState('');
  const tr = (zh, en) => (useStore.getState().lang === 'zh' ? zh : en);
  if (failed) return <Message title={tr('转换预览失败', 'Could not convert for preview')} body={failed} />;
  return (
    <div className="file-preview fp-center" style={{ flexDirection: 'column', gap: 8 }}>
      <iframe className="fp-frame" title={name} src={api.convertUrl(project.id, path)} onError={() => setFailed(tr('LibreOffice 转换失败', 'LibreOffice conversion failed'))} />
      <div className="fp-hint">{tr('由本机 LibreOffice 转换为 PDF 预览（首次约需数秒）', 'Converted to PDF by the local LibreOffice (first time takes a few seconds)')}</div>
    </div>
  );
}

/** Fallback for .docx without LibreOffice: docx → HTML. */
/** Fallback for .docx without LibreOffice: docx → sanitised HTML. */
function DocxHtml({ path }) {
  const project = useStore(s => s.project);
  const [html, setHtml] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [{ default: mammoth }, md] = await Promise.all([import('mammoth/mammoth.browser.js'), import('../lib/markdown.js')]);
        const buf = await (await fetch(api.rawUrl(project.id, path))).arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer: buf }, {
          convertImage: mammoth.images.imgElement((image) => image.read('base64').then((b) => ({ src: `data:${image.contentType};base64,${b}` }))),
        });
        if (alive) setHtml(md.sanitizeHtml(result.value));
      } catch (e) { if (alive) setErr(e.message); }
    })();
    return () => { alive = false; };
  }, [project.id, path]);
  if (err) return <Message title="docx" body={err} />;
  return <div className="file-preview md-body"><div className="fp-pad" dangerouslySetInnerHTML={{ __html: html }} /></div>;
}
