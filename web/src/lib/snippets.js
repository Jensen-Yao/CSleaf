// Drag a project file into the editor → the right LaTeX snippet for its type.
import { insertAtCursor } from './markers.js';

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'fig';

export function snippetFor(path) {
  const p = String(path);
  const ext = (p.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  const base = p.replace(/\.[a-z0-9]+$/i, '');
  const short = base.split('/').pop();
  if (['png', 'jpg', 'jpeg', 'gif', 'pdf', 'eps', 'svg', 'webp', 'bmp'].includes(ext)) {
    return [
      '', '',
      '\\begin{figure}[htbp]',
      '  \\centering',
      `  \\includegraphics[width=0.8\\linewidth]{${p}}`,
      `  \\caption{${short}}`,
      `  \\label{fig:${slug(short)}}`,
      '\\end{figure}',
    ].join('\n');
  }
  if (ext === 'bib') return `\\cite{}`;
  if (['tex', 'tikz'].includes(ext)) return `\\input{${base}}`;
  if (['sty', 'cls'].includes(ext)) return `\\usepackage{${short}}`;
  if (ext === 'csv') return `\\begin{tabular}{...}\n  \\input{${p}}\n\\end{tabular}`;
  return p;
}

export function dropIntoEditor(path, file) {
  return insertAtCursor(path, snippetFor(file));
}
