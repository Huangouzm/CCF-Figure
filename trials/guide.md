# SFig 1.0 · 给绘图模型的独立说明

只输出一个 UTF-8 JSON 对象，不带 Markdown 或解释。保持文字可编辑，按语义分组，禁止嵌入整图或代码。按参考图估算几何即可，严禁把读图估算变成精确实验数据。遇到无原始数据的图表只画示意并在图中注明。

```json
{"version":"1.0","canvas":{"width":640,"height":300,"background":"#ffffff"},"styles":{"blue":{"fill":"#edf2ff","stroke":"#6374ca","strokeWidth":2,"radius":8,"fontSize":18,"color":"#18254d"}},"elements":[{"id":"in","type":"block","text":"Input","x":40,"y":120,"w":120,"h":60,"styleRef":"blue"},{"id":"stage","type":"group","x":360,"y":60,"w":240,"h":180,"children":[{"id":"frame","type":"rect","w":240,"h":180,"style":{"fill":"#f5f6fc","stroke":"#8997af","dash":[6,4]}},{"id":"label","type":"text","x":0,"y":10,"w":240,"h":30,"text":"Stage"},{"id":"out","type":"block","x":40,"y":60,"w":160,"h":60,"text":"Output","styleRef":"blue"}]},{"id":"flow","type":"arrow","from":"in","to":"out","fromAnchor":"right","toAnchor":"left"}]}
```

- 顶层只用 version 字符串 "1.0"、canvas、可选 name、可选 styles、elements。canvas 的 width、height 为正数，background 用 #rrggbb 或 transparent。像素，左上原点，右下为正，数组靠后者盖在上方。
- 每个图元都有全图唯一 id（使用英文字母开头的字母数字下划线）和 type。除 arrow 外写左上角 x,y，相对于直接父组，未写为 0。rect/ellipse/text/block/group 可给 w,h（正数，建议明确）。text 和 block 必须有 text 字符串，换行用 `\n`。text 为纯文本，block 为带文字的矩形。椭圆也用外接矩形定位。group 的 children 为非空图元数组，可多层嵌套，组本身不画边框，框用组内首个 rect，组名可用 name，图上标题另画 text。
- styleRef 引用 styles 中的名字，style 对象逐项覆盖。只用 fill（填充）、stroke（描边）、strokeWidth（数字）、dash（数字数组）、radius（圆角）、color（文字颜色）、fontFamily（如 Arial）、fontSize（数字）、fontWeight（400 或 700）、align（left/center/right）、opacity（0 到 1）。颜色用 #rrggbb，无填充用 "none"。文本默认水平垂直居中，注意留足宽度。
- polyline 和 polygon 用 points 数组，如 [[0,0],[50,20],[100,0]]，坐标相对图元 x,y。折线建议 fill 为 "none"。
- arrow 只写 id、type、from、to 和可选 fromAnchor、toAnchor、points、style。from 和 to 是非箭头图元的 id，可跨组。锚点选 auto（默认）、left、right、top、bottom、center。points 只给中间折点，相对箭头所在父组。箭头放在顶层末尾便于跨组，使用 stroke 设置线色。不要重复画箭头或计算端点。
- 输出前核对所有标签、层次、相对偏移、文字空间、连线方向和引用。不要加未定义字段、注释、尾逗号或重复键。
