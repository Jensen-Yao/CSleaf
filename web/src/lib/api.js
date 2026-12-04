// Thin fetch wrapper around the CSleaf REST API.
// Guests joining a shared project send their share token with every request.
const TOKEN_KEY = 'csleaf.guestToken';

export const getGuestToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
export const setGuestToken = (t) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

const authHeaders = () => (getGuestToken() ? { 'x-csleaf-token': getGuestToken() } : {});

async function request(path, options = {}) {
  const isForm = options.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...(options.body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders(),
    },
    body: options.body && !isForm ? JSON.stringify(options.body) : options.body,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.error) || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data && data.code;
    err.data = data;
    throw err;
  }
  return data;
}

/** Add the guest token to URLs that are loaded by <img>/<iframe>/fetch directly. */
const withToken = (url) => {
  const t = getGuestToken();
  return t ? `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(t)}` : url;
};

/**
 * Stream an AI answer (server-sent events). Resolves with the full text;
 * throws an Error with a user-facing message when the request fails.
 */
export async function streamAI(body, { onDelta, signal } = {}) {
  const res = await fetch('/api/ai/complete', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, code: data.code });
  }
  if (!res.body || !res.headers.get('content-type')?.includes('text/event-stream')) {
    throw new Error('AI response was not an event stream');
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buffer = '';
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += dec.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5));
        if (event.t === 'd' && typeof event.v === 'string') {
          text += event.v;
          onDelta?.(event.v);
        } else if (event.t === 'err') {
          throw Object.assign(new Error(event.v), { status: event.status, code: event.code });
        } else if (event.t === 'end') {
          const answer = typeof event.text === 'string' ? event.text : text;
          if (!answer.trim()) throw new Error('AI returned an empty response');
          return answer;
        }
      }
      if (done) throw new Error('AI response ended before it finished');
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** Extract {"search","replace"} from a ```fix block in the model's answer. */
export function parseFix(text) {
  const m = String(text || '').match(/```fix\s*\n([\s\S]*?)```/i) || String(text || '').match(/```json\s*\n\s*(\{[\s\S]*?"(?:search|replace)"[\s\S]*?\})\s*```/i);
  if (!m) return null;
  try {
    const j = JSON.parse(m[1]);
    if (typeof j.search === 'string' && typeof j.replace === 'string' && j.search) return { search: j.search, replace: j.replace };
  } catch { /* not a fix block */ }
  return null;
}

export const api = {
  // system
  texInfo: (force) => request(`/system/tex${force ? '?force=1' : ''}`),
  systemInfo: () => request('/system/info'),
  getSettings: () => request('/settings'),
  saveSettings: (patch) => request('/settings', { method: 'PUT', body: patch }),

  // AI
  aiConfig: () => request('/ai/config'),
  saveAiConfig: (patch) => request('/ai/config', { method: 'PUT', body: patch }),
  aiTest: (signal) => request('/ai/test', { method: 'POST', signal }),

  // templates
  templates: () => request('/templates'),
  templateDetail: (id) => request(`/templates/${id}/detail`),
  templateFile: (id, path) => request(`/templates/${id}/file?path=${encodeURIComponent(path)}`),
  templatePreviewUrl: (id) => `/api/templates/${id}/preview.pdf`,
  saveCustomTemplate: (projectId, body) => request('/templates/custom', { method: 'POST', body: { projectId, ...body } }),
  deleteCustomTemplate: (id) => request(`/templates/custom/${id}`, { method: 'DELETE' }),
  importTemplate: (file, name) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return request('/templates/import', { method: 'POST', body: fd });
  },

  // projects
  projects: () => request('/projects'),
  createProject: (body) => request('/projects', { method: 'POST', body }),
  importProject: (file, name) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return request('/projects/import', { method: 'POST', body: fd });
  },
  patchProject: (id, body) => request(`/projects/${id}`, { method: 'PATCH', body }),
  duplicateProject: (id) => request(`/projects/${id}/duplicate`, { method: 'POST' }),
  deleteProject: (id) => request(`/projects/${id}`, { method: 'DELETE' }),

  // sharing
  getShare: (id) => request(`/projects/${id}/share`),
  setShare: (id, mode, reset = false) => request(`/projects/${id}/share`, { method: 'POST', body: { mode, reset } }),
  shareInfo: (token) => request(`/share/${encodeURIComponent(token)}`),

  // files
  tree: (id) => request(`/projects/${id}/tree`),
  readFile: (id, path) => request(`/projects/${id}/file?path=${encodeURIComponent(path)}`),
  writeFile: (id, path, content) => request(`/projects/${id}/file`, { method: 'PUT', body: { path, content } }),
  createEntry: (id, path, type) => request(`/projects/${id}/file`, { method: 'POST', body: { path, type } }),
  renameEntry: (id, path, newName) => request(`/projects/${id}/file`, { method: 'PATCH', body: { path, newName } }),
  deleteEntry: (id, path) => request(`/projects/${id}/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' }),
  uploadFiles: (id, targetDir, files) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    fd.append('targetDir', targetDir || '');
    return request(`/projects/${id}/upload`, { method: 'POST', body: fd });
  },
  cleanProject: (id) => request(`/projects/${id}/clean`, { method: 'POST' }),
  openPdf: (id, file) => request(`/projects/${id}/open-pdf`, { method: 'POST', body: { file } }),

  bibEntries: (id, path) => request(`/projects/${id}/bib?path=${encodeURIComponent(path)}`),
  bibFetch: (id, input, target) => request(`/projects/${id}/bib/fetch`, { method: 'POST', body: { input, target } }),

  // diagnostics
  lint: (id) => request(`/projects/${id}/lint`),
  search: (id, q, opts = {}, signal) => request(`/projects/${id}/search?q=${encodeURIComponent(q)}${opts.regex ? '&regex=1' : ''}${opts.case ? '&case=1' : ''}${opts.word ? '&word=1' : ''}`, { signal }),

  // history
  history: (id) => request(`/projects/${id}/history`),
  historyFiles: (id, ts) => request(`/projects/${id}/history/files?ts=${ts}`),
  historyFile: (id, ts, path) => request(`/projects/${id}/history/file?ts=${ts}&path=${encodeURIComponent(path)}`),
  restoreSnapshot: (id, ts, paths) => request(`/projects/${id}/history/restore`, { method: 'POST', body: { ts, paths } }),
  snapshot: (id, reason) => request(`/projects/${id}/snapshot`, { method: 'POST', body: { reason } }),
  clearHistory: (id) => request(`/projects/${id}/history`, { method: 'DELETE' }),

  // compile
  compile: (id, body) => request(`/projects/${id}/compile`, { method: 'POST', body }),
  cancelCompile: (id) => request(`/projects/${id}/compile/cancel`, { method: 'POST' }),

  // synctex
  synctexView: (id, body) => request(`/projects/${id}/synctex/view`, { method: 'POST', body }),
  synctexEdit: (id, body) => request(`/projects/${id}/synctex/edit`, { method: 'POST', body }),

  // urls
  pdfUrl: (id, file, v) => withToken(`/api/projects/${id}/pdf?file=${encodeURIComponent(file)}&v=${v}`),
  rawUrl: (id, path, v) => withToken(`/api/projects/${id}/raw?path=${encodeURIComponent(path)}${v ? `&v=${v}` : ''}`),
  convertUrl: (id, path) => withToken(`/api/projects/${id}/convert?path=${encodeURIComponent(path)}`),
  exportUrl: (id) => `/api/projects/${id}/export`,
};
