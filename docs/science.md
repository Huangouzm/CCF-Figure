# 科研组件与数据图表

## 从样例开始

- [残差分类网络](../examples/network.sfig)包含张量、特征图、向量和全连接网络。修改层宽时在 `layers` 输入 `6,5,4,3` 一类的节点数列表。网络内部的细线是可编辑折线，单独移动神经元时需要相应调整线端。模块间箭头按 ID 绑定。
- [多变量预测](../examples/forecast.sfig)的四个子图有各自的数据表。选中 `series_a` 对应的时间序列组即可替换第一组数据。图中的温度、湿度、风速和功率来自合成函数。
- [消融对比](../examples/ablation.sfig)分别用分组柱图和热力图表示两种示意误差。柱图组 ID 为 `mse`，热力图组 ID 为 `mae`。

示意数据默认带 **Illustrative** 标记。内置样例只用于版式展示。请用原始测量数据覆盖完整表格，检查标题、单位、图注和图例，再取消“标记为示意数据”。保留内置组件原表时，程序会阻止直接关闭标记。程序无法核验外部数据来源。只拿到截图时，请保留示意标记，禁止把估读值当作精确实验结果。

## CSV 与 TSV

文档保存 UTF-8 文本。第一行填写不重复的列名。第一列是横轴或行标签，其余列是数值。支持逗号或制表符、可选的 UTF-8 BOM、双引号括住的字段、用两个双引号表示字段内的双引号。数值以点为小数点，支持负号和科学计数法。请先处理空值。空白行、缺失列、无穷大、非数值单元格和跨行字段会报错。

下面是一份取自本项目样例的实际输入。可在根目录执行 `wc -c examples/{network,attention,branches}.sfig` 核对当前文件字节数。若重新排版文件，请重新测量。

```csv
File,Bytes
network,68241
attention,35118
branches,8160
```

切换至柱状图，输入上表，标题改为 SFig file sizes，关闭示意标记。三根柱应按文件大小依次降低，第三根约为第一根的 12.0%。保存并重开后，原始表格位于该组的 `meta.component.params.data` 中。真实数值按 JavaScript 双精度数处理，原表字符串保留在源文件里。涉及保密数据时，分享源文件或把选区交给外部 AI 前先检查这些字段。

## 参数与绘图规则

| kind | 可调项 | 绘制方式 |
| --- | --- | --- |
| `tensor`、`feature` | rows、cols、depth、cell | 张量体的正面网格和纵深切片，或偏移堆叠的特征平面 |
| `network` | layers、gap、cell | 2 至 10 层，每层 1 至 20 个节点，相邻层全连接 |
| `embedding` | tokens、cols、cell | 每个词元一行，逗号分隔 |
| `vector` | cols、cell、vertical | 横向或竖向色块向量 |
| `panels` | width、height、rows、cols、start | 留出可放置图稿的子图框，按行编号。1 对应 (a)，26 对应 (z) |
| `series`、`line` | 图表通用项 | 按原始行顺序连线。折线图不足 20 个点时另画标记 |
| `patch`、`samples` | 图表通用项、step | 按行数分块，或从首行起每隔 step 个点标记一次。数值型横轴须严格递增 |
| `bar` | 图表通用项 | 每行一类，多个系列并列，柱高保留相对零线的正负方向 |
| `scatter` | 图表通用项 | 第一列必须是数值，其余各列形成独立点集 |
| `attention`、`heatmap` | 图表通用项、annotate | 矩阵按全局最小值和最大值映射颜色，显示色条。可选显示四位有效数字，程序不会自动归一化输入 |

图表通用项包括 title、width、height、data、demo。数值横轴按实际间距定位，文字横轴按行顺序等距定位。日期字符串同样按等距类别处理。若采样不均匀，请输入数值型时间差。分类横轴较密时曲线会间隔显示标签，保留全部数据点。每个图表最多 5,000 行、10,000 个数值，曲线和柱图等非矩阵图最多八个系列。若标签放不下，请增大图表尺寸、简化文字或拆成子图。

张量、特征图、Embedding 和向量的颜色仅用于示意结构。需要展示具体数值时可用热力图或注意力矩阵。所有组件都能继续编辑子图元。按参数重新生成会重建该组的子图元，手调内容请先另存或解组。解组后可逐项编辑，原组的参数入口随组移除。

## 开发和复测

`src/science.js` 导出 `catalog`、`paramLabels`、`parseData(csv)` 和 `component(kind, params, id)`。参数缺省时采用对应的 `catalog[kind].defaults`。图元 ID 需全图唯一，组件根 ID 最长 100 字符，子 ID 以根 ID 加下划线开头。生成结果是标准 SFig 组，扩展字段为 `meta.component = { kind, params }`。预览和导出只读取其中的原生图元。只改元数据不会触发自动重绘，应通过参数入口重新生成。

```js
import {component, parseData} from './src/science.js'
import {render} from './src/engine/index.js'

const data = 'Time,Reading\\n0,2.1\\n1,3.5\\n4,2.6'
const {headers, rows} = parseData(data)
const graph = component('line', {title:'Signal', data, demo:true}, 'chart')
const svg = render({
  version:'1.0',
  canvas:{width:graph.w, height:graph.h},
  elements:[graph]
})
```

在仓库根目录执行 `node --test test/science.test.js`，可检查全部默认组件、异常输入、实际文件字节数替换、保存重载和图形几何。执行 `node tools/make-science.js` 会覆盖本页列出的三个示例文件，保留手动修改前请先另存。
