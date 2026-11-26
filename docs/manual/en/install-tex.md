# 📦 Install a TeX distribution

> What to do when no TeX is found

[← Contents](../index.md)

CSleaf needs a TeX distribution to compile. Pick one of these:

| Distribution | System | Size | Notes |
| --- | --- | --- | --- |
| TeX Live | Windows / macOS / Linux | ~4–8 GB (full) | most recommended; every package included |
| MiKTeX | Windows | smaller, downloads on demand | fetches packages online on first use |
| TinyTeX | all | ~300 MB | lightweight; add packages with `tlmgr install` |

### Windows: install TeX Live

1. Open [tug.org/texlive/windows.html](https://tug.org/texlive/windows.html) and download `install-tl-windows.exe`.
2. Run it. Use **Advanced** to change the install location (e.g. another drive); otherwise keep the defaults. It takes a while.
3. Back in CSleaf, click the TeX status in the status bar, or **Settings → Compile → Re-detect TeX**.

### macOS

```bash
brew install --cask mactex-no-gui
# or the lightweight TinyTeX:
curl -sL https://yihui.org/tinytex/install-bin-unix.sh | sh
```

### Linux

```bash
sudo apt install texlive-full          # Debian / Ubuntu
sudo dnf install texlive-scheme-full    # Fedora
```

### CSleaf does not see an existing install?

CSleaf scans your PATH and common `texlive`, `MiKTeX` and `TinyTeX` folders on every drive. For an unusual location, open **Settings → Compile → Advanced**, enter the folder that holds the TeX executables (e.g. `E:\texlive\2026\bin\windows`) and click **Re-detect TeX**.

> **Tip**  
> Once detected, the status bar shows the distribution in green, and Settings lists which of pdflatex, xelatex, latexmk, bibtex and synctex are available.

---

← [Choosing a compiler](compilers.md) · [Troubleshooting](troubleshooting.md) →
