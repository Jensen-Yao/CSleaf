# 🐞 Understand and fix errors

> Squiggles, explanations, quick fixes, problems panel

[← Contents](../index.md)

### Two kinds of checks

- **规则检查** runs the moment you save, no compile needed; catches unpaired environments, undefined references, table column mismatches and more than 25 other rules.
- **编译诊断** after each compile, matches the TeX log against your source to point at **the exact token that failed**.

### What the squiggles mean

- **红色** error: breaks the compile or the PDF
- **黄色** warning: compiles, but the result may be wrong

Hover a squiggle to read what is wrong and how to fix it — in plain Chinese.

### One-click fixes

When the cursor sits on a line that has a known fix, a light bulb 💡 appears (or press `Ctrl+.`) offering repairs such as:

- remove a stray `\end{}` or insert the missing one
- add `~` before a reference so the word and number stay together
- add the missing package to the preamble
- switch a Chinese document to xelatex

### Problems panel

Open with `Ctrl+J`. Filter by errors or warnings. Typesetting nudges (overfull/underfull) are grouped separately and never drawn as squiggles.

> **Tip**  
> Let AI analyse it: the ✨ button beside each problem gives cause, solution and a suggested edit — see [AI assistant](ai.md).

**See also**

- 🔍 [Common errors →](common-errors.md)

---

← [Templates: use, preview, make your own](templates.md) · [Common errors, quickly](common-errors.md) →
