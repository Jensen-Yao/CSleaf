'use strict';
/**
 * Which engine does this document need? Used by the compiler ("latexmk -pdf"
 * would silently break a Chinese paper) and by the rule checker.
 * Dependency-free so both the compile pipeline and the linter can import it.
 */
function inferEngine(compiler, rootSrc, projectSrc) {
  if (compiler === 'pdflatex' || compiler === 'xelatex' || compiler === 'lualatex') return compiler;
  const m = rootSrc && rootSrc.match(/^\s*%\s*!\s*TeX\b[^\n]*?=\s*(pdflatex|xelatex|lualatex|luahbtex)\b/im);
  if (m) return m[1] === 'luahbtex' ? 'lualatex' : m[1];
  const src = `${rootSrc || ''}\n${projectSrc || ''}`;
  if (/\\documentclass(\[[^\]]*\])?\{\s*ctex\w*\s*\}/.test(src) ||
      /\\(?:usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*\b(xeCJK|fontspec|ctex|unicode-math|polyglossia|arabxetex)\b/.test(src)) return 'xelatex';
  if (/\\(?:usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*\b(luatexja|luatextra)\b/.test(src) ||
      /\\documentclass(\[[^\]]*\])?\{\s*ltj\w*\s*\}/.test(src)) return 'lualatex';
  return 'pdflatex';
}

const ENGINE_LABEL = { pdflatex: 'pdfLaTeX', xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX' };

module.exports = { inferEngine, ENGINE_LABEL };
