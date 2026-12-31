# 教学参考图

这三张图由仓库内的示例生成。个人参考图请通过工作台的「参考图库」添加，保存在本机或独立项目目录中。软件构建时只读取下表中的 PNG。

| 图 | 预览 | 可编辑图稿 | 来源 |
|---|---|---|---|
| Fusion | [1600 × 740](fusion.png) | [fusion.sfig](../examples/fusion.sfig) | 三路输入的活动分类示意图，概率与信号均为示意 |
| 缩放点积注意力 | [1160 × 636](attention.png) | [attention.sfig](../examples/attention.sfig) | 单头投影、权重及上下文 |
| 双分支编码器 | [1080 × 560](branches.png) | [branches.sfig](../examples/branches.sfig) | 局部和全局分支、汇合与分类头 |

Fusion 的预览由 [生成脚本](../tools/make-fusion.js) 调用编辑器的渲染器后在离线 Chrome 中截图。它只供教学与界面对照。注意力和双分支由 [Python 绘制脚本](../tools/make-examples.py) 按设计参数分别绘制参考图与源文件。独立读图试验使用 branches.png，保留在 [试验记录](../reports/trials.md) 中。

重建示例会写入同名文件，请在工作副本中运行。Fusion 的命令是 `node tools/make-fusion.js`，加 `--source-only` 仅生成源文件。其他两图使用 `python3 tools/make-examples.py`。有意更新教学材料后，应按[分发说明](../docs/privacy.md)核对素材内容和摘要。
