# ✨ AI assistant

> Set up a key, explain errors, polish, translate

[← Contents](../index.md)

### What it can do

- **解读错误** click AI next to a problem to see the cause, a solution, and a suggested fix when available
- **润色** select text, right-click → **AI: polish selection**, for more natural academic wording
- **翻译** Chinese ↔ English, keeping every LaTeX command and formula
- **解释代码** when a piece of TikZ or package usage is unclear
- **自由提问** Ask from the bottom of the AI panel. Choose **Attach editor text** for a selection or nearby source, then click it to preview. Clear **Include prior turns** to ask without the three most recent completed turns.

### Set it up

1. Open **Settings → AI**.
2. Click a provider preset (GLM, DeepSeek, Kimi, Qwen, OpenAI, OpenRouter, SiliconFlow, or local Ollama).
3. Enter the model and API key. Local services can leave the key blank.
4. Click **Save and test model** to verify generation. Use **List models** to discover model IDs when the provider supports it.

### Privacy

- The key lives only in `workspace/settings.json` on your computer; the local server forwards requests, so the browser never sees it.
- Questions, attached source, and diagnostic context go to the configured provider. Use **New conversation** to start a separate session.
- Compiling and rule checks are fully local; not configuring AI affects nothing else.

### Using a local model (Ollama)

Install and run [Ollama](https://ollama.com), pull a model with `ollama pull qwen2.5:7b`, then pick **Ollama (local)** in settings. No key needed and nothing leaves your computer.

> **Tip**  
> Choose **Review changes** to see the diff. The assistant flags detected changes to math, citations, and commands. Confirm these changes before applying a polish or translation. Applied edits can be undone in the editor.

---

← [Troubleshooting](troubleshooting.md) · [Real-time LAN collaboration](collab.md) →
