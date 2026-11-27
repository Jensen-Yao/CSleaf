import React from 'react';
import { useStore } from '../lib/store';

export default function ShortcutsModal() {
  const t = useStore(s => s.t);
  const lang = useStore(s => s.lang);
  const closeModal = useStore(s => s.closeModal);
  const zh = lang === 'zh';

  const groups = [
    [zh ? '编译与保存' : 'Compile & save', [
      ['Ctrl + Enter', zh ? '编译项目（自动先保存所有改动）' : 'Compile (saves all pending edits first)'],
      ['Ctrl + Shift + Enter', zh ? '强制重新编译（源码没变也会重编）' : 'Rebuild (even if nothing changed)'],
      ['Ctrl + S', zh ? '保存（默认已自动保存）' : 'Save (autosave is on)'],
    ]],
    [zh ? '查找与导航' : 'Find & navigate', [
      ['Ctrl + F / Ctrl + H', zh ? '在当前文件中查找 / 替换' : 'Find / replace in the current file'],
      ['Ctrl + Shift + F', zh ? '在整个项目中搜索' : 'Search the whole project'],
      ['Ctrl + P', zh ? '快速打开文件' : 'Quick open file'],
      ['Ctrl + Shift + P', zh ? '命令面板' : 'Command palette'],
      ['Alt + S', zh ? 'SyncTeX：光标 → PDF 定位' : 'SyncTeX: cursor → PDF'],
      [zh ? '双击 PDF' : 'Double-click PDF', zh ? 'SyncTeX：PDF → 源码' : 'SyncTeX: PDF → source'],
    ]],
    [zh ? '修复与 AI' : 'Fixes & AI', [
      ['Ctrl + .', zh ? '快速修复（灯泡菜单）' : 'Quick fix (light bulb menu)'],
      ['Alt + R / C / W', zh ? '搜索时切换 正则 / 区分大小写 / 全词' : 'In search: regex / match case / whole word'],
      [zh ? '右键选区' : 'Right-click a selection', zh ? 'AI 润色 · 翻译 · 解释' : 'AI polish · translate · explain'],
    ]],
    [zh ? '布局' : 'Layout', [
      ['Alt + 1 … 5', zh ? '三栏 / 上下 / PDF 在左 / 仅编辑器 / 仅 PDF' : 'Three panes / stacked / PDF left / editor / PDF'],
      ['Ctrl + B', zh ? '显示/隐藏侧栏' : 'Toggle sidebar'],
      ['Ctrl + Shift + E', zh ? '显示/隐藏 PDF 预览' : 'Toggle PDF preview'],
      ['Ctrl + J', zh ? '显示/隐藏问题面板' : 'Toggle problems panel'],
      ['Ctrl + Shift + H', zh ? '打开版本历史' : 'Open version history'],
      ['Esc', zh ? '还原最大化的面板 / 关闭弹窗' : 'Restore a maximized pane / close dialogs'],
    ]],
  ];

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="modal">
        <div className="modal-head"><h3>{t('shortcuts')}</h3></div>
        <div className="modal-body">
          {groups.map(([title, rows]) => (
            <div key={title}>
              <div className="settings-section-title" style={{ marginBottom: 4 }}>{title}</div>
              <div className="shortcuts-grid">
                {rows.map(([k, d]) => (
                  <div key={k} className="shortcut-row">
                    <span style={{ color: 'var(--text1)' }}>{d}</span>
                    <span className="keys"><kbd>{k}</kbd></span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn ghost" style={{ marginRight: 'auto' }} onClick={() => useStore.getState().openHelp('shortcuts')}>{zh ? '打开完整帮助中心 (F1)' : 'Open the full Help Center (F1)'}</button>
          <button className="btn primary" onClick={closeModal}>OK</button>
        </div>
      </div>
    </div>
  );
}
