'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const express = require('express');

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'csleaf-compile-'));
process.env.CSLEAF_WORKSPACE = workspace.split(path.sep).join('/');
const { router } = require('../routes/api');
const { WORKSPACE_DIR } = require('../config');
const projects = require('../services/projects');
const tex = require('../services/tex');
const { pdflatex, latexmk, synctex } = tex.detectTeX().engines;

const app = express();
app.use(express.json());
app.use('/api', router);
let server;
let url;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections?.();
  await closed;
  assert.equal(path.dirname(path.resolve(workspace)), path.resolve(os.tmpdir()));
  fs.rmSync(workspace, { recursive: true, force: true });
});

function example(body) {
  return `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
}

function project(name) {
  const { id } = projects.createProject({ name, compiler: 'pdflatex' });
  return projects.getProject(id);
}

function put(p, rel, source) {
  const file = path.join(p.dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source, 'utf8');
}

function compile(p, rootFile = p.mainFile, options = {}, onPhase) {
  return tex.compileProject(p, { rootFile, compiler: 'pdflatex', ...options }, onPhase);
}

async function request(p, route = '', { method = 'GET', body } = {}) {
  return fetch(`${url}/projects/${p.id}${route}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test('normalizes the workspace and updates the main document when moved or deleted', async () => {
  assert.equal(WORKSPACE_DIR, path.resolve(workspace));
  const p = project('Project roots');
  put(p, 'primary/paper.tex', example('Nested root.'));
  put(p, 'secondary.tex', example('Replacement root.'));
  const choose = await request(p, '', { method: 'PATCH', body: { mainFile: 'primary\\paper.tex' } });
  assert.equal(choose.status, 200);
  assert.equal((await choose.json()).mainFile, 'primary/paper.tex');

  const invalid = await request(p, '', { method: 'PATCH', body: { mainFile: 'missing.tex' } });
  assert.equal(invalid.status, 400);
  const rename = await request(p, '/file', { method: 'PATCH', body: { path: 'primary', newName: 'renamed' } });
  assert.equal(rename.status, 200);
  let tree = await (await request(p, '/tree')).json();
  assert.equal(tree.mainFile, 'renamed/paper.tex');
  assert.equal(tree.pdf, null);
  const remove = await request(p, '/file?path=renamed', { method: 'DELETE' });
  assert.equal(remove.status, 200);
  tree = await (await request(p, '/tree')).json();
  assert.match(tree.mainFile, /^(?:main|secondary)\.tex$/);
});

test('keeps the last good PDF and SyncTeX during and after a failed compile', { skip: !pdflatex }, async () => {
  const p = project('Retained preview');
  put(p, p.mainFile, example('The successfully typeset version.'));
  const succeeded = await compile(p);
  assert.equal(succeeded.ok, true, JSON.stringify(succeeded.log));
  const pdf = path.join(p.dir, succeeded.pdf);
  const sync = pdf.replace(/\.pdf$/, '.synctex.gz');
  const bytes = fs.readFileSync(pdf);
  const oldSync = fs.readFileSync(sync);
  assert.equal((await compile(p)).skipped, true);
  put(p, p.mainFile, example('An incomplete version. \\brokenCommand'));
  let presentedWhileCompiling;
  let mappedWhileCompiling;
  const failure = await compile(p, p.mainFile, {}, (phase) => {
    if (phase !== 'starting') return;
    presentedWhileCompiling = fs.readFileSync(tex.previewPath(p));
    if (synctex) mappedWhileCompiling = tex.synctexView(p, succeeded.pdf, p.mainFile, 3, 1);
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.retainedPdf, true);
  assert.equal(failure.pdf, succeeded.pdf);
  assert.ok(failure.log.errors.length > 0);
  assert.deepEqual(presentedWhileCompiling, bytes);
  if (synctex) assert.equal(mappedWhileCompiling.match, true);
  assert.deepEqual(fs.readFileSync(pdf), bytes);
  assert.deepEqual(fs.readFileSync(sync), oldSync);
  assert.equal((await compile(p)).skipped, undefined);
});

test('rebuilds a replaced PDF even if its size and mtime match a cached output', { skip: !pdflatex }, async () => {
  const p = project('Replaced output');
  put(p, p.mainFile, example('A valid document.'));
  const initial = await compile(p);
  assert.equal(initial.ok, true, JSON.stringify(initial.log));
  const pdf = path.join(p.dir, initial.pdf);
  const stat = fs.statSync(pdf);
  const bytes = fs.readFileSync(pdf);
  bytes[15] ^= 1;
  fs.writeFileSync(pdf, bytes);
  fs.utimesSync(pdf, stat.atime, stat.mtime);
  const rebuilt = await compile(p);
  assert.equal(rebuilt.ok, true);
  assert.equal(rebuilt.skipped, undefined);
});

test('serves separate PDFs for nested documents that share a filename', { skip: !pdflatex }, async () => {
  const p = project('Multiple documents');
  put(p, 'first/paper draft.tex', example('First PDF.'));
  put(p, 'second/paper draft.tex', example('Second PDF, independently compiled.'));
  const first = await compile(p, 'first/paper draft.tex');
  const second = await compile(p, 'second/paper draft.tex');
  assert.equal(first.ok, true, JSON.stringify(first.log));
  assert.equal(second.ok, true, JSON.stringify(second.log));
  assert.notEqual(first.pdf, second.pdf);
  assert.equal(second.rootFile, 'second/paper draft.tex');
  assert.equal((await compile(p, first.rootFile)).skipped, true);
  const changed = await request(p, '', { method: 'PATCH', body: { mainFile: second.rootFile } });
  assert.equal((await changed.json()).pdf, second.pdf);
  const httpPdf = await request(p, '/pdf');
  assert.equal(httpPdf.status, 200);
  assert.deepEqual(Buffer.from(await httpPdf.arrayBuffer()), fs.readFileSync(path.join(p.dir, second.pdf)));
});

test('invalidates the cache for compiler options and supports a forced latexmk build', { skip: !pdflatex || !latexmk }, async () => {
  const p = project('Latexmk mode');
  put(p, p.mainFile, example('A document with no shell commands.'));
  assert.equal((await compile(p)).ok, true);
  p.options = { shellEscape: true };
  const switched = await compile(p, p.mainFile, { compiler: 'latexmk' });
  assert.equal(switched.ok, true, switched.output);
  assert.deepEqual(switched.passes, ['latexmk']);
  assert.equal((await compile(p, p.mainFile, { compiler: 'latexmk' })).skipped, true);
  const forced = await compile(p, p.mainFile, { compiler: 'latexmk', force: true });
  assert.equal(forced.ok, true, forced.output);
  assert.deepEqual(forced.passes, ['latexmk']);
});
