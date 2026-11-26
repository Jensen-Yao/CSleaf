# 🕰️ Version history

> Automatic snapshots, compare, restore

[← Contents](../index.md)

Never lose work again. CSleaf snapshots the project **before every compile** (when something changed), and you can snapshot manually any time.

- `Ctrl+Shift+H` — open version history

### Compare versions

Click **Compare** on any snapshot to see it side by side with the current file, with changes highlighted. Switch files at the top.

### Restore

**Restore** brings the project files back to that snapshot. **The current state is saved first**, so restoring can itself be undone — look for the "before restore" entry in the list.

### Where snapshots come from

| Label | Meaning |
| --- | --- |
| manual compile | you clicked compile |
| auto compile | compile after saving (at most every 10 minutes) |
| before restore | saved automatically before a restore |
| saved | you clicked **Save snapshot** |

Up to 60 snapshots are kept per project; the oldest are pruned. Snapshots of failed compiles carry a red **failed** badge, which helps you find the last version that still compiled.

---

← [Layout & drag and drop](layouts.md) · [Projects & files](files.md) →
