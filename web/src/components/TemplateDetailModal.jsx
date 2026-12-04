import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { cover } from './HomePage.jsx';
import { CloseIcon, RefreshIcon } from './Icons.jsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const TEXT_SOURCE = /\.(tex|ltx|bib|sty|cls|bst|txt|md|csv|json|ya?ml|cfg|def|tikz)$/i;

export default function TemplateDetailModal({ id, onClose, onUse }) {
  const lang = useStore(s => s.lang);
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const dialogRef = useRef(null);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [retryDetail, setRetryDetail] = useState(0);
  const [tab, setTab] = useState('preview');
  const [sourcePath, setSourcePath] = useState('');
  const [source, setSource] = useState(null);
  const [sourceError, setSourceError] = useState('');
  const [retrySource, setRetrySource] = useState(0);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [retryPreview, setRetryPreview] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      queueMicrotask(() => { if (opener?.isConnected) opener.focus({ preventScroll: true }); });
    };
  }, []);

  useEffect(() => {
    let active = true;
    setDetailError('');
    api.templateDetail(id).then(template => {
      if (!active) return;
      const paths = (template.files || []).map(file => file.path).filter(path => TEXT_SOURCE.test(path));
      setDetail({ ...template, sourcePaths: paths });
      setSourcePath(paths.includes(template.mainFile) ? template.mainFile : paths.includes('main.tex') ? 'main.tex' : paths[0] || '');
    }).catch(error => { if (active) setDetailError(error.message); });
    return () => { active = false; };
  }, [id, retryDetail]);

  useEffect(() => {
    if (!detail || tab !== 'preview' || preview) return;
    const abort = new AbortController();
    let loadingTask;
    setPreviewError('');
    async function renderPreview() {
      try {
        const res = await fetch(api.templatePreviewUrl(id), { signal: abort.signal });
        if (!res.ok) throw new Error(await res.json().then(body => body.error).catch(() => res.statusText));
        const data = await res.arrayBuffer();
        if (abort.signal.aborted) return;
        loadingTask = pdfjsLib.getDocument({ data });
        const doc = await loadingTask.promise;
        const pages = [];
        for (let number = 1; number <= Math.min(3, doc.numPages); number++) {
          if (abort.signal.aborted) return;
          const page = await doc.getPage(number);
          if (abort.signal.aborted) return;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 920 / base.width });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          pages.push(canvas.toDataURL('image/jpeg', 0.85));
        }
        if (!abort.signal.aborted) setPreview({ pages, total: doc.numPages });
      } catch (error) {
        if (!abort.signal.aborted) setPreviewError(error.message);
      } finally {
        const task = loadingTask;
        loadingTask = null;
        await task?.destroy().catch(() => {});
      }
    }
    renderPreview();
    return () => {
      abort.abort();
      const task = loadingTask;
      loadingTask = null;
      task?.destroy().catch(() => {});
    };
  }, [id, detail, tab, preview, retryPreview]);

  useEffect(() => {
    if (!sourcePath || tab !== 'source') return;
    let active = true;
    setSource(null);
    setSourceError('');
    api.templateFile(id, sourcePath).then(file => {
      if (active) setSource({ path: sourcePath, text: file.content });
    }).catch(error => { if (active) setSourceError(error.message); });
    return () => { active = false; };
  }, [id, sourcePath, tab, retrySource]);

  const style = cover(id);
  const title = detail ? (lang === 'zh' ? detail.name : detail.nameEn || detail.name) : tr('模板详情', 'Template details');
  const description = detail && (lang === 'zh' ? detail.longDesc || detail.desc : detail.descEn || detail.desc);

  return (
    <dialog className="modal tpl-detail-modal library-template-detail" ref={dialogRef} aria-labelledby="template-detail-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="tpl-detail-head">
        {detail && <div className="cover" aria-hidden="true" style={{ background: style.g }}>{style.letter}</div>}
        <div className="library-detail-title">
          <h2 id="template-detail-title" className="tpl-detail-name">{title}</h2>
          {detail && <div className="tpl-detail-tags">
            {(detail.tags || []).map(tag => <span key={tag} className="badge">{tag}</span>)}
            <span className="badge green">{detail.compiler}</span>
            {detail.custom && <span className="badge yellow">{tr('我的模板', 'My template')}</span>}
          </div>}
        </div>
        <button type="button" className="icon-btn" autoFocus title={tr('关闭模板详情', 'Close template details')} onClick={onClose}><CloseIcon /></button>
      </div>
      {detail && (
        <div className="tpl-detail-tabs" role="group" aria-label={tr('模板详情视图', 'Template detail view')}>
          <button type="button" className={'home-tab' + (tab === 'preview' ? ' active' : '')} aria-pressed={tab === 'preview'}
            onClick={() => setTab('preview')}>{tr('编译预览', 'Preview')}</button>
          <button type="button" className={'home-tab' + (tab === 'source' ? ' active' : '')} aria-pressed={tab === 'source'}
            onClick={() => setTab('source')}>{tr('源码', 'Source')}</button>
        </div>
      )}

      <div className="tpl-detail-body">
        {!detail ? detailError ? (
          <LoadError title={tr('无法打开模板', 'Could not open the template')} message={detailError}
            retryLabel={tr('重试', 'Retry')} onRetry={() => setRetryDetail(n => n + 1)} />
        ) : <div className="log-empty" role="status">{t('loading')}</div> : tab === 'preview' ? (
          <>
            {description && <p className="tpl-detail-desc">{description}</p>}
            {previewError ? (
              <LoadError title={tr('无法生成 PDF 预览', 'Could not generate the PDF preview')} message={previewError}
                retryLabel={tr('重试', 'Retry')} onRetry={() => setRetryPreview(n => n + 1)} />
            ) : preview ? (
              <>
                <div className="tpl-preview-row">
                  {preview.pages.map((src, index) => <img key={index} src={src} alt={tr(`模板预览第 ${index + 1} 页`, `Template preview page ${index + 1}`)} />)}
                </div>
                {preview.total > preview.pages.length && <p className="library-result-count">
                  {tr('预览前 ' + preview.pages.length + ' 页，共 ' + preview.total + ' 页',
                    'Showing the first ' + preview.pages.length + ' of ' + preview.total + ' pages')}
                </p>}
              </>
            ) : <div className="tpl-preview-loading" role="status">{tr('正在编译模板预览…', 'Compiling the template preview…')}</div>}
          </>
        ) : (
          <>
            {sourcePath ? (
              <label className="library-source-select">
                {tr('源文件', 'Source file')}
                <select value={sourcePath} onChange={e => { setSourceError(''); setSourcePath(e.target.value); }}>
                  {detail.sourcePaths.map(path => <option key={path} value={path}>{path}</option>)}
                </select>
              </label>
            ) : <div className="log-empty" role="status">{tr('没有可预览的文本源文件', 'No text source files to preview')}</div>}
            {sourcePath && (sourceError ? (
              <LoadError title={tr('无法加载源文件', 'Could not load the source file')} message={sourceError}
                retryLabel={tr('重试', 'Retry')} onRetry={() => setRetrySource(n => n + 1)} />
            ) : source?.path === sourcePath ? (
              <pre className="tpl-source-code" tabIndex={0}>{source.text}</pre>
            ) : <div className="log-empty" role="status">{t('loading')}</div>)}
          </>
        )}
      </div>
      {detail && <div className="modal-foot">
        <button type="button" className="btn primary" onClick={() => onUse(detail)}>{tr('使用此模板', 'Use this template')}</button>
      </div>}
    </dialog>
  );
}

function LoadError({ title, message, retryLabel, onRetry }) {
  return (
    <div className="library-state library-state-error library-state-inline" role="alert">
      <div><strong>{title}</strong><p>{message}</p></div>
      <button type="button" className="btn small" onClick={onRetry}><RefreshIcon width={13} height={13} />{retryLabel}</button>
    </div>
  );
}
