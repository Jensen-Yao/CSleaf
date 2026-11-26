/**
 * Always-on WebSocket to the local server: compile events, presence and file
 * changes for the open project. Reconnects by itself and (when collaboration
 * is active) re-joins every room after a drop.
 *
 * Binary frames are [uint32 LE room id][y-websocket message]; each room a
 * socket participates in gets its own id from the server.
 */
class Live {
  constructor() {
    this.ws = null;
    this.status = 'idle'; // idle | connecting | online | offline
    this.handlers = new Map();   // type → Set<fn>
    this.statusHandlers = new Set();
    this.handles = new Map();    // hid → handle
    this.ridMap = new Map();     // rid → handle
    this.nextHid = 1;
    this.retries = 0;
    this.pongAt = 0;
    this.pingTimer = null;
    this.user = null;            // {name, color} for presence
    this.watched = new Set();    // project ids to receive events for
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }
  onStatus(fn) { this.statusHandlers.add(fn); return () => this.statusHandlers.delete(fn); }

  setStatus(s) {
    if (s === this.status) return;
    this.status = s;
    for (const fn of this.statusHandlers) { try { fn(s); } catch { /* ignore */ } }
  }

  token() {
    try { return localStorage.getItem('csleaf.guestToken') || ''; } catch { return ''; }
  }

  /** Stop / resume reconnecting (a guest whose share ended must not keep retrying). */
  pause() { this.paused = true; }
  resume() { this.paused = false; }

  connect() {
    if (this.paused) return;
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    clearTimeout(this.pingTimer);
    this.setStatus(this.retries ? 'offline' : 'connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const token = this.token();
    let ws;
    try {
      ws = new WebSocket(`${proto}://${location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`);
    } catch { this.scheduleReconnect(); return; }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      this.retries = 0;
      this.setStatus('online');
      this.pongAt = Date.now();
      // re-join everything that was open before the drop
      for (const h of this.handles.values()) this.sendJoin(h);
      for (const pid of this.watched) this.send({ t: 'watch', projectId: pid, user: this.user || defaultUser() });
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (ws.readyState !== 1) return;
        if (Date.now() - this.pongAt > 45000) { try { ws.close(); } catch { /* ignore */ } return; }
        this.send({ t: 'ping' });
      }, 15000);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        const type = msg.t || msg.type;
        if (type === 'pong') { this.pongAt = Date.now(); return; }
        if (type === 'joined' && msg.ref != null) {
          const h = this.handles.get(msg.ref);
          if (h) {
            if (h.rid != null) this.ridMap.delete(h.rid);
            h.rid = msg.rid;
            this.ridMap.set(msg.rid, h);
            h.onJoined?.(msg);
          }
          return;
        }
        if (type === 'err' && msg.ref != null) {
          const h = this.handles.get(msg.ref);
          if (h) h.onError?.(msg);
          return;
        }
        const set = this.handlers.get(type);
        if (set) for (const fn of set) { try { fn(msg); } catch (e) { console.error(e); } }
        return;
      }
      const buf = new Uint8Array(ev.data);
      if (buf.byteLength < 5) return;
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const rid = dv.getUint32(0, true);
      const h = this.ridMap.get(rid);
      if (h) h.onBinary?.(buf.subarray(4));
    };
    ws.onclose = (ev) => {
      clearInterval(this.pingTimer);
      this.ridMap.clear();
      for (const h of this.handles.values()) h.onStatus?.('offline');
      if (ev.code === 4001 || ev.code === 4403) { this.setStatus('idle'); return; } // not allowed
      this.setStatus('offline');
      this.scheduleReconnect();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  scheduleReconnect() {
    if (this.paused) { this.setStatus('idle'); return; }
    if (!this.handles.size && !this.handlers.size && this.retries > 2) { this.setStatus('idle'); return; }
    const delay = Math.min(500 * 2 ** this.retries, 8000);
    this.retries++;
    setTimeout(() => this.connect(), delay);
  }

  send(obj) {
    if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; }
    return false;
  }

  sendJoin(h) {
    if (!this.user) this.user = defaultUser();
    this.send({ t: 'join', ref: h.hid, projectId: h.projectId, path: h.path, clientId: h.clientId, user: this.user });
  }

  /** Join a collaborative room. Returns a handle; onJoined/onBinary/onStatus are callbacks. */
  join({ projectId, path, clientId, onJoined, onBinary, onStatus, onError }) {
    this.connect();
    const h = { hid: this.nextHid++, projectId, path, clientId, rid: null, onJoined, onBinary, onStatus, onError };
    this.handles.set(h.hid, h);
    if (this.ws?.readyState === 1) this.sendJoin(h);
    return {
      send: (u8) => {
        if (h.rid == null || this.ws?.readyState !== 1) return false;
        const out = new Uint8Array(4 + u8.byteLength);
        new DataView(out.buffer).setUint32(0, h.rid, true);
        out.set(u8, 4);
        this.ws.send(out);
        return true;
      },
      leave: () => {
        this.handles.delete(h.hid);
        if (h.rid != null) { this.ridMap.delete(h.rid); this.send({ t: 'leave', rid: h.rid }); }
      },
      get rid() { return h.rid; },
    };
  }

  watch(projectId) {
    this.watched.add(projectId);
    this.connect();
    this.send({ t: 'watch', projectId, user: this.user || defaultUser() }); // sent again by onopen if the socket is still connecting
  }
  unwatch(projectId) { this.watched.delete(projectId); this.send({ t: 'unwatch', projectId }); }

  setUser(user) { this.user = user; }
}

const PALETTE = ['#34d399', '#60a5fa', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c', '#22d3ee', '#f87171', '#4ade80', '#e879f9'];

/** Stable identity for presence: a display name and a colour kept in localStorage. */
export function defaultUser(fallbackName = '我') {
  let name = '';
  let color = '';
  try {
    name = localStorage.getItem('csleaf.userName') || '';
    color = localStorage.getItem('csleaf.userColor') || '';
  } catch { /* ignore */ }
  if (!color) {
    color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    try { localStorage.setItem('csleaf.userColor', color); } catch { /* ignore */ }
  }
  return { name: name || fallbackName, color };
}

export function setUserName(name) {
  try { localStorage.setItem('csleaf.userName', name); } catch { /* ignore */ }
  live.setUser({ ...defaultUser(), name });
}

export const live = new Live();
