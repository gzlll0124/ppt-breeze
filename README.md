# ppt-breeze

[English](README.en.md)　·　[下载安装包](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip)　·　[安装与使用](#安装与使用)　·　[制作流程](SKILL.md)　·　[示例出处](SOURCES.md)

ppt-breeze 是一款制作演示文稿的 Codex 技能。你可以用它把论文讲成组会报告，也能把工作笔记改成培训课件。给它原文、听众和时长，它会先梳理问题和证据，再逐页决定该放图、放数据，还是留几秒钟给听众猜一猜。交付的 PowerPoint 带讲者备注，文字、表格和原生图表可以继续改。

## 三份英文样稿

![引力波的波形与频谱、连座练习中的过道、Willow 的点阵与解码流程。画面均由 PowerPoint 导出。](examples/overview.png)

| 下载 PPTX | 开场的问题 | 值得翻到的一页 |
| --- | --- | --- |
| [GW150914](examples/gw150914.pptx) · 8 页 | 两台探测器都看到了信号，巧合的可能性有多大？ | 第 3 页先找两条向上弯的亮带，再看频率如何随时间变化。 |
| [Can We Sit Together?](examples/coach.pptx) · 4 页 | 还有 12 个空位，怎么找不到两个连座？ | 看过第 1 页后先选座，再翻到第 2 页看看 3B 和 3C 之间有什么。 |
| [Willow 量子纠错](examples/willow-live.pptx) · 9 页 | 增加物理比特，能把一个逻辑比特保护得更好吗？ | 用放映模式打开第 2 页。逐次点击，看完 9、25、49 个点，再看公式。 |

[引力波论文与改绘说明](SOURCES.md#gw150914)　·　[Willow 静态版](assets/willow.pptx)　·　[中文剧场培训](assets/theater.pptx)

## 安装与使用

准备好 Codex 和 **Node.js 18 或更高版本**。建议用仍受维护的 LTS 版。基础出稿无需运行 `npm install`。

**让 Codex 安装。** 下载 [ppt-breeze.zip](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip)。如需完整源码和展示样稿，可在仓库点 **Code → Download ZIP**。把 ZIP 放进一个空的项目文件夹，用 Codex 打开这个文件夹，发送下面这句话。

> 帮我把这个压缩包里的 ppt-breeze 装到 Codex 的个人技能目录。

**也可以手动安装。** 解压后，找到直接包含 `SKILL.md` 的文件夹。如果它叫 `ppt-breeze-main`，改名为 `ppt-breeze`。把这一整层复制到 [Codex 个人技能目录](https://learn.chatgpt.com/docs/build-skills)，结果应为 `~/.agents/skills/ppt-breeze/SKILL.md`。已有同名技能请先备份，避免重复安装。

**第一次使用。** 新开对话，附上论文、笔记或大纲，填好括号。找不到 ppt-breeze 时，先核对文件夹层级，再重启 Codex。

> 用 $ppt-breeze 把附件做成一份 PPT。
> 使用场合是【场合】，讲给【听众】听，时长【几分钟】。
> 我希望大家听完能【具体目标】。
> 按内容安排每一页。图表尽量可编辑，讲稿写在备注里。

例如，试着让它讲清楚一次实验。

> 用 $ppt-breeze 把附件做成 8 分钟的英文组会报告。听众熟悉模型训练，没读过这篇论文。让大家看懂两个实验的差别，最后选出最值得复现的结果。把图表数据和公式留在 PowerPoint 里方便改。

也可以把已有的 PPT 交给它审稿。

> 用 $ppt-breeze critique 审阅这套演示。先看放映画面，找出翻页突兀或视线来回跑的地方。再对照原文，核对标题、数字和图。请保留原稿，只列最值得改的三处。

## 环境要求

使用现成稿件时，Node.js 18+ 可在本地生成 PPTX、讲者备注和 `preview.html`，无需注册账号或调用远程 API。让 Codex 阅读材料、构思和撰写新内容，仍需可用的 Codex 环境。

| 按需使用的功能 | 需要准备什么 |
| --- | --- |
| 直接读 PDF 文字层 | Python 3.9+ 和兼容的 `pypdf`。扫描件须先做文字识别。 |
| 从 DOCX 提取插图 | Python 3.9+ 标准库。从 DOCX 或 PPTX 提取主要文字只用 Node.js。 |
| 分拆论文拼图 | 按图片格式和裁切位置使用 `jpegtran` 或 `sharp`，见[裁切说明](references/panels.md)。 |
| 试排本机字体 | Windows 使用 PowerShell，Linux 和 macOS 可用 `fc-list`，macOS 也可用 `system_profiler`。可以直接指定已安装的字体。 |
| 自动导出 PowerPoint 实机图 | Windows、PowerShell 和桌面版 PowerPoint。其他系统可先看生成的 `preview.html`，也可以把其他演示软件导出的整套图片交给 ppt-breeze 审阅。 |

## 一套演示怎样做出来

1. **读材料。** 先确定听众要做的判断，分开记录事实、计算、假设和建议。
2. **连读标题。** 研究和决策页把发现写进标题，读完各页题目就能复述论证。练习可保留真正需要作答的问题。结尾用同一问题下的证据作答。新写的英文题名优先用 Title Case，专名与单位保留原样。
3. **精简正文。** 页面保留结论、关键数字和必要条件。来源最多一行，推导、技术约定和误差来源放在备注。需要长篇解释才能成立的对照，换成条件一致的比较。
4. **用真材料试排。** 先看封面、最难的内页和结尾。先让听众找到图中要看的位置，再解释含义。比较字形、行长、纸色与图文距离，按需要安排停顿。
5. **逐页设计。** 按内容决定构图。流程图标出关键步骤，数据图尽量保留工作簿。先做完整静态页，再给确实需要分步讲解的地方安排点击。
6. **生成初稿。** 校验数字、可编辑对象和备注，把 PPTX 渲染成逐页图。
7. **审稿和打磨。** `critique` 先看视线、重心、字形和前后页的变化，再核证据和讲解顺序。`polish` 针对已经发现的问题调整，保留有效的设计。
8. **验收。** 重看修改页和相邻页，核对最终稿、讲稿和点击终态，交付 PPTX 和可继续修改的源稿。

## 试着改一改

![英文组会与中文培训的开场。左边是 Willow 的器件布局，右边是一张验票通过的电子票。](assets/two-talks.png)

量子纠错讲清每种比特的分工。社区剧场则需要志愿者当场做决定。检票器已经亮了绿灯，迟到的观众能进吗？

| 样稿 | 在 PowerPoint 里试一下 | 源文件 |
| --- | --- | --- |
| [Willow 量子纠错](assets/willow.pptx) · 英文 9 页 | 第 2 页试着编辑公式中的分式。第 4 页在组合内拖动解码器，观察连接线。第 6、7 页选中图表，打开“编辑数据”。 | [故事稿](assets/willow.story.json) · [点击顺序](assets/willow.beats.json) · [设计取舍](assets/willow.brief.json) |
| [社区剧场验票](assets/theater.pptx) · 中文 5 页 | 第 2 页比较周三与周六的入场人数。第 3 页判断观众该往哪里走。末页的参考回答在备注里。 | [模拟场景和数据](assets/theater.story.json) |

### 用一个问题试标题

[选座练习](assets/coach.story.json)里还剩 12 个空座。两个人能坐在一起吗？第一张让听众亲自找一找，第二张用手稿解释过道，最后回到一笔改变座位分配的订票。

```sh
node scripts/ppt-breeze.mjs compose assets/coach.story.json seat-demo
```

读到 `Can We Sit`，视线移向座位图。再读 *Together?*，要找的就从空座变成了连座。这个停顿用了 [titleFocus](references/style.md#用-titlefocus-试排)。两行仍在同一个可编辑的标题框里。遇到适合一口气说完的题名，就保留单行。

## 为什么这样排

**让画面有主次。** 没有定位作用的小标签、重复标题的横幅和装饰图标可以省掉。公式按字形和邻文试排，保留图片比例。可在故事稿顶层写 `"paper":"warm"` 试微暖米白，或用 `"paper":"gray"` 试浅灰白。也可保留默认白底。见[纸色与字体](references/style.md#先定纸色)。

![组会稿第 3、4、6、7 页。图例、手绘流程、原生分组柱图和逐点误差棒。](assets/pages.png)

**看懂原理和比较数据，需要不同的图。** 第 3 页用金色圆点标数据比特，蓝色方块标测量比特。第 4 页把校验和解码两处标出来，让听众顺着两路记录看它们在哪里汇合。第 6 页比较两个解码器，第 7 页把三组寿命和各自的误差放在同一数轴上。2.4 倍来自 291 与 119 微秒之比。

数据和器件布局见 [Google Quantum AI and Collaborators 的论文](https://doi.org/10.1038/s41586-024-08449-y)与[预印本补充表 S1](https://arxiv.org/pdf/2408.13687#page=13)。末页的实时测试是后续试验建议。

![社区剧场模拟培训。朱红色从帷幕延续到入场统计与对讲机。](assets/theater.png)

**翻页时再判断颜色是否合适。** 剧场稿沿用帷幕的朱红和节目单的米白。Willow 的封面只在器件一侧渐变到浅蓝，让白底内页接得自然。遇到突然变深的一页，先连看相邻三页，再试着收小色块、调浅原色。照片、暗场和有意设计的章节切换也可以保留反差。

**删一句试试。** 不少图下注释只是复述画面。遮住它，如果判断没变，通常就能拿掉。必要的坐标单位贴回轴上。两段重点之间的小标签、同栏反复跳变的字号、短表里离得太远的编号，也要放到实机上看。

**用实际字形挑字体。** 中文短题可试略带书写感的字，英文封面可试斜体。小标题、正文和读数各有分工。数字优先用高度一致的正体。可以指定品牌字、主色和正式程度，也可以让 ppt-breeze 试排几组本机字体。包内不附字库。

## 在本地重建样稿

在项目工作区放一份可写的技能副本，进入该副本的根目录运行以下命令。每个新输出目录只用一次。若从已经安装的技能运行，使用脚本和素材的完整路径，输出留在自己的项目里。

```sh
node scripts/ppt-breeze.mjs layers assets/willow.story.json
node scripts/ppt-breeze.mjs compose assets/willow.story.json talk
node scripts/ppt-breeze.mjs check talk/deck.json talk/slides.pptx
node scripts/ppt-breeze.mjs present talk/deck.json assets/willow.beats.json live
node scripts/ppt-breeze.mjs check-present talk/deck.json assets/willow.beats.json live

node scripts/ppt-breeze.mjs layers assets/theater.story.json
node scripts/ppt-breeze.mjs compose assets/theater.story.json theater
node scripts/ppt-breeze.mjs check theater/deck.json theater/slides.pptx
```

- `talk/slides.pptx` 是静态稿，`talk/preview.html` 可离线看图与讲稿。`talk/deck.json` 是能继续修改的工作稿。`sequence.md` 和 `review.json` 用于检查整套顺序与导出结果。
- `live/present.pptx` 保留 9 页，只在第 2、4、6 页安排了共 6 次点击。`live/steps.pptx` 把过程展开成 15 张静态页。`live/rehearsal.html` 可离线预演。中文培训的静态文件在 `theater/` 下。
- 想试字时运行 `node scripts/try-type.mjs talk/deck.json type-trials`，打开候选 PPTX 比较。把选中的 `faces` 写回故事稿再生成。详见[字体与强调](references/style.md)。

### 用放映图审稿

在装有桌面版 PowerPoint 的 Windows 电脑上，可用 PowerShell 导出图片和校验记录。

```powershell
.\scripts\render_powerpoint.ps1 -Source talk/slides.pptx -OutDir renders
```

也可在别的演示软件中把同一版本的静态稿导成等尺寸的 16∶9 图片，在 `renders/` 中按 `page-01.png`、`page-02.png` 依次命名。JPEG 可用于逐页查看，自动抽样明暗变化需要支持的 PNG。缺少导出记录时要手动确认版本。然后运行以下命令。

```sh
node scripts/ppt-breeze.mjs critique talk/deck.json review --brief assets/willow.brief.json --renders renders --pptx talk/slides.pptx --beats assets/willow.beats.json
node scripts/ppt-breeze.mjs polish talk/deck.json revised --review review/critique.json
node scripts/ppt-breeze.mjs check revised/deck.json revised/slides.pptx
```

`review/wall.html` 能连看实机图，也能把首尾单独放在一起。为图片写过 [读图提示](references/turns.md#先找再解释) 时，先凭画面找一次，再打开「显示读图位置」核对。这个标记只供审稿。`review/critique.md` 记录检查意见。没有逐页图时，去掉 `--renders renders` 仍可检查稿件和文件结构，此时不会生成实机图总览。程序只会自动调整部分间距和标注。涉及结论、图意和整页构图的修改，需要回到源稿，重建并复核。

## 换材料时查这里

| 想解决的问题 | 操作说明 |
| --- | --- |
| 从题目、大纲、论文、Word 或旧 PPT 开始 | [命令与字段](references/format.md) · [整场编排](references/direction.md) · [研究汇报](references/research.md) |
| 减少套话，保留证据与演讲者备注 | [文案](references/editing.md) · [渲染前的分层检查](references/layers.md) |
| 连看首尾、调底色、列距、图例和重心 | [翻页与留白](references/turns.md) · [视觉方向](references/art-direction.md) · [审阅和打磨](references/review.md) |
| 选择手绘、结构图或独立裁图 | [节点与双端连接线](references/routes.md) · [自由笔迹](references/sketch.md) · [论文拼图裁切](references/panels.md) |
| 可编辑数据与公式 | [多系列图表](references/series.md) · [逐点误差棒](references/errors.md) · [Office Math](references/equations.md) |
| 控制讲解顺序 | [点击、终态与兼容版](references/motion.md) · [书店培训示例](assets/bookshop.story.json) |

## 能力范围与验证

助手负责理解材料、编辑内容和判断构图。程序会检查已经声明的数据关系、文件结构和部分版面问题，不能替代回查原文或现场试放。

每页最多一张原生数据图。分组柱图与折线图支持 2–4 个共用类别和量程的系列。数值横轴图和区间点图支持单系列。原生公式覆盖常见分式、上下标和运算符。完整 LaTeX 和旧模板的无损导入仍有局限。在 PowerPoint 改动图表数据不会同步更新旁边的结论、静态标注或源稿。

本地出稿已用 Node.js 18.0.0 试跑。两份样稿在同一台 Windows 电脑上用 PowerPoint 16 和 WPS 12 导出复核。换电脑时应检查字体替换和动画播放。安装包不含开发测试。含 `tests/` 的源码目录可用较新的 Node.js 运行 `node --test`，另用 `python -B -X utf8 tests/test_extract_figures.py` 测试提图。

## 参考与依赖

[数据与隐私说明](PRIVACY.md)

感谢 [PPT Master](https://github.com/hugohe3/ppt-master) 的分阶段交付与[关系规划](https://github.com/hugohe3/ppt-master/blob/v7.4.0/skills/ppt-master/references/plan-core.md)、[Taste Skill](https://github.com/Leonxlnx/taste-skill) 的视觉取舍、[Hallmark](https://github.com/Nutlope/hallmark) 对字形与留白的重视、[Frontend Slides](https://github.com/zarazhangrui/frontend-slides) 的试排思路和 [Impeccable](https://github.com/pbakaus/impeccable) 的独立审稿与打磨思路。ppt-breeze 独立实现稿件、排版和核验流程，可单独使用。

包含 [PptxGenJS](https://github.com/gitbrent/PptxGenJS) 和 [JSZip](https://github.com/Stuk/jszip) 等组件，许可见[第三方声明](vendor/LICENSES.txt)。
