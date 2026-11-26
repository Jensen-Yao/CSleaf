// Monaco model helpers shared by the store and the editor pane.
import * as monaco from 'monaco-editor';

export const MODEL_URI = (path) => monaco.Uri.parse(path);
export const getModel = (path) => monaco.editor.getModel(MODEL_URI(path));
/** Monaco turns "a/b.tex" into the URI file:///a/b.tex — get the project path back. */
export const pathOfModel = (model) => decodeURIComponent(String(model.uri.path || '').replace(/^\/+/, ''));
export const pathOfEditor = (editor) => { const m = editor?.getModel(); return m ? pathOfModel(m) : null; };

export function applyMarkersFor(path, markers) {
  const model = getModel(path);
  if (model) monaco.editor.setModelMarkers(model, 'csleaf', markers);
}

export function clearMarkers(path) {
  const model = getModel(path);
  if (model) monaco.editor.setModelMarkers(model, 'csleaf', []);
}

export function disposeModel(path) {
  const model = getModel(path);
  if (!model) return;
  monaco.editor.setModelMarkers(model, 'csleaf', []);
  model.dispose();
}

/** Apply text edits to a file's model (quick fixes, AI fixes, drag & drop). */
export function applyEdits(path, edits) {
  const model = getModel(path);
  if (!model || !edits?.length) return false;
  model.pushEditOperations([], edits.map((e) => ({ range: e.range, text: e.text, forceMoveMarkers: true })), () => null);
  return true;
}

/** Insert text at the cursor of the editor showing `path` (uses window.__csleaf_editor). */
export function insertAtCursor(path, text) {
  const editor = window.__csleaf_editor;
  if (!editor || !text) return false;
  const model = editor.getModel();
  if (!model || pathOfModel(model) !== path) return false;
  editor.executeEdits('csleaf-insert', [{ range: editor.getSelection(), text, forceMoveMarkers: true }]);
  editor.focus();
  return true;
}
