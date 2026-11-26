import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { CheckIcon, CloseIcon, ChevronIcon } from './Icons.jsx';

const LS_KEY = 'csleaf.onboardingDismissed';
export const HELP_SEEN_KEY = 'csleaf.helpSeen';
export const COMPILED_KEY = 'csleaf.compiledOnce';

/**
 * First-run checklist on the home page. It reads the real state of the machine
 * and tells the user the one next thing worth doing; each step links to the
 * matching help page. Dismissed permanently; lives inside HomePage.
 */
export default function Onboarding() {
  const tr = useStore(s => s.tr);
  const texInfo = useStore(s => s.texInfo);
  const projects = useStore(s => s.projects);
  const openHelp = useStore(s => s.openHelp);
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(LS_KEY) === '1'; } catch { return false; } });
  const [helpSeen, setHelpSeen] = useState(() => { try { return localStorage.getItem(HELP_SEEN_KEY) === '1'; } catch { return false; } });
  const [compiledOnce, setCompiledOnce] = useState(() => { try { return localStorage.getItem(COMPILED_KEY) === '1'; } catch { return false; } });

  // "has compiled at least once" is recorded by the store after a successful compile
  useEffect(() => {
    const check = () => { try { if (localStorage.getItem(COMPILED_KEY) === '1') setCompiledOnce(true); } catch { /* ignore */ } };
    check();
    window.addEventListener('focus', check);
    window.addEventListener('csleaf:compiled', check);
    return () => { window.removeEventListener('focus', check); window.removeEventListener('csleaf:compiled', check); };
  }, []);

  // opening help from here counts as "done" for that step
  const openHelpAndMark = (id) => {
    try { localStorage.setItem(HELP_SEEN_KEY, '1'); } catch { /* ignore */ }
    setHelpSeen(true);
    openHelp(id);
  };

  const steps = buildSteps({ texInfo, projects, compiledOnce, helpSeen, tr, openHelpAndMark });
  const doneCount = steps.filter((s) => s.done).length;
  useEffect(() => {
    if (dismissed) return;
    if (doneCount === steps.length) {
      const t = setTimeout(() => dismiss(), 1500);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [doneCount, steps.length, dismissed]);

  if (dismissed) return null;
  function dismiss() {
    try { localStorage.setItem(LS_KEY, '1'); } catch { /* ignore */ }
    setDismissed(true);
  }

  const next = steps.find((s) => !s.done);
  return (
    <div className="onboarding" data-done={doneCount}>
      <div className="ob-head">
        <div className="ob-title">
          <span className="ob-spark">🌿</span>
          {doneCount === steps.length ? tr('一切就绪，开始写作吧！', 'All set — happy writing!') : tr('欢迎使用 CSleaf', 'Welcome to CSleaf')}
        </div>
        <div className="ob-progress" title={`${doneCount}/${steps.length}`}>
          <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <button className="icon-btn" style={{ width: 26, height: 26 }} title={tr('不再显示', 'Do not show again')} onClick={dismiss}><CloseIcon width={12} height={12} /></button>
      </div>
      <ol className="ob-steps">
        {steps.map((s) => (
          <li key={s.id} className={`${s.done ? 'done' : ''} ${s === next ? 'next' : ''}`}>
            <span className="ob-check">{s.done ? <CheckIcon width={12} height={12} /> : <span className="ob-num">{steps.indexOf(s) + 1}</span>}</span>
            <div className="ob-text">
              <div className="ob-label">{s.title}</div>
                  {!s.done && s.hint && <div className="ob-hint">{s.hint}</div>}
            </div>
            {!s.done && (
              <button className="btn small primary" onClick={s.action}>
                {s.cta}<ChevronIcon width={11} height={11} style={{ transform: 'rotate(-90deg)' }} />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="ob-foot">
        <button className="btn small ghost" onClick={() => openHelpAndMark('quickstart')}>
          {tr('📖 阅读《5 分钟上手》', '📖 Read "First 5 minutes"')}
        </button>
        <button className="btn small ghost" onClick={dismiss}>{tr('跳过', 'Skip')}</button>
      </div>
    </div>
  );
}

function buildSteps({ texInfo, projects, compiledOnce, helpSeen, tr, openHelpAndMark }) {
  return [
    {
      id: 'tex',
      title: tr('准备 TeX 发行版', 'Get a TeX distribution'),
      hint: texInfo?.available
        ? tr(`已检测到 ${texInfo.distro}，可以直接编译。`, `Detected ${texInfo.distro}; you can compile right away.`)
        : tr('编译 PDF 需要本机安装 TeX Live / MiKTeX / TinyTeX。', 'Compiling needs TeX Live, MiKTeX or TinyTeX on this computer.'),
      done: !!texInfo?.available,
      cta: tr('安装指引', 'Install guide'),
      action: () => openHelpAndMark('install-tex'),
    },
    {
      id: 'project',
      title: tr('创建第一个项目', 'Create your first project'),
      hint: tr('从 19 套模板中选择，每套都能先看编译预览。', 'Choose from 19 templates, each with a live compiled preview.'),
      done: projects.length > 0,
      cta: tr('新建项目', 'New project'),
      action: () => useStore.getState().openModal('newproject'),
    },
    {
      id: 'compile',
      title: tr('按 Ctrl+Enter 编译，右侧查看 PDF', 'Press Ctrl+Enter to compile, see the PDF on the right'),
      hint: tr('编辑后自动保存并自动编译。', 'Edits autosave and recompile on their own.'),
      done: projects.length > 0 && compiledOnce,
      cta: tr('打开项目', 'Open project'),
      action: async () => { const p = useStore.getState().projects[0]; if (p) useStore.getState().openProject(p.id); },
    },
    {
      id: 'help',
      title: tr('随时按 F1 打开帮助', 'Press F1 for help any time'),
      hint: tr('排错、编译器选择、协作、AI —— 都有图文说明。', 'Troubleshooting, compilers, collaboration, AI — all documented.'),
      done: helpSeen,
      cta: tr('打开帮助', 'Open help'),
      action: () => openHelpAndMark('interface'),
    },
  ];
}

