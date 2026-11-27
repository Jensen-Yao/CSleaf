# 🔍 Common errors, quickly

> The most frequent LaTeX errors and their fixes

[← Contents](../index.md)

### Undefined control sequence

**The command does not exist.** A typo, a missing package, or a command that only exists in a certain document class. The squiggle frames the command; the rule checker tells you which package it needs.

### Missing $ inserted

**Math material appeared in text mode.** Most often `_` or `^` outside math. Wrap it in `$…$`.

Wrong:

```latex
The file name is file_1.txt.
The result is x^2.
```

Correct:

```latex
The file name is file\_1.txt.      % escape the underscore
The result is $x^2$.
```

### File `xxx.sty' not found

**A package is missing.** The squiggle frames the `\usepackage{xxx}` line. Install it (TeX Live: `tlmgr install xxx`) or use an installed alternative.

### Extra alignment tab has been changed to \\cr

**A table row has too many `&`** for the column spec in `\begin{tabular}{lcc}`. Fix the row or add a letter to the spec.

### Chinese characters vanish, or "Unicode character … not set up"

**Chinese compiled with pdflatex.** Switch the compiler to `xelatex` (the rule checker offers a one-click switch) or load the `ctex` package.

### LaTeX Error: Missing \\begin{document}

**It is usually not really missing** — an earlier error in the preamble swallowed it. Fix the first error in the problems panel first.

### Reference `x' on page 1 undefined

**The label does not exist, or was just added.** Recompile. If it persists, check that `\ref{x}` and `\label{x}` are spelled the same.

### Overfull \\hbox

**A line sticks out of the margin.** Not an error. Reword, add a break, or shrink an image. Shown only in the problems panel.

### The compile takes forever / stopping it

The compile button turns into a stop button; clicking it stops the engine at once. The default timeout is 120 s for the whole compile, all passes and tools included, adjustable under **Settings → Compile**.

**See also**

- 🛠️ [Still stuck? See Troubleshooting →](troubleshooting.md)

---

← [Understand and fix errors](diagnostics.md) · [Choosing a compiler](compilers.md) →
