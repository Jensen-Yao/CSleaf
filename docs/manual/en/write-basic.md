# ✍️ Everyday writing

> Autosave, completion, outline, find & replace

[← Contents](../index.md)

### Saving

Edits autosave about a second after you stop typing. A dot on the tab marks unsaved changes. Press `Ctrl+S` to save immediately. If saving fails, the source stays in the editor and the status bar offers Retry save.

### Smart completion

Typing `\` offers commands. More importantly, it knows your project:

- **`\cite{`** lists every entry in your .bib files
- **`\ref{`** lists every \\label in the project
- **`\includegraphics{`** lists the images in the project
- **`\input{`** lists the .tex files in the project
- **`\begin{`** completes environments and adds \\end automatically

### Outline

Open the outline icon in the sidebar to see sections, Beamer frames and float captions of the current file; click to jump.

Projects reopen on the last active file. In `Ctrl+P`, type `intro.tex:36` or `intro.tex:36:5` to jump to a line or column.

### Find & replace

- `Ctrl+F` — find in the current file (match count, Enter for next)
- `Ctrl+H` — replace one by one or all, with case matching
- `Ctrl+Shift+F` — search the whole project, then use arrow keys to pick a result and Enter to open it

### Drag & drop

Drag an image from the file tree into the editor to get a complete `figure` environment; drag a .tex file to get `\input{}`; drop files from your computer to upload them.

**See also**

- 📚 [Add references →](bibliography.md)

---

← [Tour the interface](interface.md) · [Bibliography](bibliography.md) →
