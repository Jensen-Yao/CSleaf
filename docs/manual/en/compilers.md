# ⚙️ Choosing a compiler

> latexmk, pdflatex or xelatex — which one

[← Contents](../index.md)

> **Tip**  
> In one line: **use latexmk.** It picks the engine, reruns as needed, runs the bibliography, and handles Chinese documents for you.

| Compiler | Best for | Notes |
| --- | --- | --- |
| latexmk | almost everything (recommended) | infers the engine (Chinese → xelatex); reruns and runs BibTeX automatically |
| pdflatex | English-only documents | classic and fast, no Chinese support |
| xelatex | Chinese documents | uses the fonts installed on your system |
| lualatex | when a modern package requires it | newer, very compatible, a bit slower |

### Why engines differ

pdflatex cannot handle Chinese, which needs Unicode and system fonts; xelatex and lualatex can. With `latexmk` CSleaf decides for you — the status bar shows which engine was actually used.

### When to set it manually

- a journal or your university requires a specific engine
- the document uses packages such as `\usepackage{fontspec}` that need xelatex/lualatex
- the output is wrong and you want to rule out the engine

Click the compiler name in the top bar to switch; the choice is saved with the project.

### Engines and Chinese fonts

xelatex uses the fonts installed on your system. Windows ships SimSun, SimHei and Microsoft YaHei, so it works out of the box. On macOS or Linux, if a font is reported missing, load `ctex` to use its bundled font set, or install the font and select it with `\setCJKmainfont`.

---

← [Common errors, quickly](common-errors.md) · [Install a TeX distribution](install-tex.md) →
