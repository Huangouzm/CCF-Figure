<h1 align="center">
  <img src="docs/images/app-icon.png" alt="" width="72" height="72"><br>
  CCF-Figure
</h1>

<p align="center">
  <strong>在本地绘制和修改论文插图</strong><br>
  从内置模板开始，或用自己的 AI 把参考图变成可编辑的初稿。<br>
  Windows · macOS · Linux　｜　免安装 · 无需登录 · 离线编辑与导出
</p>

<p align="center">
  <a href="https://github.com/Huangouzm/CCF-Figure/archive/refs/heads/main.zip"><strong>↓ 下载离线版 ZIP</strong></a>
  &nbsp; · &nbsp; <a href="#用自己的-ai-转图">用自己的 AI 转图</a>
  &nbsp; · &nbsp; <a href="#保存与导出">保存与导出</a>
  &nbsp; · &nbsp; <a href="docs/use.md">使用手册</a>
</p>

<p align="center">解压 ZIP 后，用 Chrome 或 Edge 打开 <code>CCF-Figure-main</code> 里的 <code>index.html</code>。</p>

![在 CCF-Figure 中选中 Fusion 框架图中间一行的 Tokenizer，右侧显示可编辑的文字、字号和颜色](docs/images/editor.png)

## 先改一张图

1. 在工作台的「从示例开始」中点击 **Fusion**，打开上图。
2. 右键点击中间紫色分支的 **Tokenizer**，选择「编辑文字…」，改成 `Token Mapper`。上下两条分支保持原样。
3. 点「保存」得到 `.sfig` 图稿。下次点「打开」就能接着改，分组和连线都会保留。

想从经典论文配图开始？进入 **典型图库 → Transformer · Attention Is All You Need**，点选架构图或注意力机制图，再点「预览编辑」。你可以另存自己的版本，内置模板保持原样。

## 用自己的 AI 转图

AI 根据左边的参考图生成了 **24 个可编辑对象**。导入后，只把 **GELU** 改成紫底白字的 **SiLU**，就得到了右图。两条分支和七条连线都保留了。

| 参考图片 | 编辑后导出的图片 |
| :---: | :---: |
| ![双分支编码器，局部分支使用 GELU](references/branches.png) | ![局部分支改为紫底白字的 SiLU，全局分支保持原样](docs/images/edited-branch.png) |

**直接试改**　在编辑器里点「打开」，选择下载包中的 [`trials/read1/first.sfig`](trials/read1/first.sfig)。这是 AI 生成的初稿，双击 **GELU** 就能改字。

### 换成你自己的参考图

1. 在工作台点「新建图稿」，再点 **AI 协作 → 复制 Prompt 和说明**。里面已经包含图稿格式，无需自己编写。
2. 打开你常用的读图 AI，附上参考图，粘贴刚才复制的内容，再加上这段话。

    ```text
    请选择「按参考图复现」，保留原图比例、文字和箭头方向。
    每个模块都要能单独编辑，按分支分组。
    不要从截图猜测精确的实验数值，无法确认的请标为待核对。
    只返回完整的 SFig JSON，不要附加解释或代码框。
    ```

3. 复制 AI 返回的完整内容。在编辑器点 **源文件**，替换文本框中的全部内容，点 **应用到画布**。
4. 对照原图检查标签、箭头方向和分组。若校验失败，把错误提示发回给 AI，请它修正并重新返回完整内容。

直接插入 PNG 时，整张图片会作为一个对象。要分别编辑里面的文字、模块和连线，请先让 AI 按上述说明生成图稿。

**隐私提示**　CCF-Figure 不会自动上传图稿。使用外部 AI 前，请确认图片、文字和实验数据可以分享。

## 保存与导出

点 **保存** 留一份能继续修改的 `.sfig` 图稿，再点 **导出** 生成用于论文或幻灯片的插图。

| 格式 | 什么时候用 |
| --- | --- |
| **PDF** | **LaTeX 论文排版**。图形和公式可保持矢量。图中有中文时，可嵌入支持中文的静态 TTF 字体。 |
| **SVG** | **在矢量工具中继续编辑**。保留文字和图形分组，换电脑后请检查字体。 |
| **PNG** | **插入幻灯片或提交位图**。可选透明背景和 300 或 600 dpi。 |

尺寸可以从 **单栏 85 mm** 或 **双栏 178 mm** 开始，再按目标会议或期刊的模板调整。[查看导出指南](docs/export.md)

## 常用操作

<details>
<summary><strong>如何用自己的实验数据画图？</strong></summary>

点击「科研组件」，选择柱状图、折线图、散点图或热力图，导入 CSV 或 TSV。已有图表可选中组件后点「编辑参数与数据」。示例里的数据仅用于演示，投稿前请换成原始实验数据并核对单位、图例和坐标轴。

[数据表格式与示例](docs/science.md) · [插入 LaTeX 公式](docs/formula.md)

</details>

<details>
<summary><strong>如何让 AI 只改一个分支？</strong></summary>

选中要修改的对象，点「AI 协作 → 复制选区」。将复制的内容和要求交给 AI，再把结果粘回「AI 协作」。点「预览差异」核对前后效果，满意后再确认。也可以取消或在应用后撤销。

[更多提示词](ai/Prompt.md) · [AI 读图说明](ai/guide.md)

</details>

<details>
<summary><strong>如何复用模板，或换电脑继续工作？</strong></summary>

- **我的项目** 按论文管理图稿。点项目标题旁的下载图标备份整个项目，在另一台电脑用「恢复备份」导入。
- **个人模板库** 存放自己的常用图。右键点击项目图稿，选择「存为个人模板」。换电脑时导出图集，再导入 `.slib` 文件。
- **典型图库** 随软件提供，无需迁移。

浏览器草稿只保存在当前设备。清理浏览器数据或换电脑前，先保存图稿并备份项目。

[项目管理与备份](docs/projects.md) · [个人数据存放位置](docs/privacy.md)

</details>

---

Transformer 模板依据 Vaswani 等人的 [*Attention Is All You Need*](https://arxiv.org/pdf/1706.03762)（NeurIPS 2017，图 1、图 2）重绘。引用时请标明出处和图号。论文首页的图表转载声明限于注明出处的新闻或学术作品，其他用途请另行核实授权。

[使用手册](docs/use.md) · [桌面版说明](desktop/README.md) · [第三方声明](THIRD-PARTY-NOTICES.txt)
