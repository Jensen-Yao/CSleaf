/**
 * Diagnostics shared between the editor (squiggles, quick fixes) and the
 * Problems panel: human-readable bilingual explanations for every rule and
 * compile-error kind, marker conversion and quick-fix recipes.
 */
import * as monaco from 'monaco-editor';

export const BOX_ONLY = new Set(['overfull', 'underfull', 'rerun', 'hyperref-token', 'hyperref-dest', 'undefined-summary']);

export function problemCount({ compileState, diagnostics }) {
  const log = compileState.result?.log;
  let count = (log?.errors?.length || 0) + (log?.warnings?.filter(row => !BOX_ONLY.has(row.kind)).length || 0);
  for (const list of Object.values(diagnostics.lint)) count += list.filter(row => row.severity !== 'hint').length;
  return count;
}

// severity of rule findings as shown in the editor
const SEV = { error: monaco.MarkerSeverity.Error, warning: monaco.MarkerSeverity.Warning, info: monaco.MarkerSeverity.Info };

const MSG = {
  'env-unclosed': {
    zh: (p) => `\\begin{${p.name}} 没有对应的 \\end{${p.name}}`,
    zhHint: (p) => (p.endLine ? `直到第 ${p.endLine} 行遇到别的 \\end 时仍未关闭，检查中间是否漏写了 \\end{${p.name}}。` : '到文件结束都没有关闭，在环境内容之后补上 \\end{…}。'),
    en: (p) => `\\begin{${p.name}} is never closed`,
    enHint: (p) => (p.endLine ? `Still open when another \\end appears on line ${p.endLine}.` : 'Add the missing \\end before the end of the file.'),
  },
  'env-stray': {
    zh: (p) => `多余的 \\end{${p.name}}：前面没有对应的 \\begin{${p.name}}`,
    zhHint: () => '删除这个 \\end，或检查上面的 \\begin 是否拼错。',
    en: (p) => `\\end{${p.name}} without a matching \\begin`,
    enHint: () => 'Remove it, or fix a typo in the \\begin above.',
  },
  'item-outside': { zh: () => '列表环境之外出现了 \\item', zhHint: () => '\\item 只能用在 itemize / enumerate / description 等列表环境中。', en: () => '\\item outside a list environment', enHint: () => '\\item belongs inside itemize / enumerate / description.' },
  'extra-brace': { zh: () => '多出一个 }', zhHint: () => '检查这一行的大括号配对，删除多余的 }（通常是前面少写了 {）。', en: () => 'Extra }', enHint: () => 'Check brace pairing on this line.' },
  'brace-unclosed': { zh: (p) => `{ 没有闭合${p.count > 1 ? `（共 ${p.count} 个）` : ''}`, zhHint: () => '这个 { 缺少对应的 }。编译会报 "Missing } inserted"。', en: (p) => `Unclosed {${p.count > 1 ? ` (${p.count})` : ''}`, enHint: () => 'This { has no matching }.' },
  'math-unclosed': { zh: (p) => `数学模式没有闭合（${p.delim}）`, zhHint: () => '打开了数学模式但没有找到配对的结束符，之后的正文都会被当作公式。', en: (p) => `Unclosed math delimiter ${p.delim}`, enHint: () => 'A math delimiter is never closed.' },
  'leftright-mismatch': { zh: () => '\\left 与 \\right 不配对', zhHint: () => '每个 \\left( 都需要对应的 \\right)；两者也可以跨行。', en: () => 'Unbalanced \\left / \\right', enHint: () => 'Every \\left needs a matching \\right.' },
  'ref-undefined': { zh: (p) => `引用了不存在的标签 "${p.key}"`, zhHint: (p) => `找不到 \\label{${p.key}}。请确认拼写一致，或在对应位置添加 \\label{${p.key}}。`, en: (p) => `Reference to undefined label "${p.key}"`, enHint: () => 'Check the spelling or add the missing \\label.' },
  'label-duplicate': { zh: (p) => `标签 "${p.key}" 重复定义`, zhHint: () => '同一标签出现多次会让引用指向错误的位置。', en: (p) => `Label "${p.key}" is defined more than once`, enHint: () => 'Duplicate labels break references.' },
  'label-empty': { zh: () => '\\label{} 是空的', zhHint: () => '给标签起一个名字，例如 \\label{sec:intro}。', en: () => 'Empty \\label{}', enHint: () => 'Give the label a name.' },
  'cite-undefined': { zh: (p) => `参考文献 "${p.key}" 不存在`, zhHint: (p) => `.bib 文件里没有这个条目。检查拼写，或在「文献」面板里通过 DOI 添加。`, en: (p) => `Citation "${p.key}" is not in the bibliography`, enHint: () => 'Check the spelling or add the entry.' },
  'no-bibliography': { zh: () => '使用了 \\cite，但项目没有参考文献', zhHint: () => '添加 .bib 文件并用 \\bibliography{…} 引入，或使用 thebibliography 环境。', en: () => '\\cite used but the project has no bibliography', enHint: () => 'Add a .bib file or a thebibliography environment.' },
  'tilde-ref': { zh: () => '引用前建议用 ~ 连接', zhHint: () => 'Figure~\\ref{x} 可以避免引用前换行，不会出现"Figure"与编号分在两行。', en: () => 'Prefer ~ before a reference', enHint: () => 'Figure~\\ref{x} prevents a line break before the number.' },
  'percent-unescaped': { zh: () => '数字后的 % 需要转义', zhHint: () => '未转义的 % 会把它后面的内容全部当作注释。请写成 \\%。', en: () => 'Unescaped % after a digit', enHint: () => '% starts a comment; write \\% instead.' },
  'old-font-cmd': { zh: (p) => `旧式字体命令 \\${p.cmd}`, zhHint: (p) => `建议改用 \\${{ bf: 'bfseries', it: 'itseries', rm: 'rmfamily', tt: 'ttfamily', sf: 'sffamily', sc: 'scshape', sl: 'slshape' }[p.cmd] || p.cmd}。`, en: (p) => `Old-style font command \\${p.cmd}`, enHint: () => 'Prefer \\bfseries, \\itseries, \\ttfamily …' },
  'over-cmd': { zh: () => '建议用 \\frac 代替 \\over', zhHint: () => '\\frac{分子}{分母} 更清晰，也不容易因分组出错。', en: () => 'Prefer \\frac over \\over', enHint: () => '\\frac{a}{b} is clearer and safer.' },
  'double-dollar': { zh: () => '使用了 $$…$$', zhHint: () => '建议使用 \\[…\\] 或 align 环境，上下间距更规范。', en: () => 'Uses $$…$$', enHint: () => 'Prefer \\[…\\] or align.' },
  'footnote-in-caption': { zh: () => '\\caption 中不能使用 \\footnote', zhHint: () => '把脚注移到图表外的正文中。', en: () => '\\footnote is not allowed in \\caption', enHint: () => 'Move the footnote into the body text.' },
  'graphics-missing': { zh: (p) => `找不到图片 "${p.name}"`, zhHint: () => '确认文件名与路径，并把图片上传到项目里（png / jpg / pdf / eps）。', en: (p) => `Image "${p.name}" not found`, enHint: () => 'Check the path and upload the image.' },
  'graphics-abs-path': { zh: (p) => `图片使用了绝对路径 "${p.name}"`, zhHint: () => '换一台电脑或在 Overleaf 上会找不到它，请使用项目内的相对路径。', en: (p) => `Image uses an absolute path`, enHint: () => 'Use a path relative to the project.' },
  'input-missing': { zh: (p) => `找不到被引入的文件 "${p.name}"`, zhHint: () => '检查 \\input{…} 的文件名，或创建该文件。', en: (p) => `Input file "${p.name}" not found`, enHint: () => 'Check the file name.' },
  'bib-missing': { zh: (p) => `找不到参考文献库 "${p.name}.bib"`, zhHint: () => '检查 \\bibliography{…} / \\addbibresource{…} 中的文件名。', en: (p) => `Bibliography "${p.name}.bib" not found`, enHint: () => 'Check the file name.' },
  'tabular-columns': { zh: (p) => `表格第 ${p.row} 行有 ${p.cells} 列，但列格式只定义了 ${p.cols} 列`, zhHint: () => '增减这一行的 &，或修改 \\begin{tabular}{…} 的列格式。多出的列会溢出表格。', en: (p) => `Row ${p.row} has ${p.cells} cells but the spec defines ${p.cols}`, enHint: () => 'Fix the & count or the column spec.' },
  'label-before-caption': { zh: () => '\\label 写在了 \\caption 之前', zhHint: () => '在 figure / table 中 \\label 必须放在 \\caption 之后，否则引用会得到章节编号。', en: () => '\\label placed before \\caption', enHint: () => 'Inside a float, \\label must follow \\caption.' },
  'pkg-missing': { zh: (p) => `使用了 ${p.cmd}，但项目没有载入 ${p.pkg} 宏包`, zhHint: (p) => `在导言区添加 \\usepackage{${p.pkg}}，否则编译会报 Undefined control sequence。`, en: (p) => `${p.cmd} needs the ${p.pkg} package`, enHint: (p) => `Add \\usepackage{${p.pkg}} to the preamble.` },
  'documentclass-duplicate': { zh: () => '出现了多个 \\documentclass', zhHint: () => '一个文档只能有一个 \\documentclass。', en: () => 'More than one \\documentclass', enHint: () => 'A document has exactly one \\documentclass.' },
  'no-document-begin': { zh: () => '缺少 \\begin{document}', zhHint: () => '导言区之后需要 \\begin{document}。', en: () => 'Missing \\begin{document}', enHint: () => 'Add \\begin{document} after the preamble.' },
  'usepackage-after-begin': { zh: () => '\\usepackage 必须写在 \\begin{document} 之前', zhHint: () => '把它移到导言区。', en: () => '\\usepackage after \\begin{document}', enHint: () => 'Move it into the preamble.' },
  'content-after-end': { zh: () => '\\end{document} 之后还有内容', zhHint: () => '这些内容不会出现在 PDF 中。', en: () => 'Content after \\end{document}', enHint: () => 'It will not appear in the PDF.' },
  'no-documentclass': { zh: () => '主文档缺少 \\documentclass', zhHint: () => '第一行应声明文档类，例如 \\documentclass{article}。', en: () => 'Missing \\documentclass', enHint: () => 'The first line should declare a document class.' },
  'documentclass-in-include': { zh: () => '被引入的文件中不应出现 \\documentclass', zhHint: () => '只有主文档才能声明文档类。', en: () => '\\documentclass in an included file', enHint: () => 'Only the main file declares the class.' },
  'cjk-pdflatex': { zh: () => '文档包含中文，但将使用 pdflatex 编译', zhHint: () => 'pdflatex 默认不支持中文。请把编译器切换为 xelatex，或加载 ctex 宏包。', en: () => 'Chinese text will be compiled with pdflatex', enHint: () => 'Switch the compiler to xelatex or load ctex.' },
  'lint-failed': { zh: (p) => `检查失败：${p.message || ''}`, zhHint: () => '', en: (p) => `Check failed: ${p.message || ''}`, enHint: () => '' },
};

const COMPILE_HINTS = {
  'undefined-cs': ['LaTeX 不认识这个命令。常见原因：拼写错误、没有载入提供该命令的宏包，或命令只在特定文档类中可用。', 'LaTeX does not know this command: typo, missing package, or wrong document class.'],
  'missing-file': ['找不到文件。若缺少的是宏包（.sty / .cls），需要先安装：TeX Live 可执行 tlmgr install <名称>；也可以换用已安装的宏包。', 'A file is missing. For a package (.sty/.cls) install it first (TeX Live: tlmgr install <name>).'],
  'missing-dollar': ['在正文里用了数学符号（如 _ 或 ^），或 $ 没有配对，LaTeX 被迫进入数学模式。', 'Math material appeared in text mode (e.g. _ or ^), or a $ was left open.'],
  brace: ['大括号或分组不匹配：可能少了 }，或某个命令 / 环境的参数没有写完整。', 'Unbalanced braces or an incomplete argument.'],
  'extra-brace': ['多出一个 }：通常是前面少写了 {，或环境结束后多写了一个 }。', 'An extra }: probably a missing { earlier.'],
  'env-mismatch': ['环境嵌套交叉：\\begin{A} 必须用 \\end{A} 关闭，不能和别的环境交错。', 'Environments must nest: \\begin{A} … \\end{A}.'],
  'env-undefined': ['环境未定义：拼写错误，或没有载入提供该环境的宏包。', 'Unknown environment: typo or missing package.'],
  alignment: ['表格一行的列数超出了列格式定义：检查这一行的 & 数量。', 'A row has more & than the column spec allows.'],
  'item-outside': ['\\item 只能出现在列表环境中。', '\\item must be inside a list environment.'],
  runaway: ['某个命令的参数一直没有结束：通常是 {…} 少了右括号，或环境没有关闭。', 'An argument was never closed (missing } or \\end).'],
  'missing-font': ['字体不存在。xelatex 使用系统字体，请确认字体已安装，或换用 ctex 自带的字体集。', 'The font is not installed. xelatex uses system fonts.'],
  'unicode-char': ['pdflatex 不支持这个字符（常见于中文）。请把编译器切换为 xelatex。', 'pdflatex cannot typeset this character; switch to xelatex.'],
  'option-clash': ['同一个宏包被以不同选项载入了两次，合并成一处 \\usepackage[选项]{…}。', 'The package was loaded twice with different options.'],
  'missing-number': ['期望一个数字：命令的参数缺少数值，或长度单位写错。', 'A number was expected.'],
  preamble: ['这个命令只能用在导言区（\\begin{document} 之前）。', 'This belongs in the preamble.'],
  'footnote-caption': ['\\caption 中不能使用 \\footnote。', 'Footnotes are not allowed in captions.'],
  'bibtex': ['参考文献数据库（.bib）格式有误：检查该行的引号、逗号与大括号。', 'Malformed .bib entry.'],
  'bibtex-open': ['BibTeX 找不到 .bib 或 .bst 文件。', 'BibTeX could not open a database or style file.'],
  'missing-char': ['有字符在当前字体中不存在。如果出现的是中文，说明用了 pdflatex 或缺少中文字体：请切换到 xelatex。', 'Some characters are missing from the font (typical for Chinese under pdflatex).'],
  'undefined-ref': ['引用的标签还不存在。如果刚添加，再编译一次即可；否则检查 \\label 的拼写。', 'The label does not exist yet — recompile, or check the spelling.'],
  'undefined-citation': ['引用的文献不在参考文献中：检查 key，并确认已运行 BibTeX（latexmk 会自动运行）。', 'The key is missing from the bibliography.'],
  overfull: ['这一行内容超出了页面右边距，PDF 中会看到文字伸出。', 'Content sticks out of the margin.'],
  underfull: ['这一行的词间距被拉得过大（内容不足以填满一行）。', 'A line was stretched too loosely.'],
  'preamble-order': ['导言区有顺序要求：\\documentclass 必须写在第一行，\\usepackage 都要放在它后面。', 'The preamble is ordered: \\documentclass comes first, \\usepackage after it.'],
  'no-document-begin': ['LaTeX 没有找到 \\begin{document}。通常是它上面的导言区有错误（少括号、环境没关闭），导致它被“吃掉”了——先修上面的错误。', 'LaTeX did not see \\begin{document}, usually because an earlier error in the preamble swallowed it — fix the errors above first.'],
  'two-documentclass': ['一个文档只能有一个 \\documentclass，删掉多余的那个。', 'A document has exactly one \\documentclass.'],
  'latex': ['LaTeX 在这里遇到了错误。可以点右侧 AI 按钮获取针对性的解释。', 'LaTeX reported an error here. Use the AI button for a targeted explanation.'],
  package: ['某个宏包报错了。常见原因：宏包用法不对，或与其他宏包冲突。', 'A package reported an error (wrong usage or a conflict).'],
  class: ['文档类报错了：检查传给它的选项是否正确。', 'The document class reported an error; check its options.'],
  driver: ['生成 PDF 的后端程序报错了，通常与前面的错误或图片、字体有关。', 'The PDF backend failed, usually due to an earlier error, an image or a font.'],
  fatal: ['引擎没有生成 PDF 就结束了，通常是前面的错误导致的。先修最前面的那一条。', 'The engine stopped without producing a PDF, usually because of an earlier error — fix the first one.'],
  timeout: ['编译超过了时间上限，被中断。大文档、首次使用 TikZ 或字体缓存时会比较慢：在「设置 → 编译」里调大超时；也请检查是否有死循环（未闭合的循环、递归定义）。', 'The compile hit the time limit and was stopped. Raise it under Settings → Compile; also look for a loop in the source (an unclosed loop, a recursive definition).'],
  generic: ['编译在这一行附近遇到了问题。', 'LaTeX ran into a problem here.'],
};

/** Bilingual text for a rule finding: { text, hint } */
export function lintText(marker, tr) {
  const def = MSG[marker.code];
  if (!def) return { text: marker.code, hint: '' };
  const p = marker.params || {};
  return { text: tr(def.zh(p), def.en(p)), hint: tr(def.zhHint(p), def.enHint(p)) };
}

export function compileHint(kind, tr) {
  const h = COMPILE_HINTS[kind] || COMPILE_HINTS.generic;
  return tr(h[0], h[1]);
}

const withHint = (text, hint) => (hint ? `${text}\n\n💡 ${hint}` : text);

/** Rule finding → Monaco marker. Style hints stay out of the editor (panel only). */
export function lintToMarker(m, tr) {
  if (m.severity === 'hint') return null;
  const { text, hint } = lintText(m, tr);
  return {
    startLineNumber: m.line, startColumn: m.col || 1, endLineNumber: m.endLine || m.line, endColumn: m.endCol || (m.col || 1) + 1,
    severity: SEV[m.severity] || SEV.warning,
    message: withHint(text, hint),
    code: m.code,
    source: 'CSleaf',
  };
}

/** Compile log entry → Monaco marker (multi-line for bad boxes). */
export function compileToMarker(e, tr, lineLengths) {
  const kind = e.kind || 'generic';
  const line = e.line || 1;
  const len = (lineLengths && lineLengths[line - 1]) || 200;
  const isInfo = kind === 'overfull' || kind === 'underfull';
  const severity = e.level === 'error' ? monaco.MarkerSeverity.Error : isInfo ? monaco.MarkerSeverity.Info : monaco.MarkerSeverity.Warning;
  const endLine = (isInfo && e.endLine) || line;
  return {
    startLineNumber: line, startColumn: e.col || 1,
    endLineNumber: endLine, endColumn: e.endCol || ((endLine === line ? len : (lineLengths?.[endLine - 1] || 200)) + 1),
    severity,
    message: withHint(e.message, compileHint(kind, tr)),
    code: `compile:${kind}`,
    source: 'compile',
  };
}

/**
 * Quick fixes offered in the editor for a rule finding.
 * Each fix is { title, edits: [monaco text edit], run? }.
 */
export function quickFix(marker, tr, src) {
  const p = marker.params || {};
  const lines = src.split('\n');
  const line = lines[marker.line - 1] || '';
  const range = { startLineNumber: marker.line, startColumn: marker.col || 1, endLineNumber: marker.endLine || marker.line, endColumn: marker.endCol || (line.length + 1) };
  const one = (title, edits, run) => [{ title, edits, run }];
  switch (marker.code) {
    case 'env-stray': {
      const t = '\\end{' + p.name + '}';
      const i = line.indexOf(t);
      if (i < 0) return [];
      return one(tr('删除多余的 ' + t, 'Remove stray ' + t), [{ range: { startLineNumber: marker.line, startColumn: i + 1, endLineNumber: marker.line, endColumn: i + 1 + t.length }, text: '' }]);
    }
    case 'env-unclosed': {
      let at = lines.findIndex((l) => /^\s*\\end\{document\}/.test(l));
      if (at < 0) at = lines.length - 1;
      const indent = line.match(/^\s*/)[0];
      return one(tr('在第 ' + (at + 1) + ' 行前补上 \\end{' + p.name + '}', 'Insert \\end{' + p.name + '}'), [{ range: { startLineNumber: at + 1, startColumn: 1, endLineNumber: at + 1, endColumn: 1 }, text: indent + '\\end{' + p.name + '}\n' }]);
    }
    case 'cjk-pdflatex':
      return one(tr('将编译器切换为 xelatex', 'Switch compiler to xelatex'), [], 'set-compiler:xelatex');
    case 'tilde-ref':
      return one(tr('在引用前使用 ~', 'Use ~ before the reference'), [{ range, text: '~' }]);
    case 'pkg-missing': {
      let at = lines.findIndex((l) => /^\s*\\begin\{document\}/.test(l));
      if (at < 0) at = lines.findIndex((l) => /^\s*\\documentclass/.test(l)) + 1;
      if (at < 1) at = 0;
      return one(tr('在导言区添加 \\usepackage{' + p.pkg + '}', 'Add \\usepackage{' + p.pkg + '}'), [{ range: { startLineNumber: at + 1, startColumn: 1, endLineNumber: at + 1, endColumn: 1 }, text: '\\usepackage{' + p.pkg + '}\n' }]);
    }
    case 'extra-brace':
      return one(tr('删除多余的 }', 'Remove the extra }'), [{ range, text: '' }]);
    case 'math-unclosed':
      return one(tr('在这一行末尾补上 $', 'Close math mode at the end of this line'), [{ range: { startLineNumber: marker.line, startColumn: line.length + 1, endLineNumber: marker.line, endColumn: line.length + 1 }, text: '$' }]);
    case 'brace-unclosed': {
      const last = lines[lines.length - 1] || '';
      const n = p.count || 1;
      return one(tr('在文件末尾补上 ' + n + ' 个 }', 'Add ' + n + ' closing brace(s)'), [{ range: { startLineNumber: lines.length, startColumn: last.length + 1, endLineNumber: lines.length, endColumn: last.length + 1 }, text: '}'.repeat(n) }]);
    }
    case 'old-font-cmd': {
      const map = { bf: 'bfseries', it: 'itseries', rm: 'rmfamily', tt: 'ttfamily', sf: 'sffamily', sc: 'scshape', sl: 'slshape' };
      const cmd = map[p.cmd] || p.cmd;
      return one(tr('改为 \\' + cmd, 'Use \\' + cmd), [{ range, text: '\\' + cmd }]);
    }
    default: return [];
  }
}
