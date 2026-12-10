# 视频合成工具 Video Template Studio

选模板 → 导入图片 → 上传音频（可选）→ 预览 → 导出成片。全部在浏览器本地完成，
图片和音频不上传任何服务器。纯静态站点（原生 ES module + Canvas + MediaRecorder），
无构建步骤、零运行时依赖，下载下来即可一键启动。

仓库：[milier2020/video-template-studio](https://github.com/milier2020/video-template-studio)
（当前私有，公开筹备中）

<!-- 截图占位：公开前补一张主界面截图到 docs/screenshot.png 并取消下一行注释
![主界面](docs/screenshot.png)
-->

## 功能

- 模板化合成：每个模板定义图片槽位（逐张标建议尺寸与构图提示）、可编辑文字（默认音频可选）
- 逐张或批量导入图片，未导入槽位用默认图/占位画面预览，替换进度实时显示
- 每段转场时长可自定义；禁用某段即把该场景整段从视频中删除，总时长同步变化
- 无默认音乐（避免版权风险），可上传自己的音频；视频短于音频按视频时长截断（末尾淡出），
  音频短于视频可循环或静音补齐；音量 0–200%；不上传则静音预览、导出无音轨
- 顶部/底部文字可改、可隐藏
- 本地导出 1280×720 / 1920×1080，格式随浏览器 MediaRecorder 支持（MP4/WebM），
  导出文件自动补齐总时长元数据
- 预览/导出进度后台不冻结（切标签页也不会卡住）

## 当前模板

| 模板 | 图片 | 时长 | 画幅 |
| --- | --- | --- | --- |
| 2026 · 不负热爱 | 19 张（建议 1920×1080，最低 1280×720） | 默认 33.7 秒（每段转场时长可自定义、可禁用删除场景） | 1280×720 / 1920×1080 可选导出 |

模板拆解见 [templates/sunset-2026/README.md](templates/sunset-2026/README.md)。

## 快速开始（一键启动）

下载/克隆仓库后：

- **Windows**：双击 `start.bat`
- **macOS**：双击 `start.command`（首次可能需右键 → 打开）
- **Linux**：`./start.sh`

从 Release 下载的 zip 内含 `bin/` 预编译 Go 静态服务器（Windows/macOS/Linux，含 arm64），无需安装 Python，脚本自动选空闲端口并打开浏览器预览；`git clone` 的源码不含 bin，脚本回退 Python 3（`tools/serve.py`），或用 `go build tools/serve.go` 自行编译。
手动方式：`python3 tools/serve.py`（`--port` 指定端口，`--no-browser` 不开浏览器）。
注意 ES module 需要 http 协议，不能用 `file://` 直接打开 `index.html`。

## 二进制文件使用说明

Release 提供两种下载：

- **完整包（推荐）**：`video-template-studio-<版本号>.zip`，内含全部页面文件和 `bin/` 下各平台预编译服务器，解压后双击启动脚本即可。
- **单独二进制**：`video-template-studio-serve-<版本号>-<系统>-<架构>`，只是预览服务器本身，需放在项目目录里运行（它服务当前目录的页面文件），单独下载不能替代完整包。

按系统选择：Windows 用 `windows-amd64.exe`；macOS Intel 用 `darwin-amd64`、Apple 芯片（M 系列）用 `darwin-arm64`；Linux 按架构选 `linux-amd64` / `linux-arm64`。

直接运行（在项目目录里）：

```bash
# macOS / Linux
chmod +x bin/serve-*
./bin/serve-darwin-arm64            # 自动选空闲端口并打开浏览器
./bin/serve-linux-amd64 --port 9000 --no-browser
```

```bat
:: Windows
bin\serve-windows-amd64.exe
```

参数：`--port` 起始端口（默认 8000，被占用自动顺延），`--no-browser` 不自动打开浏览器。

打不开时：

- **macOS**：未签名程序会被 Gatekeeper 拦。启动脚本会自动清隔离标记；手动运行时先执行 `xattr -d com.apple.quarantine bin/serve-darwin-*`，或右键文件 → 打开。
- **Windows**：SmartScreen 弹窗时点「更多信息 → 仍要运行」。
- **Linux/macOS 提示权限不足**：先 `chmod +x` 给执行权限（单独下载的二进制默认没有）。

使用流程：选择模板 → 逐张或批量导入图片 → 按需上传音频/改文字/调转场时长 →
预览播放确认 → 点「合成并导出视频」（本地实时录制，耗时约等于视频时长）。

## 项目结构

```
index.html                  页面骨架
src/                        核心代码：app.js（UI）/ renderer.js（通用渲染工具）
                            exporter.js（本地导出）/ frame-scheduler.js（帧调度）
                            styles/app.css（样式）
templates/
  registry.js               模板注册表
  sunset-2026/              模板一：template.js + README.md + assets/（封面/默认图）
  _example/                 最小示例模板（未注册，复制它起步）
vendor/                     本地第三方库：GSAP 3.15.1（动画）/ Three.js 0.160.0（3D）
docs/TEMPLATE_GUIDE.md      模板开发规范
tests/                      自检：node tests/template.test.mjs && node tests/vendor.test.mjs
tools/serve.go / serve.py   一键启动用的预览服务器（预编译版随 Release zip 分发）
AGENTS.md                   给 AI Agent 的快速入口（地图/命令/红线）
```

## 一起来创作：贡献新模板

1. 先读 [AGENTS.md](AGENTS.md)（快速入口）与 [docs/TEMPLATE_GUIDE.md](docs/TEMPLATE_GUIDE.md)
   （目录约定、接口字段、段时长/禁用语义、渲染纯函数红线、动画/3D 库用法、验收清单）。
   把这两份文件连同仓库发给 Muse 或其它 AI Agent，即可让它照规范快速开工。
2. 复制 `templates/_example/` 为 `templates/<your-id>/`，写 `template.js`，
   资源放自己目录 `assets/`，在 `templates/registry.js` 注册一行。
3. 跑全部自检并按规范验收清单实测后提交；新模板 PR 只含自己的目录 + 注册行。

## 技术栈与第三方库

- 原生 HTML/CSS/ES module、Canvas 2D、WebAudio、MediaRecorder，无框架无构建
- [GSAP](https://gsap.com) 3.15.1（动画，本地打包于 `vendor/gsap/`；
  自 2025-04-30 起全部免费含商用与原 Club 插件，但属 GreenSock 专有标准许可证、
  非 OSI 开源，本仓库 MIT 不覆盖该文件，见 `vendor/gsap/LICENSE.md`）
- [Three.js](https://threejs.org) 0.160.0（3D，本地打包于 `vendor/three/`，MIT）
- 库的引入方式与导出兼容注意事项见 [vendor/README.md](vendor/README.md)
  与模板规范「动画与 3D 库」一节

## 素材与版权

- 模板一默认图为 Wikimedia Commons 落日公路风景图，均裁切为 1920×1080，
  来源与许可（CC BY / CC BY-SA / CC0 / 公有领域等）逐项记录在
  `templates/sunset-2026/assets/defaults/CREDITS.md`，再分发时须保留署名。
- 模板一封面图由模板自身渲染默认图 img01 的开场画面生成（1280×720），
  来源见 `templates/sunset-2026/assets/defaults/CREDITS.md` 第 01 项。
- 仓库不带任何默认音乐（已删除，避免版权风险）；用户上传的音频只在本机处理，
  其使用授权由用户自行负责。
- 贡献新模板时，素材必须是可合法再分发的，并在模板目录内记录来源与许可证。

## 许可证

代码采用 [MIT](LICENSE) 许可证（© 2026 milier2020）。
第三方库与素材各自遵循其许可证（见上），不随本仓库 MIT 授权。
