# 给横向点图加误差棒

当每个读数都带有自己的对称不确定度时，在 `interval` 图里填写 `errors`。点表示测量值，横向误差棒的两端分别为测量值减去和加上误差半宽。先核对材料中 ± 的含义。标准差、标准误和置信区间半宽不能互换。原文没有交代定义时，保留原有说法，别补猜统计量。

## 从三组读数开始

以下是练习数据。把这段放在 `evidence.chart`。在[完整练习稿](../assets/errors.story.json)中，第一页只画误差棒，第二页增加一条各组共用的参考带。

```json
{
  "type": "interval",
  "title": "耗时（μs）",
  "rowTitle": "条件",
  "categories": ["甲", "乙", "丙"],
  "values": [85, 119, 291],
  "errors": [7, 13, 6],
  "errorLabel": "测量不确定度",
  "unit": "μs",
  "digits": 0,
  "min": 0,
  "max": 350,
  "steps": 5,
  "highlights": [2]
}
```

第三行显示 **291 ± 6 μs**。左端是 285 μs，右端是 297 μs。`errors` 填 6，整条棒的宽度是 12 μs。`highlights` 里的 2 从 0 开始计数，表示突出第三行。

- `categories`、`values`、`errors` 按同一顺序逐行填写。误差半宽须为非负数字，与中心读数共用单位。只有原始资料明确写零时才填 0。缺测、单侧界限和不对称区间建议改为分别列出上下限的表格。
- `errorLabel` 放在图上方，写出 ± 的含义，例如“均值 ± 标准误”。`rowTitle` 标行名，`title` 标横轴的量与单位。英文稿可在文稿顶层设置 `"language": "en"`，再用英文填写标题、条件名和误差说明。
- `min`、`max` 必须覆盖每一根误差棒的两个端点。未指定时会计入误差后再确定范围。`digits` 同时控制中心值和误差的显示精度，可填 0 至 4。若非零误差显示成 0，须增加小数位或换算单位。
- 有独立的公共参考区间时，再加 `"band": [100, 140]` 和 `"bandLabel": "参考范围 100–140 μs"`。灰色底带覆盖所有行，各行的误差棒仍按各自的半宽绘制。旧稿只填写 `band` 时继续沿用原有样式。
- 核对差值时，`comparisons` 的 `point.0` 和 `point.1` 分别取前两行的中心值。`anchor` 只用于核对公共参考带。若要检查完整读数，可在 `keep` 中写 `"119 ± 13 μs"`。统计显著性须回到原始分析核对。

## 检查编辑结果

```sh
node scripts/ppt-breeze.mjs layers assets/errors.story.json
node scripts/ppt-breeze.mjs compose assets/errors.story.json 误差棒练习
node scripts/ppt-breeze.mjs check 误差棒练习/deck.json 误差棒练习/slides.pptx
```

在 PPTX 里选中图表，打开“编辑数据”。B 列记录中心值，G 列记录误差半宽，H 列根据这两列计算显示文字。原生误差棒的正向和负向数值都引用 G 列。C、D 列负责定位，E、F 列在设置公共参考带时记录其边界。调整参考带请修改稿件中的 `band` 和 `bandLabel`，再生成新版本。

放映时检查每个标签与对应横线的关系，尤其是接近坐标边界的点。若误差棒短到被圆点遮住，可放宽图表或换用合适的量程，并保留 ± 读数。不要人为放大误差棒。
