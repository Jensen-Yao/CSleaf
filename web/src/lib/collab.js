/**
 * Collaborative editing sessions (Yjs CRDT). One session per open text file of
 * a shared project; the server's room is the authority and writes to disk.
 * Loaded lazily — only needed when a project is shared.
 */
import * as Y from 'yjs';
import * as monaco from 'monaco-editor';
import { MonacoBinding } from 'y-monaco';
import * as syncProtocol from 'y-protocols/sync';
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from 'y-protocols/awareness';
import { createEncoder, writeVarUint, writeVarUint8Array, toUint8Array, length } from 'lib0/encoding';
import { createDecoder, readVarUint, readVarUint8Array } from 'lib0/decoding';
import { live, defaultUser } from './live.js';

const sessions = new Map(); // `${projectId}\u0000${path}` → session
let styleEl = null;

const keyOf = (projectId, path) => `${projectId}\u0000${path}`;

// ---- remote cursors (y-monaco renders the decorations, we supply the colours and name tags) ----
function renderCursorStyles(awareness) {
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'csleaf-yjs-cursors';
    document.head.appendChild(styleEl);
  }
  const rules = [`.yRemoteSelection { opacity: .32; }`];
  const esc = (s) => String(s).replace(/[&<>"'\\]/g, '').slice(0, 24);
  awareness.getStates().forEach((state, clientID) => {
    const user = state.user;
    if (!user || clientID === awareness.clientID) return;
    const color = /^#[0-9a-f]{6}$/i.test(user.color || '') ? user.color : '#34d399';
    const name = esc(user.name || '…');
    rules.push(`.yRemoteSelection-${clientID} { background: ${color}66; }`);
    rules.push(`.yRemoteSelectionHead-${clientID} { position: absolute; border-left: 2px solid ${color}; height: 100%; box-sizing: border-box; margin-left: -1px; }`);
    rules.push(`.yRemoteSelectionHead-${clientID}::before { content: "${name}"; position: absolute; top: -18px; left: -2px; background: ${color}; color: #06110c; font: 600 10.5px/15px var(--font-ui); padding: 0 5px; border-radius: 4px 4px 4px 0; white-space: nowrap; pointer-events: none; opacity: .92; }`);
  });
  styleEl.textContent = rules.join('\n');
}

function build(session) {
  const doc = new Y.Doc();
  const ytext = doc.getText('content');
  const awareness = new Awareness(doc);
  const user = live.user || defaultUser();
  awareness.setLocalStateField('user', { name: user.name, color: user.color });

  Object.assign(session, { doc, ytext, awareness, synced: false, textAtSync: null });

  doc.on('update', (update, origin) => {
    if (origin === 'remote') return;
    const enc = createEncoder();
    writeVarUint(enc, 0);
    syncProtocol.writeUpdate(enc, update);
    session.handle?.send(toUint8Array(enc));
  });
  awareness.on('update', ({ added, updated, removed }) => {
    const changed = added.concat(updated, removed);
    const enc = createEncoder();
    writeVarUint(enc, 1);
    writeVarUint8Array(enc, encodeAwarenessUpdate(awareness, changed));
    session.handle?.send(toUint8Array(enc));
  });
  awareness.on('change', () => renderCursorStyles(awareness));

  session.handle = live.join({
    projectId: session.projectId,
    path: session.path,
    clientId: doc.clientID,
    user: { name: user.name, color: user.color },
    onJoined: (info) => {
      session.mode = info.mode;
      if (session.epoch && session.epoch !== info.epoch) {
        // the server lost the room (restart / restore): keep our unsynced text, start from the server's copy
        session.pendingText = session.ytext.toString() !== session.textAtSync ? session.ytext.toString() : null;
        session.synced = false;
        rebuild(session);
      }
      session.epoch = info.epoch;
      session.emit('status', 'joining');
    },
    onBinary: (payload) => {
      try {
        const dec = createDecoder(payload);
        const type = readVarUint(dec);
        if (type === 0) {
          const enc = createEncoder();
          writeVarUint(enc, 0);
          const kind = syncProtocol.readSyncMessage(dec, enc, session.doc, 'remote');
          if (length(enc) > 1) session.handle.send(toUint8Array(enc));
          if (kind === 1 && !session.synced) {
            session.synced = true;
            if (session.pendingText != null && session.pendingText !== session.ytext.toString()) {
              const text = session.pendingText;
              session.doc.transact(() => { session.ytext.delete(0, session.ytext.length); session.ytext.insert(0, text); });
            }
            session.pendingText = null;
            session.textAtSync = session.ytext.toString();
            session.emit('synced');
          }
        } else if (type === 1) {
          applyAwarenessUpdate(session.awareness, readVarUint8Array(dec), 'remote');
        }
      } catch { /* malformed frame */ }
    },
    onStatus: (s) => session.emit('status', s),
    onError: (e) => session.emit('error', e),
  });
}

/** Replace the document after the server recreated the room (new epoch). */
function rebuild(session) {
  session.emit('stale');
  try { session.doc.destroy(); } catch { /* ignore */ }
  session.handle?.leave();
  build(session);
}

/** Get (or create) the collaborative session for a file. Call release() when done. */
export function getSession(projectId, path) {
  const key = keyOf(projectId, path);
  let s = sessions.get(key);
  if (!s) {
    s = {
      key, projectId, path, refs: 0, listeners: new Map(), epoch: null, mode: 'edit',
      on(event, fn) {
        if (!this.listeners.has(event)) this.listeners.set(event, new Set());
        this.listeners.get(event).add(fn);
        return () => this.listeners.get(event)?.delete(fn);
      },
      emit(event, arg) { for (const fn of this.listeners.get(event) || []) { try { fn(arg); } catch (e) { console.error(e); } } },
    };
    sessions.set(key, s);
    build(s);
  }
  s.refs++;
  return s;
}

export function release(session) {
  session.refs--;
  if (session.refs > 0) return;
  // keep the session a little so switching tabs does not resync every time
  setTimeout(() => {
    if (session.refs > 0 || !sessions.has(session.key)) return;
    closeSession(session.projectId, session.path);
  }, 30000);
}

export function closeSession(projectId, path) {
  const s = sessions.get(keyOf(projectId, path));
  if (!s) return;
  sessions.delete(s.key);
  s.handle?.leave();
  try { s.awareness?.destroy(); s.doc?.destroy(); } catch { /* ignore */ }
  s.emit('closed');
}

export function closeProjectSessions(projectId) {
  for (const s of [...sessions.values()]) if (s.projectId === projectId) closeSession(s.projectId, s.path);
}

/** The server reset all rooms of a project (history restore): drop our copies. */
export function resetProjectSessions(projectId) {
  for (const s of [...sessions.values()]) {
    if (s.projectId !== projectId) continue;
    s.refs = 0;
    sessions.delete(s.key);
    s.handle?.leave();
    try { s.awareness?.destroy(); s.doc?.destroy(); } catch { /* ignore */ }
    s.emit('closed');
  }
}

export function sessionFor(projectId, path) { return sessions.get(keyOf(projectId, path)); }

/**
 * Bind a Monaco editor to a session: text, remote cursors, and an undo manager
 * so local undo never reverts a collaborator's changes.
 * Returns { destroy }.
 */
export function bindEditor(session, editor, { readOnly = false } = {}) {
  const binding = new MonacoBinding(session.ytext, editor.getModel(), new Set([editor]), session.awareness);
  const undo = new Y.UndoManager(session.ytext, { trackedOrigins: new Set([binding]), captureTimeout: 400 });
  const cmds = [
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, () => undo.undo()),
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY, () => undo.redo()),
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, () => undo.redo()),
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.Backspace, () => undo.undo()),
  ];
  editor.updateOptions({ readOnly });
  // typing is blocked until the server copy has arrived
  return {
    binding,
    undo,
    setReadOnly: (v) => editor.updateOptions({ readOnly: v }),
    destroy() {
      for (const c of cmds) { if (typeof c === 'function') c(); else c?.dispose?.(); }
      undo.destroy();
      binding.destroy();
      try { session.awareness.setLocalStateField('selection', null); } catch { /* ignore */ }
    },
  };
}
