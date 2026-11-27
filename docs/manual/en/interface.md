# 🖥️ Tour the interface

> What every pane and button does

[← Contents](../index.md)

### Three areas

- **侧栏（左）** File tree, outline, bibliography, version history and the AI assistant — switch with the icons on top.
- **编辑器（中）** Where you write, with multiple tabs.
- **PDF 预览（右）** The compiled result with thumbnails, page navigation, search and zoom.

### Top bar

| Element | What it does |
| --- | --- |
| Main file | which .tex file to compile |
| Compiler | latexmk / pdflatex / xelatex / lualatex — see [Compilers](compilers.md) |
| Compile | compile now (`Ctrl+Enter`); becomes a stop button while running. The small arrow next to it offers **Rebuild** |
| Share | start LAN collaboration — see [Collaboration](collab.md) |
| Layout icon | five layout presets and panel toggles |

### Status bar

Left to right: TeX status (click to re-detect), engine used, project compiler and main file, collaborators online, how long the last compile took ("up to date" when nothing had changed; hover to see how many passes it ran), problem count, auto-compile switch, cursor position, word count.

### Problems panel

Opens automatically when a compile fails; toggle with `Ctrl+J`. Lists compile errors, warnings and rule findings; click any of them to jump to the source.

**See also**

- 📐 [Adjust the layout →](layouts.md)

---

← [First 5 minutes](quickstart.md) · [Everyday writing](write-basic.md) →
