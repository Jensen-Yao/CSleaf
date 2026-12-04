# 📁 项目与文件管理

> 新建、导入导出、上传图片、拆分章节、主文档

[← 目录](../index.md)

### 文件在哪里

每个项目是 CSleaf 目录下 `workspace/` 里的一个文件夹，都是普通的 `.tex`、`.bib`、图片文件。你可以直接用资源管理器打开、用 Git 管理，或拷贝到别处。

### 文件操作

在文件树里**右键**文件或文件夹：新建文件/文件夹、重命名、删除。把 `.tex` 文件设为「主文档」可更改编译入口。

### 添加图片

- 点文件树顶部的上传按钮，或把图片直接拖到文件树 / 编辑器里。
- 支持 PNG、JPG、PDF、EPS。把图片从文件树拖进编辑器会自动生成 figure 环境。
- 建议放在 `figures/` 文件夹里，引用时写相对路径：`\includegraphics{figures/fig1.png}`。

> **注意**  
> 不要使用 `C:\Users\…` 这样的绝对路径——换一台电脑或在 Overleaf 上会找不到图片。规则检查会对此给出提示。

### 拆分长文档

把每一章放进单独的文件，在主文档里引入：

```latex
\documentclass{report}
\begin{document}
\tableofcontents
\input{chapters/intro}        % 对应 chapters/intro.tex
\input{chapters/method}
\input{chapters/experiments}
\end{document}
```

注意：被引入的文件里**不要写** `\documentclass` 和 `\begin{document}`。规则检查会提醒这一点。

### 导入与导出

- **导入** 首页「导入 ZIP」：上传压缩包（如从 Overleaf 或 GitHub 下载的项目）。自动找到主 .tex 文件。
- **导出** 项目卡片上的下载图标：打包为 ZIP，不含编译中间文件。

### 多文件项目的主文档

点「编译」旁边的箭头，再选「主文档」可查看所有 .tex 文件。默认主文档含有 `\documentclass`，宽屏状态栏也会显示当前主文档。

**相关章节**

- 🕰️ [改坏了怎么恢复？→](history.md)

---

← [版本历史](history.md) · [预览不同格式](previews.md) →
