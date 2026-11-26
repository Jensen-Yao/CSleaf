# ⚙️ 选择编译器

> latexmk、pdflatex、xelatex 到底选哪个

[← 目录](../index.md)

> **提示**  
> 一句话：**用 latexmk 就对了。** 它会自动选择引擎、按需多次编译、运行参考文献，中文文档也无需你操心。

| 编译器 | 适合 | 说明 |
| --- | --- | --- |
| latexmk | 几乎所有情况，推荐 | 自动识别引擎：文档含中文时自动改用 xelatex；自动多轮编译与 BibTeX |
| pdflatex | 纯英文文档 | 最经典、最快，但不支持中文 |
| xelatex | 中文文档 | 直接使用系统字体 |
| lualatex | 需要现代宏包时 | 较新，兼容性好，速度稍慢 |

### 为什么要区分引擎

pdflatex 处理不了中文这类需要 Unicode 与系统字体的文字。xelatex 和 lualatex 可以。过去你需要自己记住「写中文要换引擎」，在 CSleaf 里选 `latexmk` 后这一步是自动的——状态栏会显示本次实际使用的引擎。

### 什么时候需要手动指定

- 目标期刊或学校明确要求某个引擎
- 文档用了 `\usepackage{fontspec}` 等只在 xelatex / lualatex 下可用的宏包
- 编译结果不对，想排除引擎因素

在顶部工具栏点编译器名称即可切换，选择会随项目保存。

### 引擎与中文字体

xelatex 使用你系统里安装的字体。Windows 上通常有宋体、黑体、微软雅黑，开箱即用；macOS 与 Linux 若提示字体缺失，可加载 `ctex` 宏包使用它自带的字体集，或安装字体后在导言区用 `\setCJKmainfont` 指定。

---

← [常见报错速查](common-errors.md) · [安装 TeX 发行版](install-tex.md) →
