# CCF-Figure · v0.7.2

本地科研绘图软件。可以从一张可编辑的 `.sfig` 开始，也可以按论文组织图稿、共用组件与主题、保存命名版本，再批量导出带 LaTeX 引用的插图。

**Mac 桌面版**　双击项目根目录的 `CCF-Figure.app`。如使用桌面压缩包，请先解压。针对 Apple 芯片构建，最低目标为 macOS 13。应用使用本地临时签名，没有开发者公证。

**离线网页版**　双击 [index.html](index.html)。源码包自带这个可直接运行的单文件版本，桌面应用可按[构建方法](docs/deploy.md)生成。两个版本均无需登录、启动服务或配置模型，草稿各自保存在本机。

**典型图库**　打开「Transformer · Attention Is All You Need」即可预览、编辑或复制[编码器与解码器](examples/transformer.sfig)和[缩放点积注意力与多头注意力](examples/transformer-attention.sfig)。两个版本均自带这套图。导入的图集、模板目录和个人模板请在「个人模板库」管理。

![三路输入的活动分类教学样例](references/fusion.png)

**个人项目请存放在源码目录以外。** 可以从工作台选择任意独立的论文目录。需要在源码树内临时工作时，请用已忽略的 `userdata/`。分享软件前请阅读[个人数据和源码分发说明](docs/privacy.md)。

## 体验一篇论文的配图流程

1. 在工作台点 **体验 Fusion 项目**。每次创建独立的本机副本，含六张图、三份命名版本、一个带连线的组件和五个论文条目。需要在 Finder 中管理时，复制[示例项目目录](examples/Fusion-Project/README.md)，连同隐藏的 `.ccf` 一起复制，再点「打开文件夹」。
2. 在「我的项目」中选中两张图，点「分屏编辑」即可跨图复制选区。
3. 右键点击项目中的图稿，选择「存为个人模板」。从「个人模板库」使用模板时会创建独立副本。
4. 迁移时用项目备份 ZIP，或复制整个项目文件夹。完整投稿包只含交付物。首次在已有文件夹写入管理信息时会提示确认。浏览器本机副本不会自动写入 Finder，清理网站数据前请先备份。

## 只编辑一张图

1. 在工作台「从示例开始」点击 [Fusion](examples/fusion.sfig)。点画布下方「对照」并排查看[教学预览图](references/fusion.png)和可编辑图稿。
2. 右键点文字分支的紫色 Tokenizer，选「编辑文字…」。也可以在图层栏搜索 `tokenizer`，用 ID 区分文字、运动信号和图像三个分支。拖动 TextEncoder 模块，两端绑定的箭头会跟随。
3. 右键点画布空白处插入文字或模块。Shift 加选后右键编组。在图层栏右键可重命名、隐藏、锁定或导出选区。点左上加号新建图稿，「科研组件」可插入公式、网络和数据图表。
4. 点「保存」保留可继续编辑的 .sfig。点「导出」选择 SVG、PDF 或 PNG。中文 PDF 需要含相应字形的静态 TTF，或使用打印功能。请按目标栏宽复核字号和线宽。
5. 使用外部 AI 时，自行决定模型和要分享的内容。「AI 协作」可复制说明和选区，或预览返回的局部修改。「源文件」可导入完整 JSON。工具不会自动上传图稿。

## 帮助与验收

| 需要 | 入口 |
|---|---|
| 桌面应用、原生菜单及签名 | [Mac 操作说明](desktop/README.md) |
| 图集、分屏、文件身份、备份与恢复 | [本地项目指南](docs/projects.md) |
| 角色色、组件、参考图、命名版本 | [项目资源指南](docs/resources.md) |
| 论文排序、预检、增量更新与引用 | [论文交付指南](docs/paper.md) |
| 操作、快捷键、草稿和复用 | [使用手册](docs/use.md) |
| 公式、结构组件、真实表格 | [LaTeX](docs/formula.md) · [科研组件及 CSV](docs/science.md) |
| 投稿尺寸、字体与裁剪 | [导出指南](docs/export.md) |
| 自选模型协作 | [通用 Prompt](ai/Prompt.md) · [简明说明](ai/guide.md) · [独立 Skill](ai/ccf-figure/SKILL.md) |
| 格式和自动化 | [中文规范](docs/format.md) · [完整 Schema](schema/sfig.schema.json) · [补丁 Schema](schema/patch.schema.json) · [CLI](bin/sfig.js) |
| 开发和离线部署 | [部署及复测](docs/deploy.md) · [第三方许可](THIRD-PARTY-NOTICES.txt) |
| 复测与分发 | [回归测试](docs/deploy.md) · [首次生成试验](reports/trials.md) · [分发文件清单](tools/public-files.json) |

## 可编辑样例

Transformer 图集按 Vaswani 等人的 [Attention Is All You Need](https://arxiv.org/pdf/1706.03762)（NeurIPS 2017，图 1、图 2）重绘。引用时请标明原论文及图号。论文首页的图表转载声明限于注明出处的新闻或学术作品。公开分发软件前请另行核实图稿授权。

[Fusion](examples/fusion.sfig) · [研究动机](examples/motivation.sfig) · [注意力机制](examples/attention.sfig) · [双分支编码器](examples/branches.sfig) · [残差网络](examples/network.sfig) · [多变量预测](examples/forecast.sfig) · [消融结果](examples/ablation.sfig) · [最小文件](examples/minimal.sfig) · [有意损坏的反例](examples/invalid.txt)

图稿和曲线均为教学材料，不能作为实验结果。三次独立生成试验的首稿保存在 trials，选区补丁测试另用人工编写的固定样例。兼容性以 SFig 1.0 公开规范和回归测试为准。

## 分发源码

安装开发依赖后，运行 `npm run privacy` 核对隔离规则，再执行 `npm run release`。分发包只包含清单内的源码、离线页面和教学样例，不携带 Git 历史。发布前仍需检查来源、授权和收件范围。
