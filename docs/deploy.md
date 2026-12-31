# 本地部署、构建和复测

## Mac 桌面版

解压 `CCF-Figure-macOS-arm64.zip`，双击 `CCF-Figure.app`。可在 Finder 的「打开方式」里选择此应用打开 .sfig。应用使用 AppKit 窗口、菜单、本地 WebKit 视图和系统文件对话框。仅针对 Apple 芯片构建，最低目标为 macOS 13。已在当前机器本地签名，未经过 Developer ID 签名或公证。在另一台 Mac 上若被系统阻止，可选用离线网页或从源码在本机重建。

重新打包需要 macOS、Apple 命令行工具及 Swift 6。已有 `index.html` 时直接执行 `bash desktop/build.sh`，无需 Node。修改源码后先安装下文的依赖，再在项目根目录执行以下命令。

```sh
npm run desktop
codesign --verify --deep --strict CCF-Figure.app
./CCF-Figure.app/Contents/MacOS/CCF-Figure --smoke
ditto -c -k --keepParent CCF-Figure.app CCF-Figure-macOS-arm64.zip
```

测试模式使用临时 WebKit 存储、独立临时文稿和内存文件接收器，打开应用窗口后自动退出。加上 `--snapshot` 可在临时目录保存应用内 Fusion 右键菜单截图，路径见标准输出。正常模式下 ⌘S 会写回已授权的关联文件，新稿和另存为会弹出系统面板。发布前请核对应用内参考图的授权。源码 ZIP 不含编译好的应用、依赖或本地个人数据。

## 使用已构建页面

在可写的本地目录解压，双击根目录的 `index.html`。生成页包含压缩后的脚本、CSS、图标、示例、参考图、公式库和用于 PDF 的字体子集。运行时不依赖 CDN 或后端。随包保留 `THIRD-PARTY-NOTICES.txt`。页面设置内容安全策略，限制外部资源、表单和网络访问。编辑器不联系模型，点击复制后由用户自行处理剪贴板内容。

直接打开文件即可。若浏览器限制 file URL 的本地存储或剪贴板权限，也可以在只放了离线页和许可文件的目录执行以下命令，在本机浏览器打开对应页面。按 Ctrl+C 停止。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

地址为 [本机 8765 端口](http://127.0.0.1:8765/)。使用不同地址意味着不同的浏览器存储空间。提供本地文件服务时请勿把私人稿件、源代码或用户数据目录设为站点根目录。

## 从源码构建

本次环境使用 Node.js 22.21.0、npm 10.9.4、macOS 桌面 Chrome 159.0.8154.113。依赖版本固定在 package-lock.json。首次安装需要可访问 npm 或已有依赖缓存，正常打开离线页无需安装。项目根目录中执行以下命令。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
```

构建过程只重写根目录 index.html。命令行引擎无需 npm 包，可用 `node bin/sfig.js validate examples/*.sfig`，渲染示例命令为 `node bin/sfig.js render examples/branches.sfig`。渲染输出在输入文件旁，再次执行会覆盖同名 SVG。

| 模块 | 用途 |
|---|---|
| src/engine/ | 无运行依赖的严格 JSON、Schema、语义校验、布局和 SVG |
| src/history.js、operations.js、drawing.js | 快照、图层、变换、剪贴板、吸附及绘制 |
| src/app.js、context-menu.js、ui.js、properties.js、app.css | 编辑器事件、对话框、属性和界面 |
| src/science.js、formula.js、science-dialog.js | 参数化图形、图表、公式及编辑 |
| src/ai.js、ai-dialog.js、theme.js | 选区请求、补丁与主题 |
| src/export*.js | 范围、预检、PNG 密度、字体与 PDF |
| src/studio.js、space.js、gallery.js、collections.js、tabs.js | 工作台、项目浏览、典型图库与个人模板库、标签和分屏 |
| src/project.js、workfiles.js、archive.js、collections.js | 项目清单、身份比对、浏览器存储、备份与图集 |
| desktop/Workspace.swift、WorkspaceBridge.swift | 单图和目录授权、文件状态与读写 |
| src/resource*.js、addons.js | 项目主题、组件、参考图、快照及编辑器入口 |
| src/paper*.js | 论文清单、预检、LaTeX、目录写入与增量 ZIP |
| tools/demo-project.js | 演示项目的生成和一致性核对 |
| tools/build.js、notices.js | 本地打包及许可收集 |

格式定义在 src/engine/schema.js。修改后执行 `npm run schema` 同步两份 Schema、独立 Skill 和字段说明。试验使用 trials/guide.md 的固定快照，不应覆盖。修改依赖后执行 `node tools/notices.js` 更新声明。可用 `npm run format` 格式化项目代码。原生测试示例、素材重建命令见 [参考图说明](../references/README.md) 和 [科研组件说明](science.md)。

## 验收命令

Node 测试不需要浏览器。桌面测试需要本机安装 Google Chrome，用临时配置自动打开和关闭，隔离用户已有标签页，浏览上下文设为离线。导出复核另需 Python 3、PyMuPDF 和 Pillow。本轮版本为 Python 3.12.10、PyMuPDF 1.28.0、Pillow 12.2.0。依赖可安装在独立虚拟环境。

```sh
python3 -m pip install PyMuPDF==1.28.0 Pillow==12.2.0
npm run check
```

分开执行便于定位故障。

```sh
npm test
npm run trials
npm run build
node tools/notices.js --check
npm run e2e
npm run exports
```

`npm run trials` 只复核已保存的首稿与输入摘要，不重新调用模型。端到端测试写入 reports/generated/browser/，包含下载文件、截图与 results.json。导出检查读取这些文件，写入 reports/generated/exports.json 和 reports/generated/pdf-preview/。请在复测前另存希望保留的历史证据。若测试设备无图形界面，可用 `HEADLESS=1 npm run e2e` 仅作回归参考，不能算作有界面桌面验收。

## 工作台、项目资源和整篇论文

默认侧栏隐藏项目主题、资源库、参考图库、历史版本和论文视图。`npm run gallery` 验证默认侧栏。示例工作流、资源和论文工作台专项测试会在临时页面设置 `window.ccfShowExtensionNav = true`，仅在该窗口中检查保留的功能。Mac 论文测试会先验证默认侧栏，再在临时窗口启用扩展入口。

先运行 `npm run check`。下列脚本使用本机 Chrome 有界面窗口，需要桌面会话。最后一项还需 pdfLaTeX。报告目录可替换为本机临时目录。保留原有测试证据时，请先在副本中运行。

```sh
node tools/demo-project.js --check
npm run gallery
npm run studio
node test/demo-workflow.js
RESOURCE_REPORT=reports/resources node test/resource-workbench.js
node test/resource-browser.js
PAPER_REPORT=reports/paper node test/paper-workbench.js
PAPER_REPORT=reports/paper node test/paper-browser.js
python3 test/paper-certify.py reports/paper
```

在 Mac 上执行以下原生回归，测试期间保持窗口前置，避免同时启动另一套图形测试。

```sh
npm run desktop
./CCF-Figure.app/Contents/MacOS/CCF-Figure --smoke
./CCF-Figure.app/Contents/MacOS/CCF-Figure --project-smoke --many
./CCF-Figure.app/Contents/MacOS/CCF-Figure --paper-smoke --snapshot
```

实际点选系统目录面板另见[桌面应用说明](../desktop/README.md)。自动化运行只使用隔离数据，不需要打开自己的论文目录。项目和交换包的结构、迁移及恢复见[项目指南](projects.md)。

## 移交和备份

按[个人数据和源码分发说明](privacy.md)运行 `npm run privacy` 和 `npm run release`。源码 ZIP 仅包含审核清单中的文件。已安装的开发依赖、运行中生成的测试报告、个人图稿和旧版本历史均与源码包分开保存。回退前备份自己的完整项目，在副本中验证旧版本能否读取。请勿用 `git archive` 直接导出未经复核的旧版本作为分发包。
