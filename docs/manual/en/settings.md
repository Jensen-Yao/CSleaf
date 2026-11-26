# 🔧 Settings explained

> What each setting does and what to pick

[← Contents](../index.md)

### Compile

| Setting | Effect | Advice |
| --- | --- | --- |
| TeX environment | detection result, engine availability, install path | if not found, follow the guide |
| Compiler | default compiler for new projects | latexmk |
| Timeout | longest compile time, 10–600 s | 120 s default; raise for big documents |
| Auto-compile on save | compile after you stop typing | on |
| Open browser on start | open the page after `npm start` | as you like |
| Snapshot before compile | feeds version history | on |
| Allow shell-escape (per project) | lets the compile run external programs; needed by minted etc. | only for trusted documents; a security risk |

### Editor

- font size, word wrap, minimap
- rule checker: turn off to hide rule squiggles
- scroll the PDF to the cursor after a manual compile
- PDF night mode: inverted colours

### Appearance

Dark / light theme, Chinese / English UI, and **the name shown when collaborating**.

### AI

See [AI assistant](ai.md).

### About

Version, GitHub links, and **Copy diagnostics** — attach it when reporting a problem.

---

← [Keyboard shortcuts](shortcuts.md) · [FAQ](faq.md) →
