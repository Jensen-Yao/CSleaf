'use strict';
/**
 * AI assistant proxy. The API key lives only in the local settings file and
 * is never sent to the browser; the server streams the model's answer to the
 * UI as server-sent events. Works with any OpenAI-compatible endpoint.
 */
const fs = require('fs');
const path = require('path');
const { getSettings, saveSettings } = require('../config');
const files = require('./files');

const PRESETS = {
  zhipu: { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-flash', 'glm-4-plus', 'glm-4.5-flash', 'glm-4.5-air'], keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'], keyUrl: 'https://platform.deepseek.com/api_keys' },
  moonshot: { label: 'Kimi (Moonshot)', baseUrl: 'https://api.moonshot.cn/v1', models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-k2-0905-preview'], keyUrl: 'https://platform.moonshot.cn/console/api-keys' },
  dashscope: { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-long'], keyUrl: 'https://bailian.console.aliyun.com/' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'], keyUrl: 'https://platform.openai.com/api-keys' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', models: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet', 'google/gemini-flash-1.5'], keyUrl: 'https://openrouter.ai/keys' },
  siliconflow: { label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', models: ['Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-7B-Instruct'], keyUrl: 'https://cloud.siliconflow.cn/account/ak' },
  ollama: { label: 'Ollama（本地）', baseUrl: 'http://127.0.0.1:11434/v1', models: ['qwen2.5:7b', 'qwen2.5:14b', 'llama3.1:8b', 'deepseek-r1:8b'], keyUrl: 'https://ollama.com/download', noKey: true },
  custom: { label: '自定义（OpenAI 兼容）', baseUrl: '', models: [], keyUrl: '' },
};

const DEFAULT = { enabled: false, provider: '', baseUrl: '', model: '', apiKey: '' };
const MODES = new Set(['explain-error', 'explain-lint', 'polish', 'translate', 'explain-code', 'ask']);

function config() { return { ...DEFAULT, ...(getSettings().ai || {}) }; }

function publicConfig() {
  const c = config();
  return {
    // enabled as soon as a usable configuration exists — no separate switch to forget
    enabled: !!(c.baseUrl && (c.apiKey || isLocal(c.baseUrl))), provider: c.provider, baseUrl: c.baseUrl, model: c.model,
    hasKey: !!c.apiKey, keyHint: c.apiKey ? `••••${c.apiKey.slice(-4)}` : '', presets: PRESETS,
  };
}

function updateConfig(patch = {}) {
  const cur = config();
  const provider = patch.provider !== undefined ? String(patch.provider) : cur.provider;
  const next = {
    enabled: patch.enabled !== undefined ? !!patch.enabled : cur.enabled,
    provider,
    baseUrl: String(patch.baseUrl !== undefined ? patch.baseUrl : cur.baseUrl).trim().replace(/\/+$/, ''),
    model: String(patch.model !== undefined ? patch.model : cur.model).trim(),
    apiKey: patch.clearKey ? '' : (patch.apiKey ? String(patch.apiKey).trim() : cur.apiKey),
  };
  if (patch.usePreset && PRESETS[provider]) {
    if (!next.baseUrl || patch.baseUrl === undefined) next.baseUrl = PRESETS[provider].baseUrl;
    if (!next.model || !PRESETS[provider].models.includes(next.model)) next.model = PRESETS[provider].models[0] || next.model;
  }
  saveSettings({ ai: next });
  return publicConfig();
}

function isLocal(url) { return /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url); }

function assertConfigured() {
  const c = config();
  if (!c.baseUrl) throw Object.assign(new Error('尚未配置 AI 服务：请在「设置 → AI 助手」中选择服务商并填写 API Key'), { status: 409 });
  if (!c.apiKey && !isLocal(c.baseUrl)) throw Object.assign(new Error('尚未填写 API Key：请在「设置 → AI 助手」中填写'), { status: 409 });
  return c;
}

/** Stream a chat completion; onDelta receives text chunks. Resolves with the full text. */
async function chat({ messages, onDelta, signal, temperature = 0.3, timeoutMs = 120000 }) {
  const c = assertConfigured();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(`${c.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}) },
      body: JSON.stringify({ model: c.model || 'gpt-4o-mini', messages, stream: true, temperature }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`AI 服务返回 ${res.status}${txt ? `：${txt.slice(0, 240)}` : ''}`);
    }
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    if (res.body) {
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            const delta = j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.text ?? '';
            if (delta) { full += delta; if (onDelta) onDelta(delta); }
          } catch { /* keep-alive or partial line */ }
        }
      }
    }
    if (!full.trim()) throw new Error('AI 服务没有返回内容，请检查模型名称是否正确');
    return full;
  } catch (e) {
    if (ctrl.signal.aborted && !signal?.aborted) throw new Error('AI 请求超时，请稍后重试或更换模型');
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function test() {
  const c = assertConfigured();
  const res = await fetch(`${c.baseUrl}/models`, {
    signal: AbortSignal.timeout(15000),
    headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
  });
  if (!res.ok) throw new Error(`连接失败（HTTP ${res.status}）：请检查 API Key、网络或服务地址`);
  let models = [];
  try {
    const j = await res.json();
    models = (j.data || []).map((m) => m.id).filter(Boolean).slice(0, 40);
  } catch { /* some servers don't return JSON */ }
  return { ok: true, models };
}

// ---------- prompt building ----------
function readSnippet(project, p, line, radius = 12) {
  const abs = files.safePath(project, p);
  if (!abs) return null;
  let lines;
  try { lines = fs.readFileSync(abs, 'utf8').replace(/\r\n?/g, '\n').split('\n'); } catch { return null; }
  const at = Math.min(Math.max(parseInt(line, 10) || 1, 1), lines.length);
  const from = Math.max(1, at - radius);
  const to = Math.min(lines.length, at + radius);
  const text = lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(4)}| ${l}`).join('\n');
  return { from, at, text, total: lines.length, lines };
}

const LANG = { zh: '简体中文', en: 'English' };

function buildMessages(body, project) {
  const lang = LANG[body.lang] ? body.lang : 'zh';
  const L = LANG[lang];
  const mode = MODES.has(body.mode) ? body.mode : 'ask';
  const sys = [];
  const user = [];
  const selection = typeof body.selection === 'string' ? body.selection.slice(0, 12000) : '';

  if (mode === 'explain-error' || mode === 'explain-lint') {
    sys.push(`你是一位精通 LaTeX 排版与学术写作的助手，正在帮助作者修复 CSleaf 编辑器里的问题。请用${L}回答，简洁、直接、可操作。`,
      '按以下结构回答：**原因**（一两句话说明问题出在哪里）；**解决方法**（具体步骤）；**修改建议**。',
      '只有在能确定精确改法时，才在最后输出一个 ```fix 代码块，内容为 JSON：{"search": "源文件中逐字出现的片段", "replace": "替换后的片段"}（search 必须与源文件完全一致、尽量短且唯一）。不确定就不要输出 fix 块，也不要臆测未给出的内容。');
    const where = body.path ? `${body.path}${body.line ? `:${body.line}` : ''}` : '';
    user.push(`编译/检查信息：\n${body.message || ''}`);
    if (body.hint) user.push(`编辑器给出的提示：${body.hint}`);
    if (where) user.push(`位置：${where}`);
    const snip = body.path ? readSnippet(project, body.path, body.line, 14) : null;
    if (snip) user.push(`相关源码（第 ${snip.from}–${snip.from + snip.text.split('\n').length - 1} 行，问题在第 ${snip.at} 行）：\n\`\`\`latex\n${snip.text}\n\`\`\``);
    if (body.log) user.push(`编译日志节选：\n\`\`\`\n${String(body.log).slice(0, 3000)}\n\`\`\``);
    user.push(`请解释这个问题并给出修复方法（用${L}）。`);
  } else if (mode === 'polish') {
    sys.push(`你是一位学术写作编辑。润色用户给出的文字，使其更符合学术论文的表达（英文→更地道、简洁、准确的学术英语；中文→更规范的学术中文）。必须保留所有 LaTeX 命令、公式、\\cite/\\ref、表格结构与换行，只改写自然语言。只输出润色后的文字，不要解释，不要加代码块。`);
    user.push(selection);
  } else if (mode === 'translate') {
    sys.push(`你是一位学术翻译。中文→译为地道的英文学术表达；英文→译为简洁准确的中文。必须保留所有 LaTeX 命令、公式、\\cite/\\ref 与换行。只输出译文，不要解释，不要加代码块。`);
    user.push(selection);
  } else if (mode === 'explain-code') {
    sys.push(`你是一位 LaTeX 专家。用${L}简洁解释这段 LaTeX 代码的作用，并指出潜在问题（如有）。`);
    user.push(`\`\`\`latex\n${selection}\n\`\`\``);
  } else {
    sys.push(`你是一位精通 LaTeX 与学术写作的助手，在 CSleaf 编辑器中协助作者。用${L}回答，简洁、准确、可操作；涉及修改时给出可直接粘贴的 LaTeX。`);
    user.push(body.instruction ? String(body.instruction).slice(0, 4000) : '你好');
    if (selection) user.push(`相关选区：\n\`\`\`latex\n${selection}\n\`\`\``);
    else if (body.path) {
      const snip = readSnippet(project, body.path, body.line || 1, 30);
      if (snip) user.push(`当前文件 ${body.path} 的相关片段：\n\`\`\`latex\n${snip.text}\n\`\`\``);
    }
  }
  return { messages: [{ role: 'system', content: sys.join('\n') }, { role: 'user', content: user.join('\n\n') }], temperature: /polish|translate/.test(mode) ? 0.4 : 0.3 };
}

module.exports = { PRESETS, publicConfig, updateConfig, chat, test, buildMessages, readSnippet, MODES, ensureConfigured: assertConfigured };
