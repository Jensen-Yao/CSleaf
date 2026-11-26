# ✨ AI assistant

> Set up a key, explain errors, polish, translate

[← Contents](../index.md)

### What it can do

- **解读错误** the ✨ next to any problem: cause, solution, and a fix you can apply in one click when it is sure
- **润色** select text, right-click → **AI: polish selection**, for more natural academic wording
- **翻译** Chinese ↔ English, keeping every LaTeX command and formula
- **解释代码** when a piece of TikZ or package usage is unclear
- **自由提问** the box at the bottom of the AI panel; answers with the current file as context

### Set it up

1. Open **Settings → AI**.
2. Click a provider preset (GLM, DeepSeek, Kimi, Qwen, OpenAI, OpenRouter, SiliconFlow, or local Ollama).
3. Paste the API key; the link in settings takes you to get one.
4. Click **Send a test message** to confirm it works.

### Privacy

- The key lives only in `workspace/settings.json` on your computer; the local server forwards requests, so the browser never sees it.
- Using AI sends the relevant source snippet or your selection to the provider you configured.
- Compiling and rule checks are fully local; not configuring AI affects nothing else.

### Using a local model (Ollama)

Install and run [Ollama](https://ollama.com), pull a model with `ollama pull qwen2.5:7b`, then pick **Ollama (local)** in settings. No key needed and nothing leaves your computer.

> **Tip**  
> AI never edits your files on its own — suggestions are shown first and applied only when you click **Apply fix**.

---

← [Troubleshooting](troubleshooting.md) · [Real-time LAN collaboration](collab.md) →
