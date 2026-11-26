import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { api, streamAI } from '../lib/api';
import { CheckIcon, AlertIcon, RefreshIcon, CopyIcon, SparklesIcon } from './Icons.jsx';
import { setUserName } from '../lib/live.js';
import HelpButton from './HelpButton.jsx';

const COMPILER_INFO = [
  { id: 'latexmk', rec: true, desc: { zh: '推荐：自动选择引擎（中文自动用 xelatex）、多轮编译、自动运行参考文献。不确定就选它', en: 'Recommended: picks the engine (Chinese → xelatex), reruns as needed and runs BibTeX' } },
  { id: 'pdflatex', desc: { zh: '最经典的引擎，纯英文文档够用；交叉引用需要手动多编译几次', en: 'The classic engine, fine for English-only documents; rerun manually for cross-references' } },
  { id: 'xelatex', zh: true, desc: { zh: '写中文论文选这个，直接使用系统里安装的字体', en: 'For Chinese documents; uses the fonts installed on your system' } },
  { id: 'lualatex', desc: { zh: '新一代引擎，兼容大多数现代宏包，速度稍慢', en: 'The modern engine, supports most current packages, slightly slower' } },
];

export default function SettingsModal() {
  const t = useStore(s => s.t);
  const tr = useStore(s => s.tr);
  const lang = useStore(s => s.lang);
  const closeModal = useStore(s => s.closeModal);
  const theme = useStore(s => s.theme);
  const setTheme = useStore(s => s.setTheme);
  const setLang = useStore(s => s.setLang);
  const editorPrefs = useStore(s => s.editor);
  const setEditorPref = useStore(s => s.setEditorPref);
  const prefs = useStore(s => s.prefs);
  const setPref = useStore(s => s.setPref);
  const toast = useStore(s => s.toast);
  const isGuest = useStore(s => s.isGuest);
  const systemInfo = useStore(s => s.systemInfo);
  const project = useStore(s => s.project);
  const settingsTab = useStore(s => s.settingsTab);
  const [tab, setTab] = useState(isGuest ? 'editor' : settingsTab);
  const [server, setServer] = useState(null);
  const [texInfo, setTexInfo] = useState(useStore.getState().texInfo);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => { if (!isGuest) setTab(settingsTab); }, [settingsTab, isGuest]);
  useEffect(() => {
    if (!isGuest) api.getSettings().then(setServer);
    setTexInfo(useStore.getState().texInfo);
  }, []);

  async function save() {
    if (isGuest) return;
    try {
      const saved = await api.saveSettings({
        texPath: server.texPath,
        timeoutMs: Number(server.timeoutMs),
        autoCompile: server.autoCompile,
        autoOpenBrowser: server.autoOpenBrowser,
        history: server.history,
      });
      useStore.setState({ serverSettings: saved });
    } catch (e) { toast(e.message, 'error'); }
  }

  async function redetect() {
    await save();
    const info = await api.texInfo(true);
    setTexInfo(info);
    useStore.setState({ texInfo: info });
  }

  const TABS = [
    ...(!isGuest ? [['compile', tr('编译', 'Compile')]] : []),
    ['editor', tr('编辑器', 'Editor')],
    ['appearance', tr('外观', 'Appearance')],
    ...(!isGuest ? [['ai', tr('AI 助手', 'AI')]] : []),
    ['about', tr('关于', 'About')],
  ];

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="modal settings-modal">
        <div className="settings-layout">
          <aside className="settings-nav">
            <div className="settings-nav-title">CSleaf · {tr('设置', 'Settings')}</div>
            {TABS.map(([id, label]) => (
              <button key={id} className={`settings-nav-item ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>
            ))}
            <div className="settings-nav-help">
              <HelpButton context={tab === 'ai' ? 'ai' : tab === 'compile' ? 'compilers' : 'settings'} size={13} />
              <span>{tr('关于这些设置', 'About these settings')}</span>
            </div>
          </aside>
          <div className="settings-content">
            {tab === 'compile' && server && <CompileTab {...{ server, setServer, texInfo, showAdvanced, setShowAdvanced, redetect, tr, t, toast }} />}
            {tab === 'editor' && (
              <>
                <div className="form-row">
                  <label>{t('fontSize')}: {editorPrefs.fontSize}px</label>
                  <input type="range" min={11} max={22} value={editorPrefs.fontSize} onChange={e => setEditorPref({ fontSize: Number(e.target.value) })} style={{ width: 220 }} />
                </div>
                <CheckRow label={t('wordWrap')} checked={editorPrefs.wordWrap} onChange={v => setEditorPref({ wordWrap: v })} />
                <CheckRow label={t('minimap')} checked={editorPrefs.minimap} onChange={v => setEditorPref({ minimap: v })} />
                <div style={{ height: 1, background: 'var(--border)' }} />
                <CheckRow label={tr('实时规则检查（保存/编译后刷新波浪线）', 'Rule checker (squiggles refreshed after save/compile)')} checked={prefs.lint} onChange={v => { setPref('lint', v); if (v) useStore.getState().refreshDiagnostics(); }} />
                <CheckRow label={tr('手动编译后让 PDF 自动定位到光标处', 'After a manual compile, scroll the PDF to the cursor')} checked={prefs.autoSync} onChange={v => setPref('autoSync', v)} />
                <CheckRow label={tr('PDF 夜间模式（反色显示）', 'PDF night mode (inverted)')} checked={prefs.pdfDark} onChange={v => setPref('pdfDark', v)} />
                <div className="settings-hint">
                  {tr('提示：Ctrl+F 查找、Ctrl+H 替换、Ctrl+Shift+F 全项目搜索、Alt+1…5 切换布局、右键菜单里有更多操作。',
                      'Tips: Ctrl+F find, Ctrl+H replace, Ctrl+Shift+F project search, Alt+1…5 layouts, right-click for more.')}
                </div>
              </>
            )}
            {tab === 'appearance' && (
              <>
                <div className="form-row">
                  <label>{t('theme')}</label>
                  <div className="theme-cards">
                    <button className={`theme-card ${theme === 'dark' ? 'selected' : ''}`} onClick={() => setTheme('dark')}>
                      <div className="theme-preview dark-p"><span /><span /><span /></div><span>{t('dark')}</span>
                    </button>
                    <button className={`theme-card ${theme === 'light' ? 'selected' : ''}`} onClick={() => setTheme('light')}>
                      <div className="theme-preview light-p"><span /><span /><span /></div><span>{t('light')}</span>
                    </button>
                  </div>
                </div>
                <div className="form-row">
                  <label>{t('language')}</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className={`btn ${lang === 'zh' ? 'primary' : ''}`} onClick={() => setLang('zh')}>中文</button>
                    <button className={`btn ${lang === 'en' ? 'primary' : ''}`} onClick={() => setLang('en')}>English</button>
                  </div>
                </div>
                {!isGuest && <NameRow tr={tr} toast={toast} />}
              </>
            )}
            {tab === 'ai' && !isGuest && <AiTab tr={tr} toast={toast} />}
            {tab === 'about' && (
              <div className="about-box">
                <img src="/leaf.svg" width="54" height="54" alt="" style={{ borderRadius: 14 }} />
                <div className="about-name">CS<b>leaf</b> <span className="badge">v{systemInfo?.version || '1.2'}</span></div>
                <div className="about-desc">{t('tagline')}</div>
                <div className="about-links">
                  <a className="btn" href="https://github.com/Jensen-Yao/CSleaf" target="_blank" rel="noreferrer">GitHub</a>
                  <a className="btn" href="https://github.com/Jensen-Yao/CSleaf/issues" target="_blank" rel="noreferrer">{tr('问题反馈', 'Report an issue')}</a>
                  <button className="btn" onClick={copyDiagnostics}><CopyIcon width={13} height={13} /> {tr('复制诊断信息', 'Copy diagnostics')}</button>
                </div>
                <div className="about-license">MIT License · © 2026 Jensen-Yao · {tr('灵感源自', 'Inspired by')} Overleaf / LaTeX Workshop / Monaco / PDF.js / Yjs</div>
              </div>
            )}
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={closeModal}>{tr('关闭', 'Close')}</button>
          {tab === 'compile' && !isGuest && <button className="btn primary" onClick={() => { save(); toast(t('saved'), 'success'); }}>{t('save')}</button>}
        </div>
      </div>
    </div>
  );
}

function CompileTab({ server, setServer, texInfo, showAdvanced, setShowAdvanced, redetect, tr, t, toast }) {
  const project = useStore(s => s.project);
  const setOption = useStore(s => s.setOption);
  const systemInfo = useStore(s => s.systemInfo);
  const timeoutS = Math.max(10, Math.min(600, Math.round((Number(server.timeoutMs) || 120000) / 1000)));
  return (
    <>
      <div className={`tex-card ${texInfo?.available ? 'ok' : 'bad'}`}>
        <div className="tex-card-head">
          {texInfo?.available
            ? <><CheckIcon width={16} height={16} /><b>{texInfo.distro}</b><span className="tex-ver">{texInfo.version}</span></>
            : <><AlertIcon width={16} height={16} /><b>{t('noTex')}</b></>}
          <button className="btn small" style={{ marginLeft: 'auto' }} onClick={redetect}><RefreshIcon width={12} height={12} /> {t('reDetect')}</button>
        </div>
        {texInfo?.available ? (
          <div className="tex-card-body">
            <div className="tex-engines">
              {['pdflatex', 'xelatex', 'lualatex', 'latexmk', 'bibtex', 'synctex'].map(e => (
                <span key={e} className={`badge ${texInfo.engines?.[e] ? 'green' : ''}`}>{texInfo.engines?.[e] ? '✓' : '✕'} {e}</span>
              ))}
            </div>
            <div className="tex-path" title={texInfo.binDir}>{texInfo.binDir}</div>
          </div>
        ) : (
          <div className="tex-card-body"><div className="tex-guide">
            <div>{tr('三步让 CSleaf 跑起来：', 'Three steps to get running:')}</div>
            <ol>
              <li dangerouslySetInnerHTML={{ __html: tr('安装 <a href="https://tug.org/texlive/" target="_blank" rel="noreferrer">TeX Live</a>（Windows 推荐，选完整安装）', 'Install <a href="https://tug.org/texlive/" target="_blank" rel="noreferrer">TeX Live</a> (recommended on Windows)') }} />
              <li>{tr('安装完成后点上方「重新检测 TeX」', 'Click "Re-detect TeX" above after installation')}</li>
              <li>{tr('回到项目按 Ctrl+Enter 编译', 'Compile with Ctrl+Enter')}</li>
            </ol>
            <div className="tex-guide-alt">{tr('也可以装轻量的', 'Or install lightweight')} <a href="https://yihui.org/tinytex/" target="_blank" rel="noreferrer">TinyTeX</a>{tr('。装在非系统盘？在下方高级选项里指定路径。', '. Custom location? set the path under Advanced.')}</div>
          </div></div>
        )}
      </div>

      <div className="form-row">
        <label>{t('compiler')} — {tr('不知道怎么选？', 'Not sure which one?')}</label>
        <div className="compiler-cards">
          {COMPILER_INFO.map(c => (
            <button key={c.id} className={`compiler-card ${server.compiler === c.id ? 'selected' : ''}`} onClick={() => setServer({ ...server, compiler: c.id })}>
              <div className="cc-head">
                <span className="cc-name">{c.id}</span>
                {c.rec && <span className="badge green">{tr('推荐', 'Recommended')}</span>}
                {c.zh && <span className="badge yellow">{tr('中文', 'Chinese')}</span>}
              </div>
              <div className="cc-desc">{tr(c.desc.zh, c.desc.en)}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="form-row">
        <label>{t('timeout')}</label>
        <input type="number" min={10} max={600} value={timeoutS} onChange={e => setServer({ ...server, timeoutMs: Number(e.target.value) * 1000 })} style={{ width: 130 }} />
      </div>
      <CheckRow label={t('autoCompile')} checked={server.autoCompile} onChange={v => setServer({ ...server, autoCompile: v })} />
      <CheckRow label={t('autoOpen')} checked={server.autoOpenBrowser} onChange={v => setServer({ ...server, autoOpenBrowser: v })} />
      <CheckRow label={tr('编译前自动保存版本快照（可在「历史」中对比与恢复）', 'Snapshot before each compile (compare & restore under History)')} checked={server.history !== false} onChange={v => setServer({ ...server, history: v })} />

      {project && (
        <>
          <div style={{ height: 1, background: 'var(--border)' }} />
          <div className="settings-section-title">{tr('当前项目', 'This project')}</div>
          <CheckRow label={tr('允许 shell-escape（minted 等宏包需要，会降低安全性）', 'Allow shell-escape (needed by minted etc.; less secure)')} checked={!!project.options?.shellEscape} onChange={v => setOption('shellEscape', v)} />
        </>
      )}

      {systemInfo && (
        <div className="settings-hint">
          {systemInfo.convert
            ? tr('已找到 LibreOffice：.doc / .docx / .pptx / .xlsx 可直接预览。', 'LibreOffice found: .doc / .docx / .pptx / .xlsx can be previewed.')
            : tr('未找到 LibreOffice：.docx 将以简化排版预览，.doc / .pptx / .xlsx 无法预览。安装后重启即可。', 'LibreOffice not found: .docx uses a simplified preview; .doc / .pptx / .xlsx cannot be previewed.')}
        </div>
      )}

      <div className="adv-toggle" onClick={() => setShowAdvanced(v => !v)}>
        {tr('高级选项', 'Advanced')} <span style={{ transform: showAdvanced ? 'rotate(90deg)' : 'none', transition: 'transform .16s', display: 'inline-flex' }}>▸</span>
      </div>
      {showAdvanced && (
        <div className="form-row">
          <label>{t('texPath')}</label>
          <input value={server.texPath || ''} onChange={e => setServer({ ...server, texPath: e.target.value })} placeholder="e.g. E:\\texlive\\2026\\bin\\windows" spellCheck={false} />
        </div>
      )}
    </>
  );
}

function NameRow({ tr, toast }) {
  const [name, setName] = useState(() => { try { return localStorage.getItem('csleaf.userName') || ''; } catch { return ''; } });
  return (
    <div className="form-row">
      <label>{tr('协作时显示的名字', 'Name shown when collaborating')}</label>
      <input value={name} maxLength={24} placeholder={tr('例如：张三', 'e.g. Alex')} onChange={(e) => setName(e.target.value)}
        onBlur={() => { setUserName(name.trim() || '作者'); toast(tr('已保存', 'Saved'), 'success', 1200); }} />
    </div>
  );
}

function AiTab({ tr, toast }) {
  const [cfg, setCfg] = useState(null);
  const [apiKey, setApiKey] = useState('');
  const [testState, setTestState] = useState(null); // null | 'busy' | {ok, msg}
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.aiConfig().then(setCfg).catch(() => {}); }, []);
  if (!cfg) return <div className="log-empty">…</div>;
  const presets = Object.entries(cfg.presets || {});
  const preset = cfg.presets?.[cfg.provider];
  const needsKey = !preset?.noKey && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(cfg.baseUrl || '');

  const save = async (patch) => {
    setBusy(true);
    try {
      const next = await api.saveAiConfig({ ...patch, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) });
      setCfg(next);
      if (apiKey.trim()) setApiKey('');
      useStore.setState((s) => ({ ai: { ...s.ai, config: next } }));
      return next;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setBusy(false); }
  };
  const pick = (id) => save({ provider: id, baseUrl: cfg.presets[id].baseUrl, model: cfg.presets[id].models?.[0] || cfg.model, usePreset: true });
  const runTest = async () => {
    setTestState('busy');
    try {
      const next = await save({});
      const r = await api.aiTest();
      setTestState({ ok: true, msg: tr('连接成功', 'Connected') + (r.models?.length ? ` · ${r.models.length} ${tr('个模型', 'models')}` : '') });
    } catch (e) { setTestState({ ok: false, msg: e.message }); }
  };
  const quickAsk = async () => {
    setTestState('busy');
    try {
      await save({});
      const text = await streamAI({ mode: 'ask', instruction: tr('只回复"连接成功"四个字', 'Reply with exactly: OK'), lang: useStore.getState().lang });
      setTestState({ ok: true, msg: tr('模型回答：', 'Model answered: ') + text.trim().slice(0, 40) });
    } catch (e) { setTestState({ ok: false, msg: e.message }); }
  };

  return (
    <>
      <div className="ai-intro"><SparklesIcon width={16} height={16} style={{ color: 'var(--accent)', flex: 'none' }} />
        <div>{tr('选择你已有账号的服务商，粘贴 API Key 即可。密钥只保存在这台电脑的 workspace/settings.json 里，不会上传到任何其他地方。',
                  'Pick a provider you have an account with and paste its API key. The key is stored only in workspace/settings.json on this computer.')}</div>
      </div>
      <div className="form-row">
        <label>{tr('服务商', 'Provider')}</label>
        <div className="preset-chips">
          {presets.map(([id, p]) => (
            <button key={id} className={`preset-chip ${cfg.provider === id ? 'on' : ''}`} onClick={() => pick(id)}>{p.label}</button>
          ))}
        </div>
      </div>
      <div className="form-row">
        <label>{tr('接口地址（OpenAI 兼容）', 'Base URL (OpenAI-compatible)')}</label>
        <input value={cfg.baseUrl || ''} spellCheck={false} onChange={e => setCfg({ ...cfg, baseUrl: e.target.value })} onBlur={() => save({ baseUrl: cfg.baseUrl })} placeholder="https://…" />
      </div>
      <div className="form-row">
        <label>{tr('模型', 'Model')}</label>
        <input value={cfg.model || ''} spellCheck={false} onChange={e => setCfg({ ...cfg, model: e.target.value })} onBlur={() => save({ model: cfg.model })} list="csleaf-models" placeholder={tr('可手动填写', 'type to override')} />
        <datalist id="csleaf-models">{(preset?.models || []).map((m) => <option key={m} value={m} />)}</datalist>
      </div>
      <div className="form-row">
        <label>{tr('API Key', 'API key')}{cfg.hasKey && <span className="badge green" style={{ marginLeft: 8 }}>{tr('已保存', 'saved')} {cfg.keyHint}</span>}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input type="password" value={apiKey} autoComplete="off" spellCheck={false} onChange={e => setApiKey(e.target.value)}
            onBlur={() => apiKey.trim() && save({})} placeholder={cfg.hasKey ? tr('留空则保持不变', 'leave blank to keep') : 'sk-…'} style={{ flex: 1 }} />
          {cfg.hasKey && <button className="btn small danger" onClick={async () => { setCfg(await api.saveAiConfig({ clearKey: true })); }}>{tr('清除', 'Clear')}</button>}
        </div>
      </div>
      {preset?.keyUrl && needsKey && <div className="settings-hint">{tr('获取密钥：', 'Get a key: ')}<a href={preset.keyUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>{preset.keyUrl}</a></div>}
      {preset?.noKey && <div className="settings-hint">{tr('Ollama 在本机运行模型，无需密钥。先执行 ollama pull <模型名> 下载模型。', 'Ollama runs models locally without a key. Pull one first with: ollama pull <model>')}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={testState === 'busy' || !cfg.baseUrl || (needsKey && !cfg.hasKey && !apiKey.trim())} onClick={quickAsk}>
          {testState === 'busy' ? tr('测试中…', 'Testing…') : tr('发送一条测试消息', 'Send a test message')}
        </button>
        <button className="btn" disabled={testState === 'busy'} onClick={runTest}>{tr('仅测试连接', 'Check connection only')}</button>
        {testState && testState !== 'busy' && <span className={`badge ${testState.ok ? 'green' : 'red'}`}>{testState.msg}</span>}
        {busy && <span className="badge">{tr('保存中…', 'saving…')}</span>}
      </div>
      <div className="settings-hint">
        {tr('使用 AI 时，会把出错的源码片段或你选中的文字发送给你配置的服务商。编译与规则检查完全在本机进行，不依赖 AI。',
            'Using AI sends the relevant source snippet or selection to your chosen provider. Compiling and rule checks always stay local.')}
      </div>
    </>
  );
}

function CheckRow({ label, checked, onChange }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: 13 }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ width: 15, height: 15, accentColor: 'var(--accent)', padding: 0 }} />
      {label}
    </label>
  );
}
