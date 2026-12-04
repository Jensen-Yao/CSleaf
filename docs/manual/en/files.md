# 📁 Projects & files

> Create, import/export, images, split chapters, main file

[← Contents](../index.md)

### Where files live

Each project is a folder under `workspace/` in the CSleaf directory, holding plain .tex, .bib and image files. Open it in your file manager, track it with Git, or copy it anywhere.

### File operations

**Right-click** a file or folder in the tree to create, rename or delete. Set a .tex file as **Main file** to change the compile entry point.

### Adding images

- Click the upload icon above the file tree, or drop images onto the tree or the editor.
- PNG, JPG, PDF and EPS are supported. Dragging an image from the tree into the editor creates a figure environment.
- Keep them in a `figures/` folder and use a relative path: `\includegraphics{figures/fig1.png}`.

> **Note**  
> Do not use absolute paths like `C:\Users\…`; they break on another computer or on Overleaf. The rule checker warns about this.

### Splitting a long document

Put each chapter in its own file and include it from the main file:

```latex
\documentclass{report}
\begin{document}
\tableofcontents
\input{chapters/intro}        % the file chapters/intro.tex
\input{chapters/method}
\input{chapters/experiments}
\end{document}
```

Included files must **not** contain `\documentclass` or `\begin{document}`; the rule checker reminds you.

### Import and export

- **导入** **Import ZIP** on the home page uploads an archive (from Overleaf or GitHub); the main .tex is detected automatically.
- **导出** the download icon on a project card packs a ZIP without build files.

### Main file in multi-file projects

Use the arrow beside Compile and select Main file to see all .tex files. The default contains `\documentclass`. The wide-screen status bar also shows the current main file.

**See also**

- 🕰️ [Changed something by mistake? →](history.md)

---

← [Version history](history.md) · [Previewing other formats](previews.md) →
