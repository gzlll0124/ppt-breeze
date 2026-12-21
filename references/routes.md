# 手绘流程图的重点和连接线

先问听众沿哪条路走、在哪一步停下来。把分流的条件写在分叉旁。普通步骤可以只留手写字，给判断步骤描一道复笔框，必要时再给这次要走到的结果铺一层浅色。整图保留一两个落点就够了。用箭头、文字和位置表达顺序，黑白打印时也应读得通。

## 先试一张图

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

完整的[借阅台练习](../assets/routes.story.json)有一张手绘开场和一张双分支图。第二页的[讲解节拍](../assets/routes.beats.json)先给题干，点击一次显示整幅图。下列命令在技能目录下运行，输出目录使用新名字。

```sh
node scripts/ppt-breeze.mjs layers assets/routes.story.json
node scripts/ppt-breeze.mjs compose assets/routes.story.json route-out
node scripts/ppt-breeze.mjs check route-out/deck.json route-out/slides.pptx
node scripts/ppt-breeze.mjs present route-out/deck.json assets/routes.beats.json route-show
node scripts/ppt-breeze.mjs check-present route-out/deck.json assets/routes.beats.json route-show
```

## 选节点、强调和路径

| 项目 | 写法与用途 |
| --- | --- |
| 位置 | `rect` 使用整页 1280 × 720 坐标。`view` 给出图内宽高。图内的 `at` 是中心坐标，`width`、`height`、`size` 和 `pen` 都用图内单位。整图放入页面时等比缩放。 |
| 节点 | 写 `id`、单行 `text` 和 `at`。同一图内的 id 唯一，以字母或汉字开头，可含数字、点、下划线或短横线，最多 48 个字符。字号默认 26，宽高省略时按文字估算。中英文分别优先用楷体和 Segoe Print。 |
| 笔触 | 普通节点默认细框。`outline:false` 只显示手写字，连接点仍在形状的四边中点。`focus:"frame"` 使用主题强调色和复笔边，`focus:"wash"` 使用深色笔边及 `palette.highlight` 浅底。每图最多两个重点，重点须保留轮廓。 |
| 方向 | `from`、`to` 分别引用图内起点和终点。默认单向箭头，无方向的关联用 `arrow:false`。连接点会依据两个中心的位置自动选取。也可用 `start`、`end` 固定为 `left`、`right`、`top`、`bottom`。只指定一端时另一端默认取对边。 |
| 分支 | `route:"straight"` 为默认直线。横向分叉可用 `route:"elbow"`，连接相对的左右两条边，在两端的水平中点转弯。两个目标靠近起点的一侧对齐，可以共用起始线段。重合位置以后画的颜色为准。 |
| 颜色 | 节点与连线都可用 `tone` 选 `ink`、`muted`、`accent`、`table` 或有明确含义的 `#RRGGBB`，用 `pen` 指定线宽。浅色纸面要保留足够对比。黑白主题用灰度、复笔和浅底保留层次。 |

可以先写连线、后写节点，沿用列表顺序绘制。原来的[自由笔迹](sketch.md)和新节点可以混排。`label` 适合分支条件和旁注，`arrow` 适合作者指定顶点的自由路径。这两类对象按坐标放置，拖动节点时要单独核对位置。需要随节点一起移动的短文字写在 `node.text` 里。

## 移动与核对

- 在 JSON 里调整 `at` 后重新生成，未固定的连接点会重新选边。手工拖动 PowerPoint 时，先选中整图，再选组内节点的边缘。选择窗格中可按 `Sketch 1 node check` 这样的名字定位。核对连线两端是否随节点移动，并复看保存后再打开的结果。各编辑器对组合内连接线的处理可能有差异。
- 输入检查会指出重复 id、缺失或同名端点、错侧连接、相交节点、穿过第三个节点的连线、过短的箭身、过浅的笔色以及越界。调整节点位置或改用合适的连接点。脚本不自动绕障。逐条回看交叉线、分支条件、自由笔迹和文字间隙。
- `check` 按生成时的工作稿检查绑定、方向、箭头、笔迹、字形、位置、备注和来源。手改 PPTX 后与原 JSON 不一致会触发提示。HTML 用同一套坐标和笔迹生成静态预览，箭头形状和字宽仍需在目标放映软件复看。
- 整图的 `id` 用于[淡入节拍](motion.md)中的 `show`，节点 id 只在这幅图内使用。替代文字 `alt` 写清分支条件和结果。讲稿与补充条件写在故事稿这一页的 `narration`、`reasoning` 里。
