# 🛠️ Troubleshooting

> Checklists for compile, PDF, collaboration and AI problems

[← Contents](../index.md)

### Nothing happens when I compile

- Check the status bar for a TeX distribution; if absent, [install one](install-tex.md).
- Is **Main file** the one containing `\documentclass`?
- A request made while a compile runs is queued and runs as soon as it finishes — watch the status bar.

### The PDF preview is empty or stale

- With errors present the PDF may be the previous one — fix the first error.
- "Up to date" in the status bar means the sources have not changed since the last compile. If you are sure they did, press `Ctrl+Shift+Enter` to rebuild.
- Click the refresh button in the PDF toolbar.
- Blank pages or Unicode errors for Chinese: switch the compiler to `xelatex`.

### The compile was killed by the timeout

Large documents, first-time TikZ use or font caches can be slow. Raise the timeout under **Settings → Compile** (up to 10 minutes), or look for a loop in the source (an unclosed loop, a recursive definition). The timeout covers the whole compile, all passes and tools included.

### A .sty file is reported missing

Rare with a full TeX Live. On TinyTeX or a minimal install run `tlmgr install NAME` in a terminal (the name without .sty, e.g. `tlmgr install booktabs`), then recompile.

### Collaboration: the link does not open for others

- Both must be on the **same LAN** (same router or Wi-Fi). Guest networks may isolate devices.
- On first use Windows may show a firewall prompt — allow it for private networks.
- The share panel lists several addresses; prefer the one without names like VMware or Tailscale.
- The link is invalid once the host stops sharing or resets it.

### AI: the request failed

- "Not configured": pick a provider and enter a key under **Settings → AI**.
- HTTP 401/403: the key is wrong or out of credit.
- HTTP 404: wrong model name — use the one from your provider's docs.
- Some overseas providers may be unreachable from mainland China; GLM or DeepSeek are good alternatives.

### Word / PowerPoint files will not preview

These need LibreOffice (free) on this computer. Install it, restart CSleaf, and **Settings → Compile** will say LibreOffice was found. Without it, .docx opens in a simplified layout.

### Port in use / failed to start

```bash
# If port 4513 is taken, start on another port
# Windows (PowerShell)
$env:PORT=8080; npm start
# macOS / Linux
PORT=8080 npm start
```

Usually this just means CSleaf is already running — open [127.0.0.1:4513](http://127.0.0.1:4513).

### Reporting a problem

Use **Settings → About → Copy diagnostics** and paste it into a GitHub issue with the steps to reproduce.

---

← [Install a TeX distribution](install-tex.md) · [AI assistant](ai.md) →
