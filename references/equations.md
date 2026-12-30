# 自由页的可编辑公式

用 `spread` 的 `equation` 放单行公式。ppt-breeze 将整个式子写成一个带 Office Math 的 PowerPoint 文本框，可以在支持该对象的编辑器中继续改分子、分母与上下标。正文里的简短算式、单位和文字说明仍用 `text`。已有 `role: "math"` 保持普通 Unicode 文本。

## 写一个式子

故事稿放在 `pages[].evidence.parts`，工作稿放在 `slides[].parts`。每页照常提供一个 `title` 元素。

```json
{"type":"equation","id":"ratio","expr":"ρ = \\frac{r}{R}","rect":[110,260,480,156],"size":48,"align":"left","tone":"accent"}
```

- `rect` 填左上角坐标、宽、高，沿用 1280 × 720 画布。每个公式单独留框，垂直居中。水平 `align` 默认 `center`，也可选 `left` 或 `right`。
- `size` 默认 36，范围 14 至 128，单位为画布像素。48 对应 36 磅。公式采用 Cambria Math，数字和运算符正体，拉丁变量与希腊小写变量斜体，希腊大写正体。字色 `tone` 默认 `ink`，可选 `accent` 或 `muted`。
- 普通单行式预留约 1.3 倍字号的高度，单上标或下标约 1.65 倍，同时有上下标约 2 倍，普通分式约 2.8 倍，分子分母都带下标约 3.4 倍。嵌套时再加空间。程序用估计值拦截明显放不下的式子，不自动缩小或截断。
- 只需整式显现时，在节拍表的 `fade` 中用 `show` 引用 `id`。分步推导用多个独立式子。公式不支持局部强调、`focus` 变色和 `wipe`。
- `keep` 或审稿方向文件的 `closing.evidence` 若要核对公式，填写与 `expr` 完全相同的整式。单独的上标数字不能充当数据页的目标读数。变量含义、测量口径和分母非零等必要前提写在式旁，讲稿保留推导。

## 让公式和文字一起读

`rect` 为版面预留区，`size` 决定字面。导出按表达式结构、字形和脚标估算自然宽高，加少量余量，等比约束在留位内。`align` 取 `left`、`center` 或 `right`，竖向居中。放不下时让出空间、按等号拆行或分步推导。图片型公式等比缩放，不能靠宽框填满一栏。

行内读数先以标签字级试排，看基线与单位。分式看分数线与等号中轴，不能拿分式总高当字号。同级公式用同一字面尺度，各自按脚标高度留空。检查同行读数有无大到压过名称。独立式去掉末尾句号，正文不要生拼 `1/Λ3/5`、`20 +15/-6` 或用黑五星替代星号。

## 表达式范围

`expr` 采用小型单行语法，支持的结构列在下方。JSON 中反斜杠要写两次。可直接输入 Unicode 希腊字母，省去转义。

```json
[
  {"type":"equation","expr":"x_1^2 + x_2^2 = r^2","rect":[70,140,890,94],"size":42},
  {"type":"equation","expr":"(a + b)^2 = a^2 + 2ab + b^2","rect":[70,265,1120,92],"size":38},
  {"type":"equation","expr":"ρ = \\frac{r_{i+1}}{r_i}","rect":[70,400,660,175],"size":45}
]
```

- 支持英文字母、常用希腊字母、整数和带前导数字的小数，如 `0.25`。相邻字母按独立变量排版。希腊字母也可用英文名命令，如 `\alpha`、`\Lambda`。本语法将 `\epsilon` 和 `\varepsilon` 都写成 ε，`\phi` 写成 φ，`\varphi` 写成 ϕ，`\vartheta` 写成 ϑ。
- 运算符包括 `+ − ± × · ÷ / = ≈ ≠ ≤ ≥ →`，支持逗号、圆括号、方括号和 ∞。减号可输入普通连字符。也接受 `\times`、`\cdot`、`\div`、`\pm`、`\le`、`\leq`、`\ge`、`\geq`、`\ne`、`\neq`、`\approx`、`\to`、`\infty`。
- 上下标用 `^` 和 `_`。单个变量或数字可直接跟随，`x^10` 的上标是整个 10。多项用花括号，负指数写 `x^{-1}`。一项最多各有一个上标和下标。分式写 `\frac{a}{b}`，前一个参数是分子，后一个是分母。两个参数均须有花括号，斜线 `/` 保持行内显示。
- 函数名用 `\ln`、`\log_2`、`\exp`、`\sin`、`\cos`、`\min`、`\max`。多项参数用圆括号。正体短标签 `\mathrm{}` 最多 24 个英文字母、数字或词间连字符，支持数字下标。可写 `L_{\mathrm{Grad-CAM}}`、`P_{\mathrm{3D}}`、`\mathrm{CO_2}` 和 `20^{+15}_{-6}\mathrm{d}`。恒星下标用 `R_{\star}` 或 `R_{⋆}`。
- 平方根用 `\sqrt{x^2+y^2}`，偏导与梯度用 `\partial`、`\nabla`。范数两侧成对写 `\|x\|_2`。求和写 `\sum_{i=1}^n x_i^2`，未分组时被加项到下个加减号、关系符或逗号为止。多项求和明确写出括号，如 `\sum_i (a_i+b_i)`。JSON 字符串内的反斜线要写两次，如 `"expr":"\\sqrt{1-\\beta_t}"`。
- 每式最多 256 个字符，括号或参数分组嵌套最多 8 层。不能粘贴 XML、HTML、完整 LaTeX 文档、美元定界符或多行内容。暂不支持高次根、矩阵、积分、自定义命令和内嵌文字。遇到不支持的结构会报错。复杂公式可在 PowerPoint 中另行编排，并保留原始公式稿。

## 导出与复核

将 `story.json` 换为自己的故事稿，输出使用新目录。若有分步讲解，另用 [点击节拍](motion.md) 检查公式在每一步的位置。

```sh
node scripts/ppt-breeze.mjs layers story.json
node scripts/ppt-breeze.mjs compose story.json math-out
node scripts/ppt-breeze.mjs check math-out/deck.json math-out/slides.pptx
node scripts/ppt-breeze.mjs critique math-out/deck.json math-review --pptx math-out/slides.pptx
```

在含 `tests/` 的源码目录中，开发者还可运行 `node --test tests/equations.test.mjs`。

`check` 的 `package.nativeEquations` 统计原生公式，逐个比对新导出的结构、字形、颜色和位置。检查不代替验算，也不能保证目标机的实际字距。用 Office 手工另存后，内部 XML 可能变化，复核时要分清稿件版本。 旧稿以整份文件的公式布局核验。旧导出可复核，混用两代外框需重新生成。

离线 HTML 用浏览器原生 MathML 预览。请在最终机器核对分数线、正负号、上下标、分母和间距。PPTX 仅嵌入一条数学对象路径，避免某些阅读器把备用图层叠印在公式上。分步版也保留同样的数学对象。面向不支持 Office Math 的设备，建议用能正确显示该页的编辑器导出 PDF，并逐页对照。保留 PPTX 和 JSON 供后续修改。
