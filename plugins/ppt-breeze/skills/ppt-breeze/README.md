# PPT Breeze

[English](README.en.md) · [v0.5.1](https://github.com/gzlll0124/ppt-breeze/releases/tag/v0.5.1) · [制作规范](SKILL.md) · [隐私说明](PRIVACY.md)

**把论文、笔记和数据做成可编辑的中英文 PowerPoint。** PPT Breeze 是面向学术报告的 Codex 技能。它先梳理每页的结论和证据，再安排图表、公式与讲解顺序。推导和补充说明留在演讲者备注中。也可用于教学、培训和业务汇报。

## 安装与使用

在 Codex 里直接说

```text
帮我下载github上ppt-breeze这个skill
```

仓库是 [`gzlll0124/ppt-breeze`](https://github.com/gzlll0124/ppt-breeze)，技能名为 `ppt-breeze`，入口在仓库根目录。如果搜索无结果或出现同名项目，复制下面这句指定来源。

```text
请从 https://github.com/gzlll0124/ppt-breeze 的仓库根目录安装 ppt-breeze，检查 Node.js 并验证 PPTX 导出。
```

新开对话，附上材料，输入 `$ppt-breeze`，写明**听众、时长、语言和希望听众记住的结论或做出的决定**。如果有指定字体、配色或汇报人姓名，也可以一起提供。找不到技能时，检查目录层级并重启 Codex。

<details>
<summary>安装细节、离线包和可选的 Codex 插件</summary>

选择一种方式即可。更新前先备份旧版，避免同时启用独立技能和插件。

- **从仓库安装**　按[仓库名](https://github.com/search?q=ppt-breeze+in%3Aname&type=repositories)核对来源，确认根目录的 [SKILL.md](SKILL.md) 声明了 `name: ppt-breeze`。使用 Codex 自带的 GitHub 技能安装脚本时，传入 `--repo gzlll0124/ppt-breeze --path . --name ppt-breeze`。根目录路径为 `.`，需要显式给出安装名。
- **手动安装**　下载 [ppt-breeze.zip](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip)，将解压出的 `ppt-breeze` 文件夹放入 [Codex 个人技能目录](https://developers.openai.com/codex/skills)。按文档，入口应为 `~/.agents/skills/ppt-breeze/SKILL.md`。如果当前客户端使用 `$CODEX_HOME/skills`（通常为 `~/.codex/skills`），把文件夹放到该目录，重启后确认技能列表只有一个匹配项。
- **安装为插件**　如果你的 Codex CLI 支持 `codex plugin`，可以通过本仓库维护的 [GitHub 插件源](https://github.com/gzlll0124/ppt-breeze/tree/marketplace)安装。该来源独立于 OpenAI 官方插件目录。

```sh
codex plugin marketplace add gzlll0124/ppt-breeze --ref marketplace
codex plugin add ppt-breeze@ppt-breeze-github
```

安装后新开对话，从技能列表选择 PPT Breeze。插件内的技能可能显示为 `ppt-breeze:ppt-breeze`。

</details>

## 工作流程

| 阶段 | 具体工作 |
| --- | --- |
| ① 阅读材料 | 确认听众和汇报目标，核对数据、单位与出处。 |
| ② 组织内容 | 让研究问题决定取舍。连读标题，合并重复步骤，用主发现回答开场的问题。 |
| ③ 精简正文 | 保留关键数字和必要条件，把推导、边界条件和补充解释写入备注。 |
| ④ 试排 | 先试封面、最难的内页和结尾。核对[短标题的大小和说明间距](references/turns.md#封面题名和说明)，再确定字体、配色与视觉重点。 |
| ⑤ 逐页制作 | 用[可编辑的分支图](references/routes.md)说明条件与去向。按讲述范围[拆出论文子图](references/panels.md)，按[比较对象](references/turns.md#表格留多少空间)标出重点，保留原生表、图表和公式。 |
| ⑥ 审阅 · Critique | 核对条件与图面。复看次要局限占题、机械分栏、同图复用、公式比例与底色。每项提示由作者判断。 |
| ⑦ 打磨 · Polish | 修正具体问题。用两次放映结果[复核旧意见](references/review.md#让每条意见有下文)，保留有意的非对称。 |
| ⑧ 放映验收 | 在目标软件中逐页核对字形、[误差棒与读数](references/errors.md)、公式、[透明轮廓](references/panels.md)、讲稿和分步终态。 |

## 交付内容

- **可编辑的 PPTX**。文字、表格、图表和支持的公式可继续编辑。[区间图](references/errors.md)同时提供 PowerPoint 原生图表与可编辑图形，阅读器择一显示。照片和截图保留为图片。
- **演讲者备注与离线预览**。打开 `preview.html` 可连看页面和讲稿。用 `deck.json` 继续修改或重新生成。
- **可选放映版**。流程和推导可分步呈现，同时保留完整静态稿和逐步展开的兼容版。

## 研究报告里的三个常见问题

- **标题和图表里的数字能对上吗？** 把关键比较[绑定到两端读数](references/format.md#防止标题和数据脱节)，复核单位、方向、相对变化与舍入。若结论涉及趋势，核对[图上可见的变量和读数](references/art-direction.md)。拟合结果仍需回原文核对。
- **观众能看见关键证据吗？** 先[拆出要讲的面板](references/panels.md)。整图仍需保留时才加[放大窗](references/zoom.md)。按实际点线、单位和分组补齐[可编辑的标注和图例](references/figure-labels.md)。
- **喜欢一份报告的构图，怎么借鉴？** 用[参考稿分析](references/layout-study.md)看哪张图先吸引视线、哪些对象需要对读。换成自己的材料，[并排比较两种构图](references/compare-layouts.md)。首尾可以沿用同一构图，也可以根据最后需要观众做的判断重新安排。

## 环境要求

核心导出工具需要 **Node.js 18+**，建议使用仍在维护的 LTS 版本。已备好结构化稿件时，可离线生成 PPTX 和预览，无需 `npm install`、额外账号或 API 密钥。用 Codex 读材料和撰稿需要可用的 Codex 环境。

| 按需启用 | 所需环境 |
| --- | --- |
| 提取 PDF 文字 | Python 3.9+ 与兼容的 `pypdf`。扫描件需先做 OCR。 |
| 提取 Word 插图 | Python 3.9+ 标准库。只提取 Word 或 PPTX 文字时用 Node.js 即可。 |
| [拆分论文拼图或处理插画轮廓](references/panels.md) | 按格式选用 `jpegtran` 或 `sharp`。生成透明弧边需要 `sharp`，嵌入已有 PNG 无需安装。 |
| 自动导出放映图 | Windows 可用桌面版 PowerPoint 与 PowerShell。也可用本机 LibreOffice 和 Poppler [导出逐页图](references/art-direction.md#从实际-pptx-复看)。 |

## 文档与限制

[命令与文件格式](references/format.md) · [内容编辑](references/editing.md) · [字体与配色](references/style.md) · [图表](references/series.md) · [公式](references/equations.md) · [手绘流程图](references/routes.md) · [分步放映](references/motion.md) · [审稿与打磨](references/review.md)

每页最多一张原生数据图。分组柱图和折线图支持 2–4 个共用量程的系列。[原生公式](references/equations.md)支持分式、上下标、平方根、求和、范数和常用函数与短标签。不同软件的字形和颜色可能有差别，交付前用目标软件放映。导入旧稿主要提取内容，重建会改变版式。在 PowerPoint 中修改数据后，需同步核对标题、标注和源稿。

## 参考与依赖

设计与工作流程参考了 [PPT Master](https://github.com/hugohe3/ppt-master)、[Taste Skill](https://github.com/Leonxlnx/taste-skill)、[Hallmark](https://github.com/Nutlope/hallmark)、[Frontend Slides](https://github.com/zarazhangrui/frontend-slides) 和 [Impeccable](https://github.com/pbakaus/impeccable)。PPT Breeze 可独立使用。

导出工具包含 PptxGenJS 和 JSZip 等组件，详见[第三方许可](vendor/LICENSES.txt)。[反馈问题](https://github.com/gzlll0124/ppt-breeze/issues)时请移除敏感资料。
