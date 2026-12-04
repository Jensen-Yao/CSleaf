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

### How compiling works

With `latexmk`, CSleaf calls the engine directly and decides itself whether another pass is needed. The evidence is the same latexmk uses — the engine's own recorder file and log — minus the time it takes to start latexmk:

- **Nothing changed, nothing compiled.** If the sources are exactly what the last successful build used, the compile is skipped (about 1 ms) and the status bar says "up to date".
- **Most edits take one pass.** Fixing a typo or adding a sentence needs one; extra passes come only when cross-references, the table of contents or the bibliography changed.
- **BibTeX, biber and makeindex run only when they have something to do.**
- **Keep writing while it compiles.** A request made during a compile is queued and runs as soon as that one finishes.
- **A compile with errors is never skipped.** If a package was missing, install it and compile again.

> **Tip**  
> If the PDF ever looks wrong, press `Ctrl+Shift+Enter` or choose **Rebuild** in the arrow menu next to the compile button: it skips the up-to-date check and compiles in full.

### Why engines differ

pdflatex cannot handle Chinese, which needs Unicode and system fonts; xelatex and lualatex can. With `latexmk` CSleaf decides for you — the status bar shows which engine was actually used.

### When to set it manually

- a journal or your university requires a specific engine
- the document uses packages such as `\usepackage{fontspec}` that need xelatex/lualatex
- the output is wrong and you want to rule out the engine

Use the arrow beside Compile, then select Compiler. Your choice is saved with the project.

### Engines and Chinese fonts

xelatex uses the fonts installed on your system. Windows ships SimSun, SimHei and Microsoft YaHei, so it works out of the box. On macOS or Linux, if a font is reported missing, load `ctex` to use its bundled font set, or install the font and select it with `\setCJKmainfont`.

---

← [Common errors, quickly](common-errors.md) · [Install a TeX distribution](install-tex.md) →
