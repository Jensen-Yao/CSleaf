# 👥 Real-time LAN collaboration

> Share links, permissions, how others join

[← Contents](../index.md)

Collaboration happens **on your LAN**: your computer is the host; co-authors open a link in their browser and edit with live cursors. Files stay on your machine; no cloud account involved.

### Start sharing

1. Open the project and select **LAN collaboration** from **More actions**.
2. Choose **Can edit** or **View only**.
3. Send the link, or let them scan the QR code.

> **Note**  
> On first use Windows may show a firewall prompt; allow private networks. If it was dismissed, co-authors cannot connect — allow Node.js in the Windows firewall settings.

### How a co-author joins

1. Make sure you are on the same Wi-Fi or router as the host.
2. Open the link in a browser (desktop Chrome or Edge recommended).
3. Enter your name and click **Join**.

### Permissions

| Mode | Co-authors can |
| --- | --- |
| Can edit | edit every file, upload images, compile |
| View only | read the source, view the PDF, compile |

Switch modes any time in the share panel; the link stays the same. View-only guests get a read-only editor, and any change they attempt is refused by the server.

### Security notes

- The link is the key: anyone who has it can open **this one project**. Click **Stop sharing**, or **Reset link** to invalidate the old one.
- Co-authors cannot see your other projects, settings or AI key.
- Without sharing, CSleaf is reachable only from this computer.
- All edits are saved in the host's `workspace/` folder.

### Compiling together

Anyone can compile and everyone sees the refreshed PDF; autosave and auto-compile also apply to collaborative edits.

### Which network address to use

The share panel puts the most likely working address first. Entries named VMware, VirtualBox, Tailscale or WSL are virtual adapters that usually cannot be reached on the LAN; prefer the Wi-Fi or Ethernet address.

---

← [AI assistant](ai.md) · [Layout & drag and drop](layouts.md) →
