'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { exists } = require('./orchestrator');

const PREVIEW_EXTS = ['.pdf', '.synctex.gz', '.synctex'];

/** TeX writes its output in the project root. Nested documents get distinct job names. */
function outputBase(rootFile) {
  const rel = path.posix.normalize(rootFile.replace(/\\/g, '/'));
  const stem = path.posix.basename(rel, path.posix.extname(rel));
  if (!rel.includes('/')) return stem;
  const key = crypto.createHash('sha1').update(rel).digest('hex').slice(0, 12);
  return `${stem}-${key}`;
}

function validPdf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const header = Buffer.alloc(5);
    const tail = Buffer.alloc(Math.min(size, 1024));
    fs.readSync(fd, header, 0, header.length, 0);
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    return header.toString('ascii') === '%PDF-' && tail.includes('%%EOF');
  } catch { return false; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** Keep the previous PDF and its SyncTeX map readable while TeX builds the next pair. */
function beginPreview(dir, base) {
  const cache = path.join(dir, '.preview-cache');
  fs.mkdirSync(cache, { recursive: true });
  const backup = fs.mkdtempSync(path.join(cache, 'latex-'));
  const moved = [];
  const oldFile = (ext) => path.join(backup, base + ext);
  const newFile = (ext) => path.join(dir, base + ext);
  const removeBackup = () => {
    try { fs.rmdirSync(backup); } catch { /* a locked backup may still be in use */ }
  };
  try {
    for (const ext of PREVIEW_EXTS) {
      if (!exists(newFile(ext))) continue;
      fs.renameSync(newFile(ext), oldFile(ext));
      moved.push(ext);
    }
  } catch (error) {
    for (const ext of moved) fs.renameSync(oldFile(ext), newFile(ext));
    removeBackup();
    throw error;
  }
  return {
    pdf: validPdf(oldFile('.pdf')) ? oldFile('.pdf') : null,
    finish(publish) {
      for (const ext of PREVIEW_EXTS) {
        if (!publish && moved.includes(ext)) fs.renameSync(oldFile(ext), newFile(ext));
        else {
          const file = publish ? oldFile(ext) : newFile(ext);
          try { fs.rmSync(file, { force: true }); } catch (error) {
            if (!publish) throw error;
          }
        }
      }
      removeBackup();
    },
  };
}

module.exports = { beginPreview, outputBase, validPdf };
