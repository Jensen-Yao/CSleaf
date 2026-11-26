import React from 'react';
import { useStore } from '../lib/store';

/**
 * A small "?" button that opens the Help Center on the page relevant to where it sits.
 * `context` is a key of HELP_CONTEXT (e.g. 'problems', 'share', 'settings-ai') or a page id.
 */
export default function HelpButton({ context, title, size = 15, className = '' }) {
  const openHelp = useStore(s => s.openHelp);
  const tr = useStore(s => s.tr);
  return (
    <button
      className={`icon-btn help-btn ${className}`}
      style={{ width: size + 11, height: size + 11 }}
      title={title || tr('帮助（F1）', 'Help (F1)')}
      aria-label={tr('帮助', 'Help')}
      onClick={(e) => { e.stopPropagation(); openHelp(context); }}
    >
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9.2" />
        <path d="M9.3 9.2a2.8 2.8 0 0 1 5.5.7c0 1.8-2.7 2.2-2.7 3.8" />
        <path d="M12.1 17h.01" />
      </svg>
    </button>
  );
}
