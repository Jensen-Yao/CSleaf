# 🔍 常见报错速查

> 最常遇到的 LaTeX 报错与对应解法

[← 目录](../index.md)

### Undefined control sequence

**命令不存在。** 三种原因：拼写错误；没有载入提供该命令的宏包；命令只在特定文档类里可用。波浪线会框出那个命令，规则检查会告诉你需要哪个宏包。

### Missing $ inserted

**在正文里用了数学符号。** 最常见的是下标 `_` 和上标 `^` 写在数学模式之外。把它们放进 `$…$` 里。

错误写法：

```latex
The file name is file_1.txt.
The result is x^2.
```

正确写法：

```latex
The file name is file\_1.txt.      % 转义下划线
The result is $x^2$.
```

### File `xxx.sty' not found

**缺少宏包。** 波浪线会直接框住 `\usepackage{xxx}` 那一行。解决：安装该宏包（TeX Live 用 `tlmgr install xxx`），或换用已安装的宏包。

### Extra alignment tab has been changed to \\cr

**表格某一行的 `&` 太多**，超出了 `\begin{tabular}{lcc}` 定义的列数。检查这一行，或增加列格式里的字母。

### 中文全部消失，或报 Unicode character … not set up

**用了 pdflatex 编译中文。** 把编译器切换为 `xelatex`（规则检查会提示并提供一键切换），或在导言区加载 `ctex` 宏包。

### LaTeX Error: Missing \\begin{document}

**通常不是真的缺它**，而是导言区里更早的错误把它「吃掉」了——先修问题面板里排在最前面的那个错误。

### Reference `x' on page 1 undefined

**引用了不存在的标签，或刚添加还没重新编译。** 再编译一次；仍有问题就检查 `\ref{x}` 与 `\label{x}` 的拼写是否一致。

### Overfull \\hbox

**这一行内容超出了页边距**，不是错误。PDF 里能看到文字伸出页面。可通过调整措辞、换行位置，或使用 `\linebreak`、缩小的图片宽度解决。这类提示只在问题面板里显示。

### 编译很久不停 / 想中断

编译按钮会变成停止按钮，点击后立即中断。默认超时 120 秒（针对整次编译，包括所有轮次和参考文献工具），可在「设置 → 编译」里调整。

**相关章节**

- 🛠️ [问题还没解决？看故障排查 →](troubleshooting.md)

---

← [看懂并修复报错](diagnostics.md) · [选择编译器](compilers.md) →
