<div align="center">

<img src="docs/assets/banner.png" width="880" alt="CSleaf — 写论文，不必上云。本地优先的 Overleaf 风格 LaTeX 编辑器：报错精确到命令并附中文解释，只在需要时编译"/>

**本地优先的 Overleaf 风格 LaTeX 编辑器** &nbsp;·&nbsp; A local-first, Overleaf-style LaTeX editor

[![Version](https://img.shields.io/badge/version-1.4.0-34d399.svg)](https://github.com/Jensen-Yao/CSleaf/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)
[![Docs](https://img.shields.io/badge/文档-用户手册-7dd3fc.svg)](docs/manual/index.md)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-2d3946)](#-快速开始-quick-start)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-34d399.svg)](#-贡献-contributing)

*无需 Docker · 无需联网 · 数据完全留在本机* &nbsp;·&nbsp; *No Docker · No cloud · Your papers never leave your machine*

[在线试试](https://jensen-yao.github.io/CSleaf/#demo) · [主页](https://jensen-yao.github.io/CSleaf/) · [功能特性](#-功能特性-features) · [界面预览](#-界面预览-screenshots) · [快速开始](#-快速开始-quick-start) · [使用文档](#-使用文档-help--docs) · [快捷键](#️-快捷键-shortcuts)

</div>

## 🎬 30 秒看它在做什么

敲错一个命令，CSleaf 用波浪线精确框住它，悬停能看到中文解释，点行首的灯泡一键修好，再编译一次引用就恢复了：

<img src="docs/assets/demo.gif" width="880" alt="CSleaf 演示动画：\citep 被敲成 \citepp，波浪线框住出错的命令，悬停显示中文解释，一键修复后重新编译，引用从 [?] 恢复为 [3]" />

> **想自己动手？** [在线交互演示](https://jensen-yao.github.io/CSleaf/#demo)无需安装，五章带你走一遍：写作与自动编译、看懂报错并修复、源码 ⇄ PDF 跳转、局域网协作、版本历史。每一章都可以自己点。
>
> <a href="https://jensen-yao.github.io/CSleaf/#demo"><img src="https://img.shields.io/badge/▶_在线交互演示-无需安装-34d399.svg" alt="在线交互演示"/></a>

<table>
<tr>
<td width="33%" valign="top">

**看得懂的错误**<br>
不是「第 55 行有问题」，而是正好框住出错的那个命令，用中文告诉你原因和改法。灯泡一点，常见错误当场修好。

</td>
<td width="33%" valign="top">

**只在需要时编译**<br>
源文件没变就直接跳过，改一个字大多只跑一轮。轮数与 latexmk 相同，省掉的是它启动的那零点几秒。

</td>
<td width="33%" valign="top">

**数据留在本机**<br>
没有账号，没有遥测，没有上传。不开启协作时服务只监听 127.0.0.1；AI 密钥只存在你电脑上的一个文件里。

</td>
</tr>
</table>

---

## ✨ 为什么做 CSleaf？Why CSleaf?

写论文时你可能有这些困扰：

- **Overleaf** 好用但要联网、免费版编译有限制，私有化部署又要拖一整套 Docker；
- **TeXstudio / TeXmaker** 功能全，但界面停留在上个时代，PDF 预览体验割裂；
- **VS Code + LaTeX Workshop** 强大，但配置繁琐，不是为「打开就写」设计的；
- 报错时只知道「第几行出错了」，却不知道**是哪个命令**、**为什么**、**怎么改**。

**CSleaf 把 Overleaf 的体验搬回本地，并让排错像用现代 IDE 一样直观**：一条命令启动，浏览器里获得完整的三栏写作环境；错误精确到出错的那个命令，附带中文解释和一键修复，还能接你自己的 AI 做深度分析。所有数据都在你自己的磁盘上。

## 🌟 功能特性 Features

### 🐞 智能诊断——错误精确到命令，而不是一行
- **波浪线定位到出错的命令**：解析 TeX 日志并与源码比对，`\undefinedcmd`、多余的 `&`、拼错的 `\ref{…}` 都会准确框出
- **中文解释**：悬停或问题面板里直接说明「原因 / 怎么改」，不用再搜英文报错
- **一键快速修复**：行首灯泡提供修复，如删除多余的 `\end{}`、补全环境、在引用前加 `~`、导言区添加缺失宏包、中文文档一键切换 xelatex
- **实时规则检查**（无需编译，保存即刷新）：环境不配对、`$`/大括号未闭合、引用不存在的标签、文献条目缺失、图片 / `\input` 文件不存在、**表格列数与列格式不符**、`\label` 写在 `\caption` 之前、用了命令却没载入对应宏包、中文文档却用 pdflatex、绝对路径图片等 25+ 条规则
- **问题面板**：编译错误、警告与规则检查合并展示，可筛选，点击直达；排版提示（overfull / underfull）单独归类，不在编辑器里刷屏

### ⚡ 编译快，而且只在需要时编译
- **直接调用引擎，不再经过 latexmk**：要不要再跑一轮、要不要运行 BibTeX / biber / makeindex，由 CSleaf 自己判断——依据和 latexmk 相同（引擎写出的记录文件与日志），省掉的是启动 latexmk 本身的约 0.7 秒
- **没有改动就不编译**：源文件与上次编译成功时完全一致就直接跳过（约 1 毫秒），状态栏显示「已是最新」；有报错的编译则从不跳过，装好缺失的宏包后再点编译即可
- **大多数修改只跑一轮**：改错字、增删一句话通常一轮就够，交叉引用、目录或参考文献变了才多跑；轮数与 latexmk 相同，页数逐模板核对一致
- **编译中继续写不会丢**：新的编译请求自动排队，上一轮一结束就接着编
- 状态栏显示本次编译耗时，悬停可看跑了几轮；`Ctrl+Shift+Enter` 随时可强制重新编译；点「停止」立即生效
- 本机实测（Windows · TeX Live 2026，机器空闲时跑 5 轮取中位）：修改后重新编译 **3.0 秒 → 2.2 秒**（约 1.4 倍；只改错字 1.4–1.8 倍，9 种修改里有 5 种只需一轮引擎）；保存但没有改动 **0.74 秒 → 1 毫秒**（始终跳过）

### 🤖 AI 助手——接你自己的 API Key
- **一键解读**：任何错误旁的 ✨ 按钮，AI 给出「原因 / 解决方法 / 修改建议」，能确定时附**可一键应用的修复**
- **润色 / 翻译 / 解释**：选中文字右键即可，保留所有 LaTeX 命令与公式，结果可一键替换选区
- **自由提问**：结合当前文件或选区回答写作问题
- 兼容 OpenAI 接口：内置**智谱 GLM、DeepSeek、Kimi、通义千问、OpenAI、OpenRouter、硅基流动**预设，也支持本地 **Ollama**
- **密钥只保存在本机** `workspace/settings.json`，请求由本地服务转发，浏览器永远拿不到密钥；编译与规则检查完全离线，不依赖 AI

### 👥 局域网实时协作
- **真正的实时同编**（基于 Yjs CRDT）：同一局域网的合作用浏览器打开链接即可加入，看到彼此带姓名的彩色光标，同时编辑互不覆盖
- **分享链接 + 二维码**，可随时切换「可编辑 / 仅查看」，只读访客的修改会在服务端被拒绝
- 共享编译结果：任何一方编译，所有人的 PDF 同步刷新；在线成员一目了然
- **令牌鉴权**：访客只能访问被分享的那个项目；AI 密钥、项目列表、设置对访客不可见
- 不开启协作时服务只监听本机；并内置针对跨站请求与 DNS 重绑定的防护

### 📄 更多格式预览
- **Markdown**：KaTeX 公式、代码高亮、表格（渲染结果经消毒，可安全打开外部文件），一键切回源码
- **Word / PowerPoint / Excel / RTF**（.doc .docx .pptx .xlsx …）：通过本机 LibreOffice 转 PDF 高保真预览；没有 LibreOffice 时 .docx 退化为简化排版
- 图片（点击缩放）、独立 PDF、HTML（沙箱）、CSV/TSV 表格、音视频

### 🖥️ 布局随你摆
- **5 种布局预设**：三栏 / 上下 / PDF 在左 / 仅编辑器 / 仅 PDF（`Alt+1…5`）
- 窄窗可切换编辑器和 PDF，也可从顶栏打开项目侧栏。宽屏可拖动分隔条调整尺寸，按方向键微调，双击复位。
- 编辑器、PDF 和停靠侧栏可一键最大化，`Esc` 还原
- **拖放**：把文件树里的图片拖进编辑器自动生成 `figure` 环境，拖 `.tex` 生成 `\input{}`；把系统里的文件拖进来直接上传；标签页可拖动排序

### 🚀 写作增效
- **项目库**：按项目名、主文档或模板筛选，按更新时间或名称排序。重新打开项目会恢复上次查看的文件。
- **保存状态**：状态栏显示保存进度。保存失败可重试，编译会等到写入成功。快速打开支持 `文件名:行号:列号`。
- **版本历史**：每次编译前自动快照，可**并排对比**任意两个版本、一键恢复
- **全项目搜索**（支持正则 / 大小写 / 全词），点击结果直达
- **DOI / arXiv → BibTeX**：粘贴链接自动抓取并追加到 `.bib`
- **编译器自动选择**：`latexmk` 模式下自动识别中文文档改用 xelatex，新手不必纠结该选哪个
- 编译后 PDF 自动定位到光标处、PDF 夜间模式、用系统阅读器打开 PDF、清理辅助文件
- 8 → **19 个内置模板**，每个都有真实编译预览与中文详解，支持把自己的项目**存为模板**、从 ZIP 导入模板

## 🖼️ 界面预览 Screenshots

| 诊断：波浪线精确到命令，悬停显示中文解释 | 问题面板：编译错误、规则检查与一键修复 |
|---|---|
| <img src="screenshots/diagnostics.png" alt="波浪线精确框出拼错的命令，悬停卡片显示中文解释"/> | <img src="screenshots/editor.png" alt="问题面板列出错误与规则检查结果，附中文解释"/> |

| 版本对比：增删一目了然，一键恢复 | 分享面板：可编辑 / 仅查看，令牌随时收回 |
|---|---|
| <img src="screenshots/history.png" alt="两个版本并排对比"/> | <img src="screenshots/share.png" alt="分享面板：权限选择与安全说明"/> |

| Markdown 预览：公式、表格、代码 | 全项目搜索：正则 / 大小写 / 全词 |
|---|---|
| <img src="screenshots/preview.png" alt="Markdown 预览"/> | <img src="screenshots/search.png" alt="全项目搜索"/> |

<details>
<summary>更多截图：AI 解读、帮助中心、模板库、主题</summary>

| AI 解读编译错误 | 帮助中心（<code>F1</code>，可搜索） |
|---|---|
| <img src="screenshots/ai.png" alt="AI 解读编译错误并给出修复"/> | <img src="screenshots/help.png" alt="帮助中心"/> |

| 首次使用的上手清单 | 模板库：19 套，全部真机编译预览 |
|---|---|
| <img src="screenshots/onboarding.png" alt="上手清单"/> | <img src="screenshots/templates.png" alt="模板库"/> |

| 浅色主题 | 首页 |
|---|---|
| <img src="screenshots/light.png" alt="浅色主题"/> | <img src="screenshots/home.png" alt="首页"/> |

| 帮助中心 · 搜索 | Help Center (English) |
|---|---|
| <img src="screenshots/help-search.png" alt="帮助搜索"/> | <img src="screenshots/help-en.png" alt="Help Center in English"/> |

| 加入协作 |  |
|---|---|
| <img src="screenshots/join.png" alt="加入协作"/> |  |

</details>

## 🚀 快速开始 Quick Start

### 0. 前置条件：安装 TeX 发行版

CSleaf 只负责编辑和调用编译器，需要一个 TeX 发行版：

| 系统 | 推荐 | 安装方式 |
|---|---|---|
| Windows | **TeX Live**（全量）或 MiKTeX | [tug.org/texlive](https://tug.org/texlive/) · `install-tl-windows.exe` |
| macOS | MacTeX / TinyTeX | `brew install --cask mactex-no-gui` |
| Linux | TeX Live | `sudo apt install texlive-full` |

> CSleaf 会自动扫描 PATH 以及各盘符下的 TeX Live / MiKTeX / TinyTeX 安装（包括 `E:\texlive\2026` 这类非 C 盘安装），也可在 **设置** 中手动指定路径。
> 可选：安装 [LibreOffice](https://www.libreoffice.org/) 以获得 Word / PPT / Excel 的高保真预览。

### 1. 启动 CSleaf

```bash
git clone https://github.com/Jensen-Yao/CSleaf.git
cd CSleaf
npm run setup     # 安装依赖 + 构建前端
npm start         # 启动 → 自动打开 http://127.0.0.1:4513
```

Windows 下也可以直接**双击 `CSleaf-双击启动.vbs`**（无窗口启动并打开浏览器）。

从模板新建项目 → `Ctrl+Enter` 编译 → 开始写作 🎉

> 端口可用 `PORT=8080 npm start` 修改；论文数据保存在 `workspace/` 目录（已 gitignore，不会误提交）。

### 2. 连接 AI（可选）

在 **设置 → AI 助手** 选择服务商和模型，按需填入 API Key，再点击 **保存并测试模型**。从工作区打开 AI 助手，可附加选区或光标附近的源码并继续追问。也可以从问题面板解读编译诊断，或在编辑器右键菜单润色、翻译选区。应用建议前可以比较原文与修改。

### 3. 局域网协作

打开项目 → 右上角「更多操作」→「局域网协作」→ 选择「可编辑」或「仅查看」→ 把链接或二维码发给同一网络的同伴。

## 🎓 内置模板 Templates（19 个，全部真机编译验证）

| 模板 | 引擎 | 说明 |
|---|---|---|
| 学术文章 Academic Article | latexmk | 章节 + TikZ 图 + 三线表 + 参考文献 |
| 中文学术论文 | xelatex | ctexart：摘要 / 关键词 / 图表 / 参考文献 |
| IEEE 会议论文 | latexmk | IEEEtran 会议双栏 |
| IEEE 期刊论文 | latexmk | IEEEtran 期刊模式，含 thanks 脚注 |
| ACM 会议论文 | latexmk | acmart sigconf（nonacm 可选） |
| Springer LNCS | latexmk | LNCS 单栏，多机构作者 |
| Elsevier 期刊 | latexmk | elsarticle frontmatter + 关键词 |
| Beamer 演示 | latexmk | 16:9 学术幻灯片 |
| 中文 Beamer 汇报 | xelatex | ctexbeamer：目录 / 分栏 / 表格 |
| 中文毕业论文 | xelatex | ctexbook：封面 / 摘要 / 目录 / 多章 / 附录 |
| 英文学位论文 | latexmk | book 类：标题页 / TOC / 图表清单 / 附录 |
| 实验报告 | xelatex | 目的 / 原理 / 步骤 / 数据表 / 结论 |
| 组会汇报 | xelatex | 周报式：进展 / 问题 / 实验记录 / 计划 |
| 审稿回复信 | latexmk | 逐条 Comment / Response，回复高亮 |
| 课程作业 | latexmk | Problem–Solution 环境 + 页眉 + 总页码 |
| 学术海报 | latexmk | tikzposter A0 竖版多栏 |
| 英文简历 Academic CV | latexmk | 单页学术简历 |
| 数学笔记 | latexmk | amsthm 定理环境 + 证明 |
| Blank | latexmk | 最小可编译文档 |

## 📖 使用文档 Help & Docs

**应用内按 `F1`** 随时打开「帮助中心」：19 篇图文指南、支持全文搜索、跟随界面语言中英切换，并且是**上下文感知**的——每个面板旁的 `?` 按钮直达对应章节：

| 你在哪里 | `?` 带你去 |
|---|---|
| 问题面板 | [看懂并修复报错](docs/manual/zh/diagnostics.md) · [常见报错速查](docs/manual/zh/common-errors.md) |
| 顶栏编译器下拉 / 编译按钮旁的箭头 / 设置 → 编译 | [选择编译器](docs/manual/zh/compilers.md)（latexmk / pdflatex / xelatex 该选哪个；编译是怎么运行的、何时跳过、强制重新编译） |
| 分享面板 | [局域网实时协作](docs/manual/zh/collab.md) |
| 侧栏「文献」 | [参考文献](docs/manual/zh/bibliography.md) |
| 侧栏「历史」 | [版本历史](docs/manual/zh/history.md) |
| AI 面板 / 设置 → AI | [AI 助手](docs/manual/zh/ai.md) |
| 模板库 | [模板：使用、预览与自建](docs/manual/zh/templates.md) |

首次打开时首页还有一份**上手清单**：检测你的 TeX 环境、引导创建第一个项目、介绍编译与帮助。

完整目录（中 / 英）：**[docs/manual/index.md](docs/manual/index.md)** · [快速上手](docs/manual/zh/quickstart.md) · [故障排查](docs/manual/zh/troubleshooting.md) · [常见问题](docs/manual/zh/faq.md) · [English](docs/manual/en/quickstart.md)

> 手册与应用内帮助来自同一份内容（`web/src/lib/help/content.js`），修改后运行 `node scripts/build-manual.mjs` 重新生成 Markdown。

## ⌨️ 快捷键 Shortcuts

| 快捷键 | 功能 |
|---|---|
| `F1` | **打开帮助中心**（支持搜索） |
| `Ctrl + Enter` | 编译（自动先保存所有改动） |
| `Ctrl + Shift + Enter` | 强制重新编译（源码没变也会编译） |
| `Ctrl + F` / `Ctrl + H` | 当前文件查找 / 替换 |
| `Ctrl + Shift + F` | 全项目搜索 |
| `Ctrl + P` / `Ctrl + Shift + P` | 快速打开文件 / 命令面板 |
| `Ctrl + .` | 快速修复（也可点击行首灯泡） |
| `Alt + S` | SyncTeX：光标 → PDF（双击 PDF 反向跳转） |
| `Alt + 1 … 5` | 切换布局 |
| `Ctrl + B` / `Ctrl + Shift + E` / `Ctrl + J` | 侧栏 / PDF 预览 / 问题面板 |
| `Ctrl + Shift + H` | 版本历史 |

全部快捷键见[应用内「快捷键」页](docs/manual/zh/shortcuts.md)。

## 🏗️ 架构 Architecture

```
┌────────────────────────── 浏览器 Browser ──────────────────────────┐
│  React 18 · Monaco Editor（LaTeX 语言/诊断/快速修复）· PDF.js       │
│  Yjs + y-monaco（协同）· KaTeX + marked（Markdown 预览）· Zustand  │
└──────────────────────────────┬─────────────────────────────────────┘
                 REST + WebSocket (127.0.0.1:4513, 分享时另开局域网入口)
┌──────────────────────────────┴─────────────────────────────────────┐
│  Node.js · Express · ws                                            │
│  项目/文件 CRUD · 编译编排(引擎直调 · 按需多轮/BibTeX · 无改动跳过) │
│  日志解析（定位到出错命令）· 规则检查器 · 版本快照 · 全文搜索       │
│  Yjs 协同房间（权威文档 + 落盘）· 令牌鉴权 · AI 代理（密钥不出本机）│
│  LibreOffice 转换 · DOI/arXiv → BibTeX                             │
└──────────────────────────────┬─────────────────────────────────────┘
                     本机 TeX 发行版（TeX Live / MiKTeX / TinyTeX）
```

- 后端仅 4 个运行时依赖 + Yjs；前端 Monaco 与 PDF.js 全部本地打包，**内网离线可用**
- 默认只绑定 `127.0.0.1`；仅在开启协作时于局域网地址开放入口，并要求有效分享令牌

## 🗺️ Roadmap

- [ ] Git 集成（项目级提交历史）
- [ ] 拼写检查（中英文）
- [ ] 表格 / 公式 / 图片插入向导
- [ ] 项目级重命名（批量替换标签与引用）
- [ ] 桌面壳（Tauri）与安装包

## 🤝 贡献 Contributing

欢迎 Issue 与 PR！开发模式：

```bash
npm install && npm install --prefix web
npm run dev:web   # 前端热更新 (Vite, 端口 5188, 代理 /api → 4513)
npm start         # 后端
npm test          # 回归测试（安装 TeX 后也会执行真实编译测试）
```

## 📄 许可 License

[MIT](LICENSE) © 2026 Jensen-Yao

## 🙏 致谢 Acknowledgements

灵感与依赖来自这些优秀的开源项目：[Overleaf](https://github.com/overleaf/overleaf)（产品形态）、[LaTeX Workshop](https://github.com/James-Yu/LaTeX-Workshop)（编译 / 解析思路）、[Monaco Editor](https://github.com/microsoft/monaco-editor)、[PDF.js](https://github.com/mozilla/pdf.js)、[Yjs](https://github.com/yjs/yjs)、[KaTeX](https://github.com/KaTeX/KaTeX)、[TinyTeX](https://github.com/rstudio/tinytex)。

<div align="center">
<i>如果 CSleaf 对你有帮助，欢迎点一个 ⭐</i>
</div>
