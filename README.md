<div align="center">

# 🎬 视频合成工具

**Video Template Studio**

选模板 → 导入图片 → 上传音频（可选）→ 预览 → 导出成片

全部在浏览器本地完成，图片和音频不上传任何服务器。

**[👉 在线体验](https://milier2020.github.io/video-template-studio/)**


</div>

---

## ✨ 功能

| 功能 | 说明 |
| --- | --- |
| 🧩 **模板化合成** | 每个模板定义图片槽位，逐张标注建议尺寸与构图提示 |
| 🖼️ **图片导入** | 逐张或批量导入，替换进度实时显示，未导入槽位用默认图预览 |
| ⏱️ **时长可调** | 每段转场时长可自定义；禁用某段即删除该场景，总时长同步变化 |
| 🎵 **音频** | 无默认音乐，可上传自己的音频；自动截断/循环/静音补齐，音量 0–200% |
| ✏️ **文字** | 顶部/底部文字可改、可隐藏 |
| 📤 **本地导出** | 720P / 1080P，MP4 / WebM（随浏览器支持）；离线逐帧导出不受切标签页影响，不支持时回退实时录制 |

纯静态站点（原生 ES module + Canvas + WebCodecs/MediaRecorder），无构建步骤。

## 📋 模板列表

| 模板 | 图片数量 | 时长 | 画幅 |
| --- | --- | --- | --- |
| 2026 · 不负热爱 | 19 张 | 默认 33.7 秒（可自定义） | 720P / 1080P |
| 问尘缘 | 10 张 | 40 秒（可自定义） | 720P / 1080P |
| 旅行日记 | 12 张 | 32 秒（可自定义） | 720P / 1080P |
| 歌词烟雾 | 导入音频 + LRC/SRT 歌词 | 随音频时长 | 720P / 1080P（可透明 WebM） |

> 模板拆解见 [templates/sunset-2026/README.md](templates/sunset-2026/README.md)。

## 🚀 快速开始

### Release 包启动（推荐）

在 Releases 下载与自己系统对应的包，解压后双击即可，页面资源已嵌入二进制：

| 系统 | 下载包 |
| --- | --- |
| Windows | `video-template-studio-<版本号>-windows-amd64.zip` |
| macOS Intel | `video-template-studio-<版本号>-darwin-amd64.zip` |
| macOS Apple 芯片 | `video-template-studio-<版本号>-darwin-arm64.zip` |
| Linux x86_64 | `video-template-studio-<版本号>-linux-amd64.zip` |
| Linux ARM64 | `video-template-studio-<版本号>-linux-arm64.zip` |

解压得到 `video-template-studio`（Windows 为 `video-template-studio.exe`），
双击自动选空闲端口并打开浏览器。

### Python 启动

克隆仓库后，用 Python 3 运行零依赖预览服务器：

```bash
python3 tools/serve.py                       # 自动选空闲端口并打开浏览器
python3 tools/serve.py --port 9000 --no-browser
```

也可以双击启动脚本（Windows `start.bat`、macOS `start.command`、Linux `./start.sh`），
仓库内不含预编译二进制，脚本会回退到 Python 3。

> 注意：ES module 需要 http 协议，不能用 `file://` 直接打开 `index.html`。

### 二进制参数与打不开时

参数：`--port` 起始端口（默认 18000，被占用自动顺延），`--no-browser` 不自动打开浏览器，
`--version` 显示版本号，`--update` 检查 GitHub 最新版并下载替换自身。

自升级：启动时后台检查新版本并在终端提示；页面标题旁「检查更新」按钮可一键下载
对应系统的 Release 包、替换程序并自动重启（仓库公开后可用）。

- **macOS**：未签名程序会被 Gatekeeper 拦。右键文件 → 打开，
  或先执行 `xattr -d com.apple.quarantine video-template-studio`。
  只有首次浏览器下载需要这一步；之后用程序内「检查更新」自升级，
  新版由程序自己下载、不带隔离标记，不用再清。
- **Windows**：SmartScreen 弹窗时点「更多信息 → 仍要运行」。
- **Linux / macOS 权限不足**：先 `chmod +x video-template-studio` 给执行权限。

使用流程：选择模板 → 逐张或批量导入图片 → 按需上传音频 / 改文字 / 调转场时长 →
预览确认 → 点「合成并导出视频」（本地实时录制，耗时约等于视频时长）。

## 🗂️ 项目结构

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
serve.go / tools/serve.py   一键启动用的预览服务器（serve.go 嵌入全部页面资源）
AGENTS.md                   给 AI Agent 的快速入口（地图/命令/红线）
```

## 🤝 一起来创作：贡献新模板

1. 先读 [AGENTS.md](AGENTS.md)（快速入口）与 [docs/TEMPLATE_GUIDE.md](docs/TEMPLATE_GUIDE.md)
   （目录约定、接口字段、段时长/禁用语义、渲染纯函数红线、动画/3D 库用法、验收清单）。
   把这两份文件连同仓库发给 Muse 或其它 AI Agent，即可让它照规范快速开工。
2. 复制 `templates/_example/` 为 `templates/<your-id>/`，写 `template.js`，
   资源放自己目录 `assets/`，在 `templates/registry.js` 注册一行。
3. 跑全部自检并按规范验收清单实测后提交；新模板 PR 只含自己的目录 + 注册行。
   若有公共代码修改（公用脚本、样式等），请单独提交 PR，维护者会重点审核公共部分。

## 🛠️ 技术栈与第三方库

- 原生 HTML/CSS/ES module、Canvas 2D、WebAudio、MediaRecorder，无框架无构建
- [GSAP](https://gsap.com) 3.15.1（动画，本地打包于 `vendor/gsap/`；
  自 2025-04-30 起全部免费含商用与原 Club 插件，但属 GreenSock 专有标准许可证、
  非 OSI 开源，本仓库 MIT 不覆盖该文件，见 `vendor/gsap/LICENSE.md`）
- [Three.js](https://threejs.org) 0.160.0（3D，本地打包于 `vendor/three/`，MIT）
- 库的引入方式与导出兼容注意事项见 [vendor/README.md](vendor/README.md)
  与模板规范「动画与 3D 库」一节

## ⚖️ 素材与版权

本项目为开源项目，仓库内容会被公开再分发，**不提交有版权的媒体内容**。
每个模板的素材来源与许可证，记录在该模板自己的目录内：

- **记录位置**：`templates/<模板id>/assets/` 下的 `CREDITS.md`
  （素材在子目录时，放在素材所在目录，如 `assets/defaults/CREDITS.md`），
  逐项写明文件名、来源链接与许可证。
- **举例**：模板「2026 · 不负热爱」的 19 张默认图为 Wikimedia Commons 落日公路风景图
  （均裁切为 1920×1080），逐项来源与许可（CC BY / CC BY-SA / 公有领域等）记录在
  [templates/sunset-2026/assets/defaults/CREDITS.md](templates/sunset-2026/assets/defaults/CREDITS.md)，
  再分发时须按各许可保留署名；模板封面由模板渲染默认图 img01 的开场画面生成，
  来源即该文件第 01 项。
- 仓库不带任何默认音乐；用户上传的音频只在本机处理，其使用授权由用户自行负责。
- 贡献新模板时，素材必须是自有、公有领域或明确可再分发的许可，
  并按上面方式在模板目录内记录来源与许可证；拿不准授权的不要提交。

## 📄 许可证

代码采用 [MIT](LICENSE) 许可证（© 2026 milier2020）。
第三方库与素材各自遵循其许可证（见上），不随本仓库 MIT 授权。

## 社区与开源协议

- **社区交流**：[LINUX DO](https://linux.do/)
- **开源协议**：[MIT](LICENSE)
