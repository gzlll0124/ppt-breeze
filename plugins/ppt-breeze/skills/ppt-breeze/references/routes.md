# 手绘流程图的重点和连接线

需要选路径或比较两种机制时，先找分歧点，把条件写在分叉旁。正式科研报告也可试用。普通步骤可以不描框，把复笔或浅底留给决定路径的条件、这次要解释的结果。黑白打印时也应读得通。

## 科研示意 · 一次预测何时提前返回

以下为教学假设。模型有两个分类头，分数达到阈值 τ 就提前返回，否则继续计算。两端是互斥的结果，用 `spread` 里的 `sketch`。预设页 `kind:"flow"` 适合两路相加，不能表示这条决策规则。

```json
{
  "type":"sketch","id":"exit","rect":[60,216,1160,360],"view":[1160,360],
  "textStyle":"theme","seed":47,
  "alt":"At the first exit, return the prediction if the score reaches τ. Otherwise run the remaining layers.",
  "items":[
    {"kind":"link","from":"first","to":"gate"},
    {"kind":"link","from":"gate","to":"late","route":"elbow","tone":"muted"},
    {"kind":"link","from":"gate","to":"early","route":"elbow","tone":"accent"},
    {"kind":"node","id":"first","text":"First exit\nCompute a score","at":[160,180],"outline":false},
    {"kind":"node","id":"gate","text":"Score ≥ τ?","at":[494,180],"focus":"frame"},
    {"kind":"node","id":"early","text":"Return now\nUse the early head","at":[962,81],"width":340,"focus":"wash"},
    {"kind":"node","id":"late","text":"Continue\nUse the final head","at":[962,279],"width":340,"outline":false},
    {"kind":"label","text":"Yes","at":[740,45],"tone":"accent"},
    {"kind":"label","text":"No","at":[740,243],"tone":"muted"}
  ]
}
```

在论文中先查阈值定义、等号归属和两条路径的动作。两种方法并行比较时，用方法名代替 Yes 与 No，避免暗示只有一条可以执行。讲数据、电路或光路本身，回到[专业图示](research.md#需要自己画科研图时)。

## 字形与行距

- `textStyle:"theme"` 保留笔触。节点首行取本稿小标题，第二行和独立标注取正文。跟随 `typography` 与自选 `faces`，有数字字体时读数用齐线字。没有字体搭配时取当前主题正文。
- 整图省略 `textStyle` 或设为 `"hand"`，沿用 Segoe Print 与楷体。节点和标注继承整图选项，也可各自改用另一种。旧稿无需迁移。
- 只需手绘分叉线时，用一个只含 `stroke`、`arrow` 的图组，解释文字、公式或图像直接放在相邻的页面区域。这样可以保留原生排版，线端需要手工对齐。见[混合画法](sketch.md#只画线还是绑定节点)。

## 还书台示例

在 `spread` 页的 `parts` 里放一张 `sketch`。下面的示意让读者先看英文入口，再停在“查预约”这一步。每个 `node` 是一个原生形状，框、底色和可编辑文字一起移动。`link` 是两端都绑定到节点的 PowerPoint 连接线。

```json
{
  "type":"sketch","id":"route","rect":[80,230,1120,230],"view":[1120,230],"seed":26,
  "alt":"收到还书后查预约。有人预约时，将书放到预约架。",
  "items":[
    {"kind":"link","from":"in","to":"check"},
    {"kind":"link","from":"check","to":"hold","start":"right","end":"left","tone":"accent"},
    {"kind":"node","id":"in","text":"Returns","at":[129,123],"size":35,"outline":false},
    {"kind":"node","id":"check","text":"查预约","at":[504,123],"width":186,"height":90,"size":38,"focus":"frame"},
    {"kind":"node","id":"hold","text":"放预约架","at":[966,123],"width":232,"height":90,"size":36,"focus":"wash"},
    {"kind":"label","text":"有人预约","at":[724,83],"size":27,"tone":"accent"}
  ]
}
```

在自己的故事稿里写入图示，按[命令说明](format.md)生成静态稿并运行 `check`。需要分步揭示时，再用 [放映验收命令](motion.md) 核对节拍和讲稿。

## 选节点、强调和路径

| 项目 | 写法与用途 |
| --- | --- |
| 位置 | `rect` 使用整页 1280 × 720 坐标。`view` 给出图内宽高。图内的 `at` 是中心坐标，`width`、`height`、`size` 和 `pen` 都用图内单位。整图放入页面时等比缩放。 |
| 节点 | 写 `id`、`text` 和 `at`。文字可用 `\n` 明确分成两行，如 `First exit\nCompute a score`，每行非空且最多 42 个字符。同一图内的 id 唯一，以字母或汉字开头，可含数字、点、下划线或短横线，最多 48 个字符。字号默认 26，省略宽高时按较宽一行和实际行数估算，整体居中。放不下就精简或放宽，不自动折行缩字。 |
| 笔触 | 普通节点默认细框。`outline:false` 只显示文字，连接点仍在形状的四边中点。`focus:"frame"` 使用主题强调色和复笔边，`focus:"wash"` 使用深色笔边及 `palette.highlight` 浅底。每图最多两个重点，重点须保留轮廓。 |
| 方向 | `from`、`to` 分别引用图内起点和终点。默认单向箭头，无方向的关联用 `arrow:false`。连接点会依据两个中心的位置自动选取。也可用 `start`、`end` 固定为 `left`、`right`、`top`、`bottom`。只指定一端时另一端默认取对边。 |
| 分支 | `route:"straight"` 为默认直线。横向分叉可用 `route:"elbow"`，连接相对的左右两条边，在两端的水平中点转弯。两个目标靠近起点的一侧对齐，可以共用起始线段。重合位置以后画的颜色为准。 |
| 颜色 | 节点与连线都可用 `tone` 选 `ink`、`muted`、`accent`、`table` 或有明确含义的 `#RRGGBB`，用 `pen` 指定线宽。浅色纸面要保留足够对比。黑白主题用灰度、复笔和浅底保留层次。 |

可以先写连线、后写节点，沿用列表顺序绘制。原来的[自由笔迹](sketch.md)和新节点可以混排。`label` 适合分支条件和旁注，`arrow` 适合作者指定顶点的自由路径。这两类对象按坐标放置，拖动节点时要单独核对位置。需要随节点一起移动的短文字写在 `node.text` 里。

## 移动与核对

- 在 JSON 里调整 `at` 后重新生成，未固定的连接点会重新选边。手工拖动 PowerPoint 时，先选中整图，再选组内节点的边缘。选择窗格中可按 `Sketch 1 node check` 这样的名字定位。核对连线两端是否随节点移动，并复看保存后再打开的结果。各编辑器对组合内连接线的处理可能有差异。
- 输入检查会指出重复 id、缺失或同名端点、错侧连接、相交节点、穿过第三个节点的连线、过短的箭身、过浅的笔色以及越界。调整节点位置或改用合适的连接点。脚本不自动绕障。`route-label` 提示独立标注可能压住节点或连接线，请对照实际投影判断。
- 可在[图证记录](art-direction.md)用 `task:"path"`，填入完整节点名。英文分行处以空格相接，中文两字间直接相接。例如 `["First exit Compute a score","Score ≥ τ?","Return now Use the early head"]`。对唯一可定位的节点，检查每一段是否沿箭头直达，`arrow:false` 允许双向核对。自由笔迹或重名节点要对照投影判断。
- `check` 按生成时的工作稿检查绑定、方向、箭头、笔迹、字形、位置、备注和来源。手改 PPTX 后与原 JSON 不一致会触发提示。HTML 用同一套坐标和笔迹生成静态预览，箭头形状和字宽仍需在目标放映软件复看。
- 整图的 `id` 用于[淡入节拍](motion.md)中的 `show`，节点 id 只在这幅图内使用。替代文字 `alt` 写清分支条件和结果。讲稿与补充条件写在故事稿这一页的 `narration`、`reasoning` 里。
