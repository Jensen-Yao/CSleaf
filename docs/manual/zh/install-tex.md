# 📦 安装 TeX 发行版

> 「未检测到 TeX」时怎么做

[← 目录](../index.md)

CSleaf 需要 TeX 发行版才能编译。以下任选其一：

| 发行版 | 系统 | 大小 | 说明 |
| --- | --- | --- | --- |
| TeX Live | Windows / macOS / Linux | 约 4–8 GB（完整版） | 最推荐，一次装好所有宏包 |
| MiKTeX | Windows | 较小，按需下载 | 首次用到新宏包时会联网下载 |
| TinyTeX | 全部 | 约 300 MB | 轻量；缺宏包时用 `tlmgr install` 补装 |

### Windows：安装 TeX Live

1. 打开 [tug.org/texlive/windows.html](https://tug.org/texlive/windows.html)，下载 `install-tl-windows.exe`。
2. 运行安装程序，选择「Advanced」可自定义安装位置（例如装到 D 盘），其余保持默认即可。安装需要一段时间。
3. 安装完成后回到 CSleaf，点状态栏的 TeX 状态，或打开「设置 → 编译 → 重新检测 TeX」。

### macOS

```bash
brew install --cask mactex-no-gui
# 或者安装轻量的 TinyTeX：
curl -sL https://yihui.org/tinytex/install-bin-unix.sh | sh
```

### Linux

```bash
sudo apt install texlive-full          # Debian / Ubuntu
sudo dnf install texlive-scheme-full    # Fedora
```

### CSleaf 找不到已安装的 TeX？

CSleaf 会自动扫描 PATH 以及各盘符下的 `texlive`、`MiKTeX`、`TinyTeX` 目录。如果装在了特殊位置：打开「设置 → 编译 → 高级选项」，填入 TeX 可执行文件所在的目录，例如 `E:\texlive\2026\bin\windows`，然后点「重新检测 TeX」。

> **提示**  
> 检测成功后，状态栏会显示绿色的发行版名称，设置页会列出 pdflatex、xelatex、latexmk、bibtex、synctex 是否可用。

---

← [选择编译器](compilers.md) · [故障排查](troubleshooting.md) →
