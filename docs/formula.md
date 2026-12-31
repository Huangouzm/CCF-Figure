# LaTeX 公式

在“插入科研组件”中选择“LaTeX 公式”，输入公式主体，省略 `$`、`$$` 和文档导言。预览中确认排版后，点击“插入画布”。字号采用像素，颜色使用 `#RGB` 或 `#RRGGBB`。下面每段可以单独使用。

**带上下标的求和**

```tex
\mathcal{L} = -\frac{1}{N}\sum_{i=1}^{N} p_i\log(q_i)
```

**缩放点积注意力**

```tex
\operatorname{softmax}\left(\frac{Q K^\top}{\sqrt{d_k}}\right)V
```

**矩阵**

```tex
A = \begin{bmatrix}
a_{11} & a_{12} \\
a_{21} & a_{22}
\end{bmatrix}
```

## 修改和保存

SFig 在公式组的 `meta.component.params` 保存 `latex`、`fontSize` 和 `color`。重新排版会根据这三个参数生成新图元。需要保留手调的字形或线条时，请先复制该组。解组后可以逐个编辑字形，原组的参数随组移除。

离线渲染只读取普通 SFig 路径和矩形。SVG 和 PDF 中的公式是矢量轮廓，无须安装数学字体。导出文件中的公式不能当作文字检索或复制，请保留 `.sfig` 源文件以便继续调整 LaTeX。

## 支持范围

| 用途 | 可用写法 |
| --- | --- |
| 基础运算 | `x_i^2`、`\frac{a}{b}`、`\sqrt{x}`、`\binom{n}{k}`、`\times`、`\cdot` |
| 微积分和函数 | `\sum`、`\prod`、`\int`、`\lim`、`\partial`、`\nabla`、`\log`、`\operatorname{argmax}` |
| 符号和定界符 | `\alpha`、`\theta`、`\Omega`、`\leq`、`\in`、`\to`、`\left( ... \right)`、`\lVert ... \rVert` |
| 字形和标注 | `\mathbf{W}`、`\boldsymbol{\theta}`、`\mathbb{R}`、`\mathcal{L}`、`\hat{y}`、`\overline{x}`、`\text{for all}` |
| 矩阵与多行公式 | `matrix`、`pmatrix`、`bmatrix`、`Bmatrix`、`vmatrix`、`Vmatrix`、`smallmatrix`、`cases`、`aligned`、`gathered` |

仅支持数学命令白名单和内置矢量字形。中文说明请单独添加普通文字图元。遇到字符缺失时可尝试相应的 LaTeX 命令。宏定义、动态扩展、文件读取、链接、HTML 和外部资源均不可用。

单个公式最多 512 个输入字符、128 个命令、16 层花括号、16 层左右定界符和 4 层环境。环境内最多 16 次换行、64 个列分隔符。字号范围为 1 至 512。输出最多含 512 个图元，路径总长度最多 100 万字符。长公式请按等号或独立子式拆开。

## 开发接口

```js
import {formula} from './src/formula.js'

const params = {latex: String.raw`\hat{y}_t = W x_t + b`, fontSize: 28, color: '#243B97'}
const group = formula(params, 'forecast_eq')
const larger = formula({...group.meta.component.params, fontSize: 32}, group.id)
```

`formula(params, id)` 同步返回原点位于 `(0, 0)` 的 SFig 组，省略字号或颜色时分别采用 24 和 `#202C47`。默认 ID 为 `formula`。根 ID 最长 100 个字符，子 ID 采用 `根 ID_g序号`。插入时请确保全图 ID 唯一。重建时保留原组的位置、旋转和根 ID，可维持绑定到该组的连线。单个字形的编号随公式变化，请将跨组箭头绑定到公式组。

构建时将 MathJax 3.2.2 的 TeX、AMS、粗体数学符号和 SVG 字形一并打包。转换器仅提取字形路径、矩形及坐标信息。执行 `node --test test/formula.test.js` 可复测参数重建、排版几何、异常输入和无 DOM 的浏览器打包结果。
