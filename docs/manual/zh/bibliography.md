# 📚 参考文献

> 用 DOI 一键添加文献、管理 .bib、引用

[← 目录](../index.md)

### 一键添加文献

1. 打开侧栏的「文献」面板。
2. 把 DOI、arXiv 链接或编号粘贴到输入框，按回车。例如 `10.1038/nature12373` 或 `https://arxiv.org/abs/1706.03762`。
3. CSleaf 会联网抓取 BibTeX 条目并追加到项目的 .bib 文件；已有同一条目时不会重复添加。

### 引用

在「文献」面板点击任意条目会复制 `\cite{key}`；在编辑器输入 `\cite{` 会直接列出所有条目。

### 在论文中引入文献库

在导言区（\begin{document} 之前）放：

```latex
\usepackage[numbers,sort&compress]{natbib}   % 可选：作者-年份样式

% 放在 \end{document} 之前：
\bibliographystyle{plainnat}              % 或 IEEEtran、elsarticle-num 等
\bibliography{references}                % 文件名，不带 .bib
```

使用 `latexmk` 编译时，BibTeX（biblatex 文档则是 biber）会在需要时自动运行，无需手动执行。若引用显示为 `[?]`，多半是 .bib 里没有这个 key——规则检查会直接在 `\cite{}` 下划线提示。

> **注意**  
> 没有 .bib 文件时，首次粘贴 DOI 会自动创建 `references.bib`。

---

← [日常写作](write-basic.md) · [模板：使用、预览与自建](templates.md) →
