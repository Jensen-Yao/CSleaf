import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { CheckIcon, CloseIcon, LightbulbIcon } from './Icons.jsx';

const DISMISSED_KEY = 'csleaf.onboardingDismissed';
export const HELP_SEEN_KEY = 'csleaf.helpSeen';
export const COMPILED_KEY = 'csleaf.compiledOnce';

function hasFlag(key) {
  try { return localStorage.getItem(key) === '1'; }
  catch { return false; }
}

export default function Onboarding() {
  const lang = useStore(s => s.lang);
  const tr = useStore(s => s.tr);
  const texInfo = useStore(s => s.texInfo);
  const projects = useStore(s => s.projects);
  const projectsReady = useStore(s => s.projectCatalog.phase === 'ready');
  const modal = useStore(s => s.modal);
  const openHelp = useStore(s => s.openHelp);
  const [dismissed, setDismissed] = useState(() => hasFlag(DISMISSED_KEY));
  const [helpSeen, setHelpSeen] = useState(() => hasFlag(HELP_SEEN_KEY));
  const [compiled, setCompiled] = useState(() => hasFlag(COMPILED_KEY));

  useEffect(() => {
    if (modal === 'help') setHelpSeen(true);
  }, [modal]);
  useEffect(() => {
    const check = () => setCompiled(hasFlag(COMPILED_KEY));
    window.addEventListener('csleaf:compiled', check);
    return () => window.removeEventListener('csleaf:compiled', check);
  }, []);

  const steps = [
    {
      id: 'tex',
      label: tr('准备 TeX 发行版', 'Set up a TeX distribution'),
      hint: tr('安装 TeX 后，就能在本机把 LaTeX 编译成 PDF。', 'Install TeX to compile LaTeX into PDF on this computer.'),
      done: !!texInfo?.available,
      available: !!texInfo,
      action: () => openHelp('install-tex'),
      button: tr('安装指南', 'Installation guide'),
    },
    {
      id: 'project',
      label: tr('创建首个项目', 'Create your first project'),
      hint: tr('选一个模板，即可看到可编辑的 LaTeX 源码。', 'Choose a template to start with editable LaTeX source.'),
      done: projects.length > 0,
      available: projectsReady,
      action: () => useStore.getState().openModal('newproject'),
      button: tr('新建项目', 'New project'),
    },
    {
      id: 'compile',
      label: tr('编译并查看 PDF', 'Compile and view the PDF'),
      hint: tr('打开项目，按 Ctrl+Enter，切换到 PDF 查看结果。', 'Open a project, press Ctrl+Enter, and select PDF to view the result.'),
      done: compiled,
      available: !!texInfo?.available && projects.length > 0,
      action: () => useStore.getState().openProject(projects[0].id),
      button: tr('打开项目', 'Open a project'),
    },
    {
      id: 'help',
      label: tr('查看使用帮助', 'Find help when you need it'),
      hint: tr('按 F1 可打开帮助中心。', 'Press F1 to open the Help Center.'),
      done: helpSeen,
      available: true,
      action: () => openHelp('quickstart'),
      button: tr('快速上手', 'Quick start'),
    },
  ];
  const done = steps.filter(step => step.done).length;
  const next = steps.find(step => !step.done && step.available);
  if (dismissed || !next) return null;

  function dismiss() {
    try { localStorage.setItem(DISMISSED_KEY, '1'); } catch { /* browsing storage unavailable */ }
    setDismissed(true);
  }

  return (
    <aside className="library-guide" lang={lang} aria-labelledby="library-guide-title">
      <div className="library-guide-head">
        <LightbulbIcon width={16} height={16} />
        <h2 id="library-guide-title">{tr('快速上手', 'Getting started')}</h2>
        <span className="library-guide-count">{tr(done + '/' + steps.length + ' 已完成', done + '/' + steps.length + ' completed')}</span>
        <button type="button" className="icon-btn" title={tr('不再显示引导', 'Dismiss getting started')} onClick={dismiss}><CloseIcon /></button>
      </div>
      <div className="library-guide-next">
        <div><strong>{next.label}</strong><p>{next.hint}</p></div>
        <button type="button" className="btn small" onClick={next.action}>{next.button}</button>
      </div>
      <details>
        <summary>{tr('查看全部步骤', 'View all steps')}</summary>
        <ul>
          {steps.map(step => (
            <li key={step.id} className={step.done ? 'done' : undefined}>
              {step.done && <CheckIcon width={13} height={13} />}
              <span>{step.label}</span>
              {step.done && <span className="library-guide-status">{tr('已完成', 'Complete')}</span>}
            </li>
          ))}
        </ul>
      </details>
    </aside>
  );
}

