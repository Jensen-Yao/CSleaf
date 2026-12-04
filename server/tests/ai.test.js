'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const express = require('express');

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'csleaf-ai-'));
process.env.CSLEAF_WORKSPACE = workspace;
const { router } = require('../routes/api');
const ai = require('../services/ai');

let upstreamReply;
let upstreamRequest;
const upstream = http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    upstreamRequest = { url: req.url, headers: req.headers, body: body && JSON.parse(body) };
    upstreamReply(res);
  });
});
const app = express();
app.use(express.json());
app.use('/api', router);
const server = http.createServer(app);
let upstreamUrl;
let appUrl;

async function listen(target) {
  target.listen(0, '127.0.0.1');
  await once(target, 'listening');
  return `http://127.0.0.1:${target.address().port}`;
}

before(async () => {
  [appUrl, upstreamUrl] = await Promise.all([listen(server), listen(upstream)]);
});

beforeEach(async () => {
  upstreamRequest = undefined;
  upstreamReply = (res) => { res.statusCode = 500; res.end(); };
  await configure({ provider: 'custom', baseUrl: `${upstreamUrl}/v1`, model: 'local-model', clearKey: true });
});

after(async () => {
  await Promise.all([server, upstream].map((target) => {
    const closed = once(target, 'close');
    target.close();
    target.closeAllConnections?.();
    return closed;
  }));
  const settings = path.join(workspace, 'settings.json');
  if (fs.existsSync(settings)) fs.unlinkSync(settings);
  fs.rmdirSync(workspace);
});

function post(route, body, { method = 'POST', signal } = {}) {
  return fetch(`${appUrl}/api/ai/${route}`, {
    method, signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

async function configure(patch) {
  const res = await post('config', patch, { method: 'PUT' });
  assert.equal(res.status, 200);
  return res.json();
}

async function complete(body = {}) {
  const res = await post('complete', { mode: 'ask', instruction: 'How do I cite this?', ...body });
  assert.equal(res.status, 200);
  return (await res.text()).split('\n').filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)));
}

function sse(res, ...frames) {
  res.setHeader('content-type', 'text/event-stream');
  res.end(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''));
}

test('normalizes endpoints and does not reuse a key for a different origin', async () => {
  const initial = await configure({
    provider: 'openai', baseUrl: 'https://api.openai.com/v1/chat/completions/', model: 'custom-id',
    apiKey: 'example-secret', usePreset: true,
  });
  assert.equal(initial.enabled, true);
  assert.equal(initial.model, 'custom-id');
  assert.equal(initial.baseUrl, 'https://api.openai.com/v1');
  assert.equal(initial.apiKey, undefined);
  assert.equal(initial.keyHint, '••••cret');
  assert.equal((await configure({ baseUrl: 'https://api.openai.com/v2' })).hasKey, true);

  const invalid = await post('config', { baseUrl: 'https://user:password@example.org' }, { method: 'PUT' });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'ai-invalid-url');
  const local = await configure({ provider: 'custom', baseUrl: `${upstreamUrl}/v1`, model: '' });
  assert.equal(local.hasKey, false);
  assert.equal(local.needsKey, false);
  assert.equal(local.enabled, false);
  assert.equal(ai.publicConfig().model, '');
});

test('discovers real model IDs and rejects invalid model catalogs', async () => {
  upstreamReply = (res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [{ id: 'another-model' }, { id: 'local-model' }, { id: 'local-model' }, null] }));
  };
  const listed = await post('test', {});
  assert.deepEqual(await listed.json(), { ok: true, models: ['another-model', 'local-model'], modelAvailable: true });
  assert.equal(upstreamRequest.url, '/v1/models');
  assert.equal(upstreamRequest.headers.authorization, undefined);

  upstreamReply = (res) => res.end('<html>Gateway homepage</html>');
  const invalid = await post('test', {});
  assert.equal(invalid.status, 502);
  assert.equal((await invalid.json()).code, 'ai-invalid-model-list');
});

test('preserves multibyte stream chunks and sends live context with conversation history', async () => {
  upstreamReply = (res) => {
    res.setHeader('content-type', 'text/event-stream');
    const data = Buffer.from(': keep-alive\r\n\r\ndata: {"choices":[\r\ndata: {"delta":{"content":"答案"}}]}\r\n\r\n');
    const split = data.indexOf(Buffer.from('答')) + 1;
    res.write(data.subarray(0, split));
    setImmediate(() => {
      res.write(data.subarray(split));
      res.end('data: [DONE]');
    });
  };
  const events = await complete({
    context: 'Unsaved text', path: 'main.tex', line: 9,
    history: [
      { role: 'system', content: 'Ignored role' },
      { role: 'user', content: 'Earlier question' },
      { role: 'assistant', content: 'Earlier answer' },
    ],
  });
  assert.deepEqual(events, [{ t: 'd', v: '答案' }, { t: 'end', text: '答案' }]);
  const { url, body } = upstreamRequest;
  assert.equal(url, '/v1/chat/completions');
  assert.equal(body.model, 'local-model');
  assert.equal(body.stream, true);
  assert.deepEqual(body.messages.slice(1, 3), [
    { role: 'user', content: 'Earlier question' },
    { role: 'assistant', content: 'Earlier answer' },
  ]);
  assert.match(body.messages.at(-1).content, /main\.tex:9.*\n<source>\nUnsaved text/);
});

test('reports interrupted streams and errors after partial text without a success event', async () => {
  const chunk = { choices: [{ delta: { content: 'Partial answer' } }] };
  upstreamReply = (res) => sse(res, chunk);
  const interrupted = await complete();
  assert.equal(interrupted[0].v, 'Partial answer');
  assert.equal(interrupted[1].code, 'ai-interrupted');
  assert.equal(interrupted.length, 2);

  await configure({ apiKey: 'private-test-key' });
  upstreamReply = (res) => sse(res, chunk, { error: { message: 'provider error for private-test-key' } });
  const failed = await complete();
  assert.equal(upstreamRequest.headers.authorization, 'Bearer private-test-key');
  assert.equal(failed[1].t, 'err');
  assert.equal(failed[1].code, 'ai-provider-error');
  assert.match(failed[1].v, /provider error for ••••/);
  assert.equal(failed.length, 2);
});

test('accepts a JSON completion and refuses redirects that could forward project contents', async () => {
  upstreamReply = (res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'Use \\cite.' }, finish_reason: 'stop' }] }));
  };
  const json = await complete();
  assert.deepEqual(json, [{ t: 'd', v: 'Use \\cite.' }, { t: 'end', text: 'Use \\cite.' }]);

  upstreamReply = (res) => {
    res.writeHead(307, { location: '/other-endpoint' });
    res.end();
  };
  const redirected = await complete({ context: 'Private project source' });
  assert.equal(upstreamRequest.url, '/v1/chat/completions');
  assert.equal(redirected[0].code, 'ai-redirect');
  assert.equal(redirected.length, 1);
});

test('rejects oversized selections before contacting the provider', async () => {
  const res = await post('complete', { mode: 'polish', selection: 'a'.repeat(12001) });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'ai-selection-too-long');
  assert.equal(upstreamRequest, undefined);
});

test('aborts the model request when the browser cancels', { timeout: 3000 }, async () => {
  const disconnected = new Promise((resolve) => {
    upstreamReply = (res) => {
      res.once('close', resolve);
      res.setHeader('content-type', 'text/event-stream');
      res.write('data: {"choices":[{"delta":{"content":"Pending"}}]}\n\n');
    };
  });
  const controller = new AbortController();
  const res = await post('complete', { instruction: 'Continue' }, { signal: controller.signal });
  await res.body.getReader().read();
  controller.abort();
  await disconnected;
});

test('aborts model discovery when the browser cancels', { timeout: 3000 }, async () => {
  let started;
  const connected = new Promise((resolve) => { started = resolve; });
  const disconnected = new Promise((resolve) => {
    upstreamReply = (res) => {
      res.once('close', resolve);
      started();
    };
  });
  const controller = new AbortController();
  const request = assert.rejects(post('test', {}, { signal: controller.signal }), { name: 'AbortError' });
  await connected;
  assert.equal(upstreamRequest.url, '/v1/models');
  controller.abort();
  await request;
  await disconnected;
});
