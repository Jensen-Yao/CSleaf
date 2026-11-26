# ✍️ Everyday writing

> Autosave, completion, outline, find & replace

[← Contents](../index.md)

### Saving

No need to save: edits reach disk about a second after you stop typing. A dot on the tab marks unsaved changes; `Ctrl+S` saves at once.

### Smart completion

Typing `\` offers commands. More importantly, it knows your project:

- **`\cite{`** lists every entry in your .bib files
- **`\ref{`** lists every \\label in the project
- **`\includegraphics{`** lists the images in the project
- **`\input{`** lists the .tex files in the project
- **`\begin{`** completes environments and adds \\end automatically

### Outline

Open the outline icon in the sidebar to see sections, Beamer frames and float captions of the current file; click to jump.

### Find & replace

- `Ctrl+F` — find in the current file (match count, Enter for next)
- `Ctrl+H` — replace one by one or all, with case matching
- `Ctrl+Shift+F` — search the whole project (regex supported)

### Drag & drop

Drag an image from the file tree into the editor to get a complete `figure` environment; drag a .tex file to get `\input{}`; drop files from your computer to upload them.

**See also**

- 📚 [Add references →](bibliography.md)

---

← [Tour the interface](interface.md) · [Bibliography](bibliography.md) →
