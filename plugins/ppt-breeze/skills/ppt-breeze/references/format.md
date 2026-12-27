# ppt-breeze JSON v1 与命令

全稿设 `language` 为 `en` 或 `zh`，以便生成相应语言的图表和预览标签。翻译正文与讲解仍由作者完成。需要试排本机字形时用 [faces](style.md#在本机试排)，需要调整背景时用 [surface](turns.md)。单行局部斜体或两行题名可试 [titleFocus](style.md#用-titlefocus-试排)。工作稿把它和 `title` 放在同一级，故事稿放在 `evidence` 中。新写的英文页标题优先用 [Title Case](style.md#英文标题与断行)。同节说明了可选的实测英文行宽 `advance`。`keep` 按画面逐项写。`95 ms` 和 `95ms` 等价，不能只写 `95`。若单位只在表头，分列保留 `Flow (L/min)` 和数值 `92`。图中实物需要对照名称时，用[原图引线和图例](figure-labels.md)。只需说明谁与谁相连时，用[关系图](relations.md)。图片需要审稿时核对局部，可用 [locate](turns.md#先找再解释)。

有两种输入。作者写 `story.json` 时用 `pages`，命令 `compose` 编译后得到可重建的 `deck.json`，顶层是 `slides`。修改工作稿直接使用 `build`。所有文字为 UTF-8，建议 Node.js 18 或以上。输出目录必须是新路径。

可先用 `node scripts/ppt-breeze.mjs demo check-out` 验证本机能否导出一页中英文文字和讲者备注。下列命令的输入文件均由项目提供，逐项按需运行。

```sh
node scripts/ppt-breeze.mjs layers story.json
node scripts/ppt-breeze.mjs compose story.json draft --image first.jpg --image second.png
node scripts/ppt-breeze.mjs build draft/deck.json revised --color 225AD9 --theme study
node scripts/ppt-breeze.mjs check revised/deck.json revised/slides.pptx
node scripts/ppt-breeze.mjs extract input.docx text.md
node scripts/ppt-breeze.mjs embed sketch.jpg image.json
```

其他命令见 [审稿与打磨](review.md)。启动脚本从自身目录加载依赖，路径参数相对于当前目录。输入 Office 文件不超过 25 MiB，JSON 不超过 40 MiB。Word 与 PowerPoint 仅提取主要文字，不带入旧稿设计。分步演示和 `check-present` 见[点击顺序与终态](motion.md)。

## 可选的作者设置

- 顶层 `typography` 选 `folio`、`journal` 或 `lecture`，命令可传 `--typography folio`。新 `study` 故事稿默认 A 书页。字号、字重、字形要在目标机复核。局部小标题使用 `role: "subhead"`。旧工作稿沿用原指定搭配，数值优先采用该搭配的齐线数字。
- 顶层 `palette` 可设 `number`、`highlight`、`table` 和按名称确定的 `groups`。单页 `emphasis` 标记原生文字片段。见[数据示例和选区规则](style.md)。
- 自由页 `parts` 可放 `sketch`，其图元是可编辑的曲线和标注。见[图元和坐标](sketch.md)。
- `layers` 检查工作稿或故事稿，输出页码和文字位置。`compose` 和 `build` 导出前会复查文案分层和页脚行数。先复核[正文与备注的边界](layers.md)。

## 可运行的工作稿

```json
{"version":1,"title":"试验周报","theme":"study","color":"#225AD9","slides":[
  {"kind":"cover","title":"试验周报","body":"本周任务完成情况"},
  {"kind":"chart","title":"乙组比甲组多完成 7 项","body":"两组均统计同一周。","chart":{"type":"bar","categories":["甲组","乙组"],"values":[18,25],"unit":"项","title":"已完成项目数（项）"},"cite":"演示数据","notes":"两组分母未知，不能比较完成率。"}
]}
```

顶层支持 1 至 120 页。`theme` 选 study、journal、index、print、mono。`color` 为可选六位十六进制强调色。顶层 `paper` 可选 `white`（默认）、`warm` 或 `gray`，详见[纸色](style.md#先定纸色)。用 `surface` 从纸色向指定方向渐变。改色后复核文字与背景的对比度。原始手稿的像素颜色不变。脚本默认主题 journal，技术稿请显式设 study。

页级必填 `kind`、`title`。`body` 写正文或副题，`label` 为可选小节名，`notes` 写讲稿，`cite` 写简短来源，`link` 写完整 http(s) 链接。正文标题宜短。换行用 JSON 的 `\n`。`variant` 为 0 或 1，在布局有可替换的结构时换边。

`take` 是可省略的补充判断。`takeAt` 选 auto、lead、side、caption，分别由内容决定、跟在标题后、并入现有解说栏或紧贴图表。封面和自由页不用 take。侧栏支持 `focus`、`sideTitle` 和 `detail`。分段解说用 `readouts`，例如 `[["第一步","提取关键词"],["第二步","回看原段落"]]`。两种解说结构二选一。分段解说只用于 figure、table、chart、flow、essay 和 closing，每页 2 至 3 组。没有解说时主图可以占满整行。

## 页面类型

| kind | 适用材料与字段 |
| --- | --- |
| cover | 短题沿用常规题名尺度，长说明与题名的间距会略微增大。需要单独控制位置时改用 spread。可用 byline 署名，例如 `"byline":"汇报人：________"`。用实际姓名需用户明确提供。自由排版的封面在 parts 内放独立 text，调好位置再导出。文字、image 插图、matrix 三种表达择一。只有低秩分解才使用 matrix，m、n 为行列数且不超过 12，r 为小于二者的正整数。 |
| essay、closing | body 用于正文或收束观点。简短的 closing 会将题名与说明作为一组试排，沿用封面字形。带分栏、标签、分段或补充判断时按内容排版。需自行布图时用 spread。 |
| ledger | body 用换行分出 1 至 5 项，单项可写“短题｜解释”。 |
| compare | compare 为两组文本，每组依次是对象、短语或算式，按需增加解释、小结。每组 2 至 4 段。两组都省略的部分不占位。 |
| figure | 使用 image 和 alt。分图可加 2 至 4 个 labels，按各分图实际宽度指定 labelWeights，如 [41,59]。 |
| metric | metric 和 metricLabel 写数值及口径。可加 rows，使用表格时不能同时加普通侧栏。可选 waffle 指定 total、filled、columns，最多 400 格，每边不超 20 格且填色比例须和百分数一致。 |
| table | `rows` 为含表头的二维数组，共 2 至 8 行、2 至 6 列。`emphasisRow` 从第 1 个数据行起，`emphasisColumn` 从第 0 列起。两组对照见 [rowPair](turns.md#表格留多少空间)。 |
| chart | chart.type 选 bar、line、interval、xy。连续数值横坐标用 xy。 |
| flow | 仅适合一路直达、一路两步后相加。flow 包含 input、top、output，steps 数组两项和 captions 数组三项。 |
| spread | 当前面的布局不能表达材料时，使用 parts 给这一页单独排版。 |

正文和简单行内算式可用 Unicode 文字。独立分式、上下标和常用运算符可用[原生 Office Math 公式](equations.md)。图片用 `embed` 生成的对象或在故事稿中写 `evidence.imageSlot`，从 1 开始对应命令里依次传入的 `--image`。自包含 PNG 或 JPEG 每张不超过 8 MiB，保留比例，禁止外链。移除照片中的隐私元数据后再使用。

## 图表

一组数据用 `values`。两到四组共用类别、量程和单位时，折线图和分组柱形图用 [series](series.md)，每组独立提供数值。图旁同名标签可用 `seriesKey` 取色。不同量纲使用分图。chart.title 标出指标和单位。categories 与 values 一一对应，2 至 10 个点。单位为 % 时将 73.4% 填作 73.4。min 和 max 覆盖所有值，柱状图包括零点。digits 为 0 至 4，steps 为 2 至 6。`line` 使用等距类别。实测间隔不等时用 `xy`，按 x 的实际差值排列。日期可先换成从起点开始的小时或天数，写明时间起点和单位。示例如下。

```json
{"type":"xy","title":"到店人数（人）","xTitle":"开店后经过的时间（分钟）","categories":[0,15,30,60],"values":[0,9,16,21],"min":0,"max":25,"steps":5,"xMin":0,"xMax":60,"xStep":15,"labelsAt":[0,2,3],"unit":"人"}
```

`xy` 生成可编辑的双数值轴原生散点图，用直线连点，保留独立工作簿。categories 只填严格递增或递减的数字，也接受纯数字字符串。`xTitle` 必填。`xMin`、`xMax`、`xStep` 可省。主刻度区间数允许 1 至 20，需留出标签宽度。`labelsAt` 从 0 开始，省略时显示首尾和一个极值。空数组隐藏读数。参与比较的点须显示标签。避免未经测量的光滑曲线。

```json
{"type":"interval","title":"准确率（%）","rowTitle":"秩 r","categories":["r = 2","r = 8","r = 64"],"values":[73.3,73.8,73.5],"unit":"%","digits":1,"steps":3,"min":73,"max":74.5,"band":[73.3,74.3],"bandLabel":"灰带覆盖 73.3% 至 74.3%，按模型的典型波动标出","highlights":[1,2]}
```

已知每个点的对称误差时可用 [errors](errors.md)，无须提供公共参考带。带状点图为横向原生 XY 散点图，类别一行一个。`rowTitle` 放在行名上，真实指标名在横轴下方。`highlights` 从 0 开始。`band` 仅是一对有出处的参考界限，须在数轴内。避免把它说成未测量的逐点误差。图中数据点和类目引用 Excel 工作簿。灰带是绘图区的分段填充，E2、F2 记录上下限，单独修改这两个单元格不能移动灰带。修改 JSON 的 band 和 bandLabel 再生成。图表旁不设额外侧栏。

## 按正文顺序提取 Word 图片

```sh
python -X utf8 scripts/extract_figures.py input.docx indexed
```

使用 Python 3.9 或更高版本的标准库。输出目录必须是未使用的新路径，父目录需已存在。会生成 `index.md`、`anchors.json` 和 `figures/`。按文档正文中的引用顺序编号，含表格。多次引用一个文件时保留每次的位置。只读取嵌入的 PNG 或 JPEG，不下载外链。遇到不支持的被引用图会报错，先在原件中另存相应图片。

索引不含页眉页脚、文本框和已删除段落。浮动图在 XML 中的锚点顺序可能不同于阅读顺序。提取原始字节，不带入 Word 的裁切、旋转和显示尺寸，也不删除元数据。回看原页确认图号和方向。

## 自由排版

图片和手绘的可选 `subject` 用 1 至 64 个字符指明跨页追踪的同一案例。拼图见[物理裁切](panels.md)，审图流程见[视觉试排](art-direction.md)。

画布为 1280 × 720。可编辑文字与内容对象用 `rect:[x,y,宽,高]`，线为 `rect:[起点x,起点y,终点x,终点y]`。字号为画布单位，96 单位等于 1 英寸。下方有出处或页码时给最后约 60 个单位留空间。每页必须有一个 title，按需加 body、image、table、chart 并匹配相应字段。图表块引用同页唯一的 `chart` 数据。可用 `{"type":"chart","rect":[56,170,766,421]}` 将图题和可编辑图表放在一处。至少 330 × 212，实际尺寸要能读清标签。区间图为带工作簿的原生散点图。可多次加 text 或 line，不要用空色块占位。

自由页还可选择[紧凑表格、点阵图与同源图例](turns.md)、[手绘节点与双端连线](routes.md)、[Office Math](equations.md)、[多系列图表](series.md)和[逐点不确定度](errors.md)。

```json
{"kind":"spread","title":"两个小组采用不同的质检方式","parts":[
 {"type":"title","rect":[54,46,1170,80],"size":48},
 {"type":"text","text":"甲组做全量检查","rect":[54,182,950,86],"size":33},
 {"type":"line","rect":[54,331,1120,331],"tone":"line","size":1.4},
 {"type":"text","text":"乙组按批次抽样","rect":[54,386,950,86],"size":33,"tone":"accent"}
],"notes":"比较样本覆盖度。"}
```

- `size` 是字号或线宽。文字可指定 min、lh、strong、align、tone、fill 和 role。默认只按显式换行分段。要让程序自动折行，给 `maxLines` 指定 1 至 18 的上限，并留出容纳多行的高度。无填充文字可指定 `valign` 为 top、middle 或 bottom。文字角色有 title、text、display、number、mono、math、book、classic、humanist、subhead。普通算式建议 number。短中文主标题可单独用 `role: "xingkai"` 或 `role: "kai"`，默认不再加粗。配色角色有 ink、muted、line、faint、paper、neutral、accent。默认不设 fill。手动断行时必须先读一遍，确保断在短语间。
- 自由页可在表格元素上用 `emphasis` 选列、`row` 选行，或在页上指定。`row` 优先于页级 `emphasisRow`。紧随表格的 `deltas` 可选 from、to、caption、digits 和 lowerBetter。两列从 0 开始，差值为结果减对照，支持同量纲数值。百分数差表头须注明“百分点”。两区域 y 和高度相同，推荐分开约 40 至 60 个单位。负向条与前一列保留距离。差值条由工作稿生成，在 PowerPoint 内直接编辑表格不会自动重算图形。

## 正文怎样换行

正文用连续的句子，给足行高。在 `spread` 中，`text` 与 `body` 预计排两行就写 `"maxLines": 2`。排版时先估算字号和所需高度。多行、左对齐、无底色、非整段加粗的普通正文，框宽达到字号的八倍后，PowerPoint 按字体自行换行，浏览器预览独立排字。实际行数可能与预估不同。放映时复查末行、空白和溢出。

- 标题、公式、标签式文字、显式换行、实测 `advance`、单行和精确定位的短框按原布局保留。指定 `"wrap": "fixed"` 可让自由排版的正文也保留估算断点。`"auto"` 等同省略，尊重手动分行。
- 自然段中常见的短单位与读数，以及 `63 ± 17 μs` 这类估计值与误差，尽量用不换行空格保持在一起。源稿不改字，数字字体、局部强调和备注仍独立。复杂公式放入原生公式框。浏览器与放映端可能在不同位置换行，最终以目标设备为准。
- 审稿时让观众找出文字对应的图。若两栏分属不同证据，分别把解释贴回各自的图表，别为填右下角把段落硬拉长。

## 在同一页放多幅独立图片

每幅图分别写在 `evidence.parts` 内，用 `imageSlot` 选择 `--image` 的输入顺序，从 1 开始。最多 5 幅独立图，另可使用 1 幅页级主图。主图用 `evidence.imageSlot` 绑定，并放一个不指定 imageSlot 的 image 元素。下例没有主图。两幅输入图均需至少为 1000 × 600 像素。示例圈点只演示格式，实际坐标按每幅图单独确认。

```json
{"title":"两种材料的孔位复核","theme":"study","pages":[
  {"kind":"spread","claim":"对照两份样件的固定孔","source":{"label":"示例材料，圈点坐标为演示值"},
   "evidence":{"parts":[
     {"type":"title","rect":[54,40,1172,70]},
     {"type":"image","imageSlot":1,"alt":"第一份样件的固定孔位置","rect":[54,143,548,392],"crop":[40,20,900,560],"marks":[{"x":310,"y":145,"r":30}]},
     {"type":"image","imageSlot":2,"alt":"第二份样件的同一处固定孔","rect":[678,143,548,392],"crop":[40,20,900,560],"marks":[{"x":327,"y":164,"r":30}]},
     {"type":"text","text":"样件甲","rect":[54,560,548,50],"align":"center"},
     {"type":"text","text":"样件乙","rect":[678,560,548,50],"align":"center"}
   ]}}
]}
```

```sh
node scripts/ppt-breeze.mjs compose story.json output --image sample-a.png --image sample-b.png
```

- 导出后的 `deck.json` 把图片记为 `media:{src,w,h}`。每张独立图都要有非空 alt。重新使用同一源图时可以继续填写相同的 `imageSlot`。
- 直接写工作稿的 `image` 或 `media` 时，省略 `w` 和 `h` 即按 PNG 或 JPEG 文件头读取原图尺寸。若填写，两者须同原图等比。使用裁切、圈点、观察位置或局部放大时要求与真实像素完全一致。物理裁切后按新文件重读尺寸，不能继续用旧图的宽高。
- `crop:[左,上,宽,高]` 使用原图整数像素。剩下区域保持比例，在指定区域内居中。`marks:[{x,y,r}]` 也按原图像素给出圆心和半径。圆必须完整留在可见区域内。可选 `tone` 沿用主题色。单页内容元素与圈点合计不超过 120。
- 调整工作稿中的尺寸、裁切再生成时，圈点跟着图形变换。PPTX 里圈点是独立对象，手动移动时多选图片和标注。替换图片后，重新核对裁切、圈点和图注。
- **裁切外的原图仍保存在 PPTX、JSON 和 HTML 中**。它既能用于继续编辑，也可能泄露被遮掉的内容。公开前检查原图和元数据。不要把裁切或遮盖当作删除。
- 常见扩展数学括号会单独使用 Cambria Math 字体，保留普通段落的中文字体。按最终机器检查数学字符、基线与讲稿。常用分式可用 [equation](equations.md)。复杂矩阵、多行对齐和未支持的表达式仍需专门的公式排版工具。

需要把同一幅图中的细节单独呈现时，使用 [zoom](zoom.md)。`of` 指向此前的 `image.id`，`area` 为原图像素，`rect` 为页面位置，`alt` 说明局部能看出什么。局部计入独立图片上限，无需重复传入源图。只想研究旧稿的图文布局，可用 [study-layout](layout-study.md)，输出不会自动套进工作稿。

## 防止标题和数据脱节

`comparisons` 在故事稿的 evidence 中填写，在可编辑稿中是页级字段。它将声明的对照绑定到一个可见字段。所有内部坐标从 0 开始。下例比较表格第 1 个数据行的第 2、3 列。

```json
[{"from":"cell.1.1","to":"cell.1.2","target":"title","prefix":"高出","change":"up","unit":"个百分点","digits":1}]
```

cell.行.列 引用表格。point.编号 引用图表。part.编号 引用自由页 parts 的文字，该段只放一个带完整单位的数。表格中的百分数写成带 % 的数据，其他原始数值可在同列明确单位。两端统一单位和倍率。`chart.unit` 和 `comparisons[].unit` 支持 `L/min`、`km/s` 等短单位，斜线两侧各 1 至 3 个英文字母，区分大小写，不留空格。表头、读数与标题都保留分母。target 可为 title、body、take 或 detail。change 可为 up、down、equal。prefix 与差值及单位在指定字段相邻，忽略空格。带状点图的 anchor 为 true 时还要核对两个高亮点，以及参考带中心是否为第一个值。重排对象时同步调整引用。只校验声明的对应关系。用“高出”“低了”等明确的 `prefix` 区分同页同数值。

### 同一对端点，区分三种算法

省略 `metric` 检查普通差值。`ratio` 检查终值除以起点，报告“为原来的几倍”。`relative` 检查绝对变化量除以起点，再转成百分数。后两者要求起点为正，终值非负，按显示端点计算，最后一步取整。`unit` 使用输入单位。两个输入百分数仍用 `个百分点` 表示输入按百分数读取，输出分别是差值的百分点、比值的倍数或相对变化的百分比。以下为两张独立示例表的声明。

```json
{"metric":"ratio","from":"cell.1.1","to":"cell.2.1","target":"title","unit":"辆","digits":2,"change":"up","prefix":"为原来的"}
```

样例从 100 辆到 189 辆，标题可写“车流量为原来的 1.89 倍”。

```json
{"metric":"relative","from":"cell.1.1","to":"cell.2.1","target":"title","unit":"分钟","digits":0,"change":"down","prefix":"约"}
```

样例从 25 分钟到 13 分钟，标题可以写“等候时间下降约 48%”。英文用 “fell by 48%” 表达降幅，用 “fell to 52% of baseline” 表达终值占比。程序只核对绑定的数字和常见措辞。延迟、损失等指标降低也可表示改善，不能单凭 “improved” 判断方向。仍需读原文核对实验条件与未舍入数据。

差值条和比较声明共用十进制舍入规则。两列都是百分数时，差值单位可写“百分点”、pp 或 percentage points。小差值宜保留足够的小数位。非零差值若会被舍入为零，应增加精度或换单位。单系列柱状图、折线图按刻度间隔选择小数位，点标签按 `digits` 显示，原始数据保留在工作簿里。

输出倍数支持中文“倍”、英文“2.4 times as long”和“2.4×”形式。用原值作分母，比较的是总量之比。避免把增加量写成 “2.4 times more”。将英文口语里的比较对象和单位再读一遍。

## 分步讲解

有时间顺序的页面按[讲解节拍](motion.md)命名元素、写讲者提示。静态稿与节拍表分开保存。

## 文本起稿

Markdown 可用 # 文稿名、## 页标题，以及单独的 @notes、@take、@label、@source、@link 行。TXT 根据原始段落划分。`build` 支持这两种起稿方式。自动分页不替读者判断模型、证据或结论，正式放映前仍需逐页编辑。
