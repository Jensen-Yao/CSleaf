'use strict';
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const { WEB_DIST, ensureDirs, getSettings } = require('./config');
const api = require('./routes/api');
const collab = require('./services/collab');
const projects = require('./services/projects');

ensureDirs();
const settings = getSettings();
const PORT = Number(process.env.PORT || settings.port || 4513);
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '50mb' }));
app.use('/api', api.router);

// static frontend (built with `npm run build`)
app.use(express.static(WEB_DIST, {
  setHeaders(res, filePath) {
    // hashed assets may be cached forever, the shell must always be fresh
    res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(filePath) ? 'public, max-age=31536000, immutable' : 'no-cache');
  },
}));

// SPA fallback — Express 4 wildcard
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  const index = path.join(WEB_DIST, 'index.html');
  if (fs.existsSync(index)) return res.sendFile(index);
  res.status(200).send('<h1>CSleaf</h1><p>Frontend not built yet. Run <code>npm run setup</code> first.</p>');
});

// ---------------------------------------------------------------------
// WebSocket: collaboration + live events. Guests must present a share token.
// ---------------------------------------------------------------------
const wss = new WebSocketServer({ noServer: true });
const isLiteralHost = (req) => {
  const host = String(req.headers.host || '').split(':')[0].replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^[0-9a-f:]+$/.test(host);
};

function onUpgrade(req, socket, head, viaLan) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { socket.destroy(); return; }
  if (url.pathname !== '/ws' || !isLiteralHost(req)) { socket.destroy(); return; }
  const isOwner = !viaLan && LOOPBACK.has(req.socket.remoteAddress || '');
  let share = null;
  if (!isOwner) {
    const token = url.searchParams.get('token');
    share = token ? collab.resolveToken(token) : null;
    if (!share) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.auth = { isOwner, share };
    ws.viaLan = !!viaLan;
    wss.emit('connection', ws, req);
  });
}
wss.on('connection', (ws) => collab.handleConnection(ws));

collab.init({
  getProject: projects.getProject,
  listProjects: projects.listProjects,
  onFlush: api.onCollabFlush,
});

// ---------------------------------------------------------------------
// Listeners. The main server is loopback-only and never restarts; while a
// project is shared, a second entry point is opened on each LAN address.
// ---------------------------------------------------------------------
const main = http.createServer(app);
main.on('upgrade', (req, socket, head) => onUpgrade(req, socket, head, false));
let lanServers = new Map(); // address → http.Server

function banner() {
  console.log('');
  console.log('  🌿  CSleaf is running');
  console.log(`  →  http://127.0.0.1:${PORT}`);
  if (lanServers.size) {
    console.log('  ⤷  LAN sharing on:');
    for (const a of collab.lanAddresses()) if (lanServers.has(a.address)) console.log(`     http://${a.address}:${PORT}  (${a.name})`);
  }
  console.log('');
}

async function syncLan() {
  const want = collab.hasActiveShares() ? collab.lanAddresses().map((a) => a.address) : [];
  const have = [...lanServers.keys()];
  if (want.length === have.length && want.every((a) => have.includes(a))) return;
  for (const srv of lanServers.values()) {
    if (srv.closeAllConnections) srv.closeAllConnections();
    await new Promise((r) => srv.close(() => r()));
  }
  // close gracefully so queued notifications (e.g. "share-ended") get flushed; force after a grace period
  const lanClients = [...wss.clients].filter((c) => c.viaLan);
  for (const c of lanClients) { try { c.close(4000, 'LAN sharing stopped'); } catch { /* ignore */ } }
  if (lanClients.length) setTimeout(() => { for (const c of lanClients) { try { c.terminate(); } catch { /* ignore */ } } }, 1500);
  lanServers = new Map();
  for (const addr of want) {
    const srv = http.createServer(app);
    srv.on('upgrade', (req, socket, head) => onUpgrade(req, socket, head, true));
    const ok = await new Promise((resolve) => {
      const onError = (e) => { srv.off('error', onError); resolve(false); };
      srv.once('error', onError);
      srv.listen(PORT, addr, () => { srv.off('error', onError); resolve(true); });
    });
    if (ok) lanServers.set(addr, srv); else console.error(`  Could not open LAN address ${addr}:${PORT}`);
  }
  banner();
}

api.setShareListener(() => { syncLan().catch((e) => console.error('LAN listener update failed:', e.message)); });

function openBrowser(url) {
  const { spawn } = require('child_process');
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch { /* ignore */ }
}

(async () => {
  try {
    await collab.ready;
    collab.rebuildTokenCache();
    await new Promise((resolve, reject) => {
      const onError = (e) => { main.off('error', onError); reject(e); };
      main.once('error', onError);
      main.listen(PORT, '127.0.0.1', () => { main.off('error', onError); resolve(); });
    });
    await syncLan();
  } catch (e) {
    if (e.code === 'EADDRINUSE') console.error(`\n  Port ${PORT} is already in use — CSleaf is probably already running.\n`);
    else console.error('Failed to start:', e.message);
    process.exit(1);
  }
  banner();
  if (settings.autoOpenBrowser && !process.env.CSLEAF_NO_OPEN) openBrowser(`http://127.0.0.1:${PORT}`);
})();

// persist collaborative edits that are still in memory
process.on('exit', () => { try { collab.shutdown(); } catch { /* ignore */ } });
for (const sig of ['SIGINT', 'SIGBREAK', 'SIGTERM']) {
  process.on(sig, () => { try { collab.shutdown(); } catch { /* ignore */ } process.exit(0); });
}
