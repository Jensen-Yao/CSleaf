# ❓ FAQ

> The questions everyone asks

[← Contents](../index.md)

### How is CSleaf different from Overleaf?

CSleaf runs on your own computer: no account, works offline, no compile limits, with an Overleaf-style interface. It adds token-level error diagnostics, one-click fixes, your own AI, and LAN collaboration.

### Where are my papers stored? Are they uploaded?

Everything is in the `workspace/` folder of your CSleaf directory, as ordinary files. Nothing is uploaded and there is no telemetry. The only network use is when you fetch a DOI or call an AI.

### Can I move my Overleaf project here?

Yes. In Overleaf choose **Menu → Download → Source** to get a ZIP, then click **Import ZIP** on the CSleaf home page.

### Does it work offline?

Writing, compiling, preview and diagnostics all work offline. Only DOI lookup and AI need a network (local Ollama excepted); the initial install needs one too.

### Anything special for Chinese papers?

No. With the `latexmk` compiler CSleaf switches to xelatex automatically, or simply use the Chinese article template. Windows' built-in Chinese fonts work out of the box.

### I clicked Compile and it says "up to date"

The sources are exactly what the last successful compile used, so the compile was skipped — the PDF is already current. Press `Ctrl+Shift+Enter` to compile in full. See [Choosing a compiler](compilers.md).

### Does collaboration work over the internet?

It is designed for a LAN (same Wi-Fi). Over the internet, use a tool such as Tailscale or ZeroTier to put both computers on one virtual network; the share panel lists such addresses.

### Is AI required? Does it read my whole paper?

It is entirely optional. When used, only the relevant snippet (about 30 lines around the error) or your selection is sent. Not using AI affects nothing else.

### How do I back up?

- Copy the `workspace/` folder.
- Or export a project as a ZIP.
- Or keep `workspace/` in a Git repository.

### How do I move to another computer?

On the new machine install Node.js and TeX, clone CSleaf, and copy the old `workspace/` folder over.

### Is CSleaf free?

Yes, MIT licensed and on GitHub. AI usage is billed by whichever AI provider you use.

---

← [Settings explained](settings.md)
