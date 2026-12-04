'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(process.env.CSLEAF_WORKSPACE || path.join(ROOT, 'workspace'));
const TEMPLATES_DIR = path.join(ROOT, 'templates');
const WEB_DIST = path.join(ROOT, 'web', 'dist');
const SETTINGS_FILE = path.join(WORKSPACE_DIR, 'settings.json');

// Files produced by TeX compilers / bibTeX / latexmk — hidden from the file tree
const BUILD_ARTIFACTS = new Set([
  '.aux', '.log', '.out', '.synctex.gz', '.fls', '.fdb_latexmk', '.bbl', '.blg',
  '.toc', '.lof', '.lot', '.nav', '.snm', '.vrb', '.bcf', '.run.xml', '.xdv',
  '.idx', '.ilg', '.ind', '.glo', '.gls', '.acn', '.acr', '.alg', '.spl', '.tif',
  '.loc', '.syncidx',
]);

const DEFAULT_SETTINGS = {
  texPath: '',            // optional manual path to a directory containing the engines
  compiler: 'latexmk',    // latexmk | pdflatex | xelatex | lualatex
  timeoutMs: 120000,      // compile timeout
  autoCompile: true,      // compile on save
  autoOpenBrowser: true,
  history: true,          // snapshot before each compile
  port: process.env.PORT || 4513,
  ai: { enabled: false, provider: '', baseUrl: '', model: '', apiKey: '' },
};

function ensureDirs() {
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
}

function loadSettings() {
  ensureDirs();
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return { ...DEFAULT_SETTINGS, ...raw, ai: { ...DEFAULT_SETTINGS.ai, ...(raw.ai || {}) } };
  } catch {
    return { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai } };
  }
}

let settingsCache = null;
function getSettings() {
  if (!settingsCache) settingsCache = loadSettings();
  return settingsCache;
}
function saveSettings(patch) {
  settingsCache = { ...getSettings(), ...patch };
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settingsCache, null, 2), 'utf8');
  return settingsCache;
}

/** Settings safe to hand to the browser — the AI key never leaves the server. */
function publicSettings() {
  const { ai, ...rest } = getSettings();
  return { ...rest, ai: { enabled: !!ai.enabled, provider: ai.provider, baseUrl: ai.baseUrl, model: ai.model, hasKey: !!ai.apiKey } };
}

module.exports = {
  ROOT, WORKSPACE_DIR, TEMPLATES_DIR, WEB_DIST, SETTINGS_FILE,
  BUILD_ARTIFACTS, DEFAULT_SETTINGS,
  ensureDirs, getSettings, saveSettings, publicSettings,
  isWin: os.platform() === 'win32',
};
