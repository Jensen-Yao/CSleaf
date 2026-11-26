'use strict';
/**
 * Real-time collaboration hub (Yjs CRDT over the app's WebSocket).
 *
 *  - one room per (project, text file); the server keeps the authoritative
 *    Y.Doc in memory, initialised from disk, and flushes it back (debounced)
 *  - clients exchange standard y-protocols sync / awareness messages; binary
 *    frames are prefixed with a 4-byte little-endian room id
 *  - share tokens grant LAN guests access to exactly one project, read-only
 *    or read-write; the host (loopback) is always the owner
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
// Yjs and its protocol packages are ESM-only — load them together (and only
// once: mixing the CommonJS and ESM builds of yjs breaks its instanceof checks)
// so Node 18 (CommonJS server) works too.
let Y = null;
let syncProtocol = null;
let awarenessProtocol = null;
let encoding = null;
let decoding = null;
const ready = Promise.all([
  import('yjs'), import('y-protocols/sync'), import('y-protocols/awareness'), import('lib0/encoding'), import('lib0/decoding'),
]).then(([y, s, a, enc, dec]) => {
  Y = y; syncProtocol = s; awarenessProtocol = a; encoding = enc; decoding = dec;
});

const AUTOFLUSH_MS = 400;
const IDLE_CLOSE_MS = 60 * 1000;
const COLLAB_EXTS = /\.(tex|bib|sty|cls|txt|md|markdown|tikz|cfg|def|clo|fd|ltx|dtx|csv|tsv|json|yaml|yml|lua|py|xml|html|css|js|bbx|cbx|bst)$/i;
const VIRTUAL_NIC = /virtual|vmware|virtualbox|hyperv|vethernet|wsl|docker|tailscale|zerotier|loopback|bluetooth|tap|tun|npcap|wan miniport/i;

const rooms = new Map();        // `${projectId}\u0000${path}` → room
const tokenCache = new Map();   // share token → projectId
let tokenCacheReady = false;
let roomSeq = 1;
let sockets = new Set();
const hooks = { getProject: null, onFlush: null, broadcast: null, touch: null };

const roomKey = (projectId, p) => `${projectId}\u0000${p}`;

function init(h) { Object.assign(hooks, h); }

// ---------- share tokens ----------
function rebuildTokenCache() {
  tokenCache.clear();
  for (const p of hooks.listProjects ? hooks.listProjects({ withMeta: true }) : []) {
    if (p.share && p.share.token) tokenCache.set(p.share.token, p.id);
  }
  tokenCacheReady = true;
}

function resolveToken(token) {
  if (!token || typeof token !== 'string' || token.length > 64) return null;
  if (!tokenCacheReady) rebuildTokenCache();
  let projectId = tokenCache.get(token);
  if (!projectId) {
    rebuildTokenCache();
    projectId = tokenCache.get(token);
  }
  if (!projectId) return null;
  const project = hooks.getProject && hooks.getProject(projectId);
  if (!project || !project.share || project.share.token !== token) return null;
  return { projectId, mode: project.share.mode === 'view' ? 'view' : 'edit' };
}

function hasActiveShares() {
  if (!tokenCacheReady) rebuildTokenCache();
  return tokenCache.size > 0;
}

// ---------- rooms ----------
function getRoom(project, rel) {
  const key = roomKey(project.id, rel);
  let room = rooms.get(key);
  if (room) {
    room.lastActive = Date.now();
    if (room.idleTimer) { clearTimeout(room.idleTimer); room.idleTimer = null; }
    return room;
  }
  const abs = path.join(project.dir, rel);
  const doc = new Y.Doc();
  const ytext = doc.getText('content');
  let initial = '';
  try { initial = fs.readFileSync(abs, 'utf8'); } catch { /* new file */ }
  if (initial) ytext.insert(0, initial);

  room = {
    key, projectId: project.id, path: rel, abs, doc, ytext,
    awareness: new awarenessProtocol.Awareness(doc),
    epoch: crypto.randomBytes(6).toString('hex'),
    rid: roomSeq++,
    sockets: new Set(), flushTimer: null, idleTimer: null, dirty: false, lastActive: Date.now(),
  };
  doc.on('update', (update, origin) => {
    room.dirty = true;
    scheduleFlush(room);
    const frame = syncFrame(room.rid, (enc) => syncProtocol.writeUpdate(enc, update));
    for (const sock of room.sockets) if (sock !== origin && sock.readyState === 1) sock.send(frame);
  });
  room.awareness.on('update', ({ added, updated, removed }) => {
    const changed = added.concat(updated, removed);
    const frame = awarenessFrame(room.rid, awarenessProtocol.encodeAwarenessUpdate(room.awareness, changed));
    for (const sock of room.sockets) if (sock.readyState === 1) sock.send(frame);
  });
  rooms.set(key, room);
  return room;
}

/**
 * Binary frame = [uint32 LE room id][y-websocket message].
 * Message = [type 0 = sync][sync message from y-protocols]  or
 *           [type 1 = awareness][length-prefixed awareness update]
 */
function syncFrame(rid, write) {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 0);
  write(enc);
  return prepend(rid, encoding.toUint8Array(enc));
}

function awarenessFrame(rid, update) {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 1);
  encoding.writeVarUint8Array(enc, update);
  return prepend(rid, encoding.toUint8Array(enc));
}

function prepend(rid, u8) {
  const buf = Buffer.allocUnsafe(4 + u8.byteLength);
  buf.writeUInt32LE(rid >>> 0, 0);
  Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).copy(buf, 4);
  return buf;
}

function sendJson(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcastJson(obj) {
  const data = JSON.stringify(obj);
  for (const ws of sockets) if (ws.readyState === 1) ws.send(data);
}

function broadcastProject(projectId, obj) {
  const data = JSON.stringify(obj);
  for (const ws of sockets) {
    if (ws.readyState !== 1) continue;
    if ((ws.rooms && [...ws.rooms.values()].some((r) => r.projectId === projectId)) || (ws.watches && ws.watches.has(projectId))) ws.send(data);
  }
}

function scheduleFlush(room) {
  if (room.flushTimer) return;
  room.flushTimer = setTimeout(() => { room.flushTimer = null; flush(room); }, AUTOFLUSH_MS);
}

function flush(room) {
  if (room.flushTimer) { clearTimeout(room.flushTimer); room.flushTimer = null; }
  if (!room.dirty) return false;
  const text = room.ytext.toString();
  try {
    fs.mkdirSync(path.dirname(room.abs), { recursive: true });
    fs.writeFileSync(room.abs, text, 'utf8');
  } catch { return false; }
  room.dirty = false;
  if (hooks.onFlush) hooks.onFlush(room);
  return true;
}

function scheduleIdleClose(room) {
  if (room.idleTimer) return;
  room.idleTimer = setTimeout(() => {
    room.idleTimer = null;
    if (room.sockets.size === 0) destroyRoom(room);
  }, IDLE_CLOSE_MS);
}

function destroyRoom(room) {
  flush(room);
  if (room.flushTimer) clearTimeout(room.flushTimer);
  if (room.idleTimer) clearTimeout(room.idleTimer);
  try { room.doc.destroy(); } catch { /* ignore */ }
  rooms.delete(room.key);
}

function flushProject(projectId) {
  let any = false;
  for (const room of rooms.values()) if (room.projectId === projectId && flush(room)) any = true;
  return any;
}

/** Close rooms for a deleted / renamed path and tell clients about it. */
function closePath(projectId, rel, event) {
  for (const room of [...rooms.values()]) {
    if (room.projectId !== projectId) continue;
    if (room.path !== rel && !room.path.startsWith(`${rel}/`)) continue;
    for (const sock of room.sockets) {
      room.sockets.delete(sock);
      sock.rooms.delete(room.rid);
    }
    destroyRoom(room);
  }
  broadcastProject(projectId, { t: event || 'file-removed', projectId, path: rel });
}

/** Close every room of a project (sharing stopped, project deleted, server shutting down). */
function closeProjectRooms(projectId, event) {
  for (const room of [...rooms.values()]) {
    if (room.projectId !== projectId) continue;
    for (const sock of room.sockets) {
      room.sockets.delete(sock);
      sock.rooms.delete(room.rid);
    }
    destroyRoom(room);
  }
  broadcastProject(projectId, { t: event || 'share-ended', projectId });
}

/** Number of connected sockets editing or watching a project. */
function audience(projectId) {
  let n = 0;
  for (const ws of sockets) {
    if (ws.readyState !== 1) continue;
    if ((ws.watches && ws.watches.has(projectId)) || (ws.rooms && [...ws.rooms.values()].some((r) => r.projectId === projectId))) n++;
  }
  return n;
}

/** Append text to a file whether or not a room has it open (all clients see it live). */
function appendToFile(project, rel, text) {
  const room = rooms.get(roomKey(project.id, rel));
  if (room) {
    room.doc.transact(() => { room.ytext.insert(room.ytext.length, text); }, 'server');
    flush(room);
    return;
  }
  const abs = path.join(project.dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.appendFileSync(abs, text, 'utf8');
}

// ---------- presence ----------
function sanitizeUser(user) {
  const name = String((user && user.name) || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24) || 'Guest';
  const color = /^#[0-9a-f]{6}$/i.test((user && user.color) || '') ? user.color : '#34d399';
  return { name, color };
}

function presenceFor(projectId) {
  const seen = new Set();
  const users = [];
  for (const ws of sockets) {
    if (ws.readyState !== 1 || !ws.rooms) continue;
    const inProject = [...ws.rooms.values()].find((r) => r.projectId === projectId);
    if (!inProject || seen.has(ws.presenceId)) continue;
    seen.add(ws.presenceId);
    users.push({ id: ws.presenceId, ...ws.user, file: inProject.path, owner: !!ws.auth.isOwner });
  }
  return users;
}

function announcePresence(projectId) {
  broadcastProject(projectId, { t: 'presence', projectId, users: presenceFor(projectId) });
}

// ---------- socket handling ----------
function handleConnection(ws) {
  ws.rooms = new Map();          // rid → room
  ws.watches = new Set();
  ws.presenceId = crypto.randomBytes(4).toString('hex');
  ws.user = sanitizeUser(null);
  sockets.add(ws);
  sendJson(ws, { t: 'hello' });

  ws.on('message', (data, isBinary) => {
    try {
      if (isBinary) return onBinary(ws, data);
      const text = Array.isArray(data) ? Buffer.concat(data) : data;
      if (text.length > 64 * 1024) return;
      let msg;
      try { msg = JSON.parse(text.toString('utf8')); } catch { return; }
      onJson(ws, msg);
    } catch (e) { /* never let one bad message kill the socket */ }
  });

  ws.on('close', () => {
    sockets.delete(ws);
    const projects = new Set([...ws.watches]);
    for (const room of ws.rooms.values()) {
      room.sockets.delete(ws);
      if (ws.yClientId) {
        try { awarenessProtocol.removeAwarenessStates(room.awareness, [ws.yClientId], null); } catch { /* ignore */ }
      }
      projects.add(room.projectId);
      if (room.sockets.size === 0) scheduleIdleClose(room);
    }
    ws.rooms.clear();
    for (const pid of projects) announcePresence(pid);
  });

  ws.on('error', () => { try { ws.terminate(); } catch { /* ignore */ } });
}

function onJson(ws, msg) {
  const auth = ws.auth || { isOwner: false };
  const canAccess = (projectId) => auth.isOwner || (auth.share && auth.share.projectId === projectId);
  switch (msg.t) {
    case 'ping': return sendJson(ws, { t: 'pong', ts: Date.now() });
    case 'join': {
      const { projectId } = msg;
      const rel = String(msg.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
      if (!projectId || !rel || rel.includes('..') || !COLLAB_EXTS.test(rel)) return sendJson(ws, { t: 'err', ref: msg.ref, message: 'bad-request' });
      if (!canAccess(projectId)) return sendJson(ws, { t: 'err', ref: msg.ref, message: 'forbidden' });
      const project = hooks.getProject && hooks.getProject(projectId);
      if (!project) return sendJson(ws, { t: 'err', ref: msg.ref, message: 'project-not-found' });
      const room = getRoom(project, rel);
      if (ws.user && msg.user) ws.user = sanitizeUser(msg.user);
      ws.rooms.set(room.rid, room);
      room.sockets.add(ws);
      ws.yClientId = Number.isInteger(msg.clientId) ? msg.clientId : ws.yClientId;

      sendJson(ws, {
        t: 'joined', ref: msg.ref, projectId, path: rel, rid: room.rid, epoch: room.epoch,
        mode: auth.isOwner ? 'edit' : auth.share.mode,
      });
      // handshake: ask for the client's state, send ours, then who else is here
      ws.send(syncFrame(room.rid, (enc) => syncProtocol.writeSyncStep1(enc, room.doc)));
      ws.send(syncFrame(room.rid, (enc) => syncProtocol.writeSyncStep2(enc, room.doc)));
      const stateIds = Array.from(room.awareness.getStates().keys());
      if (stateIds.length) ws.send(awarenessFrame(room.rid, awarenessProtocol.encodeAwarenessUpdate(room.awareness, stateIds)));
      announcePresence(projectId);
      return undefined;
    }
    case 'leave': {
      const room = ws.rooms.get(msg.rid);
      if (!room) return undefined;
      ws.rooms.delete(msg.rid);
      room.sockets.delete(ws);
      if (ws.yClientId) { try { awarenessProtocol.removeAwarenessStates(room.awareness, [ws.yClientId], null); } catch { /* ignore */ } }
      if (room.sockets.size === 0) scheduleIdleClose(room);
      announcePresence(room.projectId);
      return undefined;
    }
    case 'watch': {
      if (!canAccess(msg.projectId)) return sendJson(ws, { t: 'err', message: 'forbidden' });
      if (msg.user) ws.user = sanitizeUser(msg.user);
      ws.watches.add(msg.projectId);
      return sendJson(ws, { t: 'presence', projectId: msg.projectId, users: presenceFor(msg.projectId) });
    }
    case 'unwatch': ws.watches.delete(msg.projectId); return undefined;
    default: return undefined;
  }
}

function onBinary(ws, data) {
  if (data.length < 5) return;
  const rid = data.readUInt32LE(0);
  const room = ws.rooms.get(rid);
  if (!room) return;
  const payload = new Uint8Array(data.buffer, data.byteOffset + 4, data.byteLength - 4);
  if (process.env.CSLEAF_DEBUG_WS) console.log('[ws ←]', rid, 'type', payload[0], 'bytes', Buffer.from(payload).toString('hex').slice(0, 120));
  const dec = decoding.createDecoder(payload);
  const type = decoding.readVarUint(dec);
  if (type === 0) {
    // sync: the reply (if any) is written into enc as a complete sync message
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    // read-only guests receive the document but cannot change it
    if (ws.auth && !ws.auth.isOwner && ws.auth.share && ws.auth.share.mode === 'view') return;
    try {
      syncProtocol.readSyncMessage(dec, enc, room.doc, ws);
      if (encoding.length(enc) > 1) ws.send(prepend(rid, encoding.toUint8Array(enc)));
    } catch (e) { if (process.env.CSLEAF_DEBUG_WS) console.log('[ws] bad sync message', e.message); }
  } else if (type === 1) {
    try { awarenessProtocol.applyAwarenessUpdate(room.awareness, decoding.readVarUint8Array(dec), ws); } catch { /* malformed */ }
  }
}

// ---------- LAN addresses (best candidate first) ----------
function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces() || {};
  for (const [name, list] of Object.entries(ifaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      out.push({ name, address: a.address, virtual: VIRTUAL_NIC.test(name) });
    }
  }
  out.sort((a, b) => Number(a.virtual) - Number(b.virtual));
  return out;
}

function shutdown() {
  for (const room of rooms.values()) destroyRoom(room);
}

function stats() {
  return { rooms: rooms.size, sockets: sockets.size, shares: tokenCache.size };
}

module.exports = {
  ready, init, handleConnection, flushProject, closePath, closeProjectRooms, appendToFile, audience,
  resolveToken, rebuildTokenCache, hasActiveShares, lanAddresses,
  broadcastProject, shutdown, stats,
};
