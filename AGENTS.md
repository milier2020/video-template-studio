# AGENTS.md — 给 AI Agent 的快速入口

视频合成工具：选模板 → 导入图片 → 上传音频（可选）→ 预览 → 浏览器本地导出成片。
纯静态站点（原生 ES module + Canvas + WebCodecs/MediaRecorder），无构建步骤、无框架、零运行时依赖。
本项目是开源项目（MIT，见 LICENSE），欢迎贡献模板与公共代码；提交内容会被公开再分发，版权要求见红线。
把本文件连同仓库发给任何 Muse / AI Agent，即可快速开始工作。

## 先读什么

1. 本文件（地图、命令、红线）
2. 做新模板：[docs/TEMPLATE_GUIDE.md](docs/TEMPLATE_GUIDE.md)（接口规范 + 骨架 + 验收清单）
3. 参考实现：[templates/sunset-2026/template.js](templates/sunset-2026/template.js)（完整模板）、
   [templates/_example/template.js](templates/_example/template.js)（最小骨架，未注册）

## 项目地图

```
index.html                  页面骨架（顶栏/模板条/预览导出/设置面板）
src/                        核心代码（与具体模板无关，改动需谨慎）
  app.js                    UI 逻辑：模板选择、槽位导入、音频/文字、段时长与开关、预览、导出入口
  renderer.js               通用渲染工具：clamp01/lerp/seg/缓动、drawCover/drawSlot/drawSlotFull、占位画面
  exporter.js               本地导出：WebCodecs 离线逐帧（MP4/WebM）优先，不支持回退 MediaRecorder 实时录制（页面提示勿操作浏览器）
  frame-scheduler.js        帧调度：rAF 与定时器竞速，页面切后台进度不冻结
  styles/app.css            全部样式
templates/
  registry.js               模板注册表：import 各模板并加入 templates 数组（新模板只改这里 + 自己的目录）
  sunset-2026/              模板一「2026 · 不负热爱」
    template.js             模板数据 + 时间线渲染（render 纯函数）
    README.md               该模板的时间线拆解与规格
    assets/                 封面 cover.jpg、默认图 defaults/（含 CREDITS.md）
  _example/template.js      最小示例模板（未注册，复制它起步）
vendor/                     本地打包的第三方库（离线可用，勿改库文件本身）
  gsap/                     GSAP 3.15.1，全局 window.gsap（index.html 已引入；专有标准许可证、免费含商用、非开源，见 gsap/LICENSE.md）
  three/                    Three.js 0.160.0，ES module 按需 import
docs/TEMPLATE_GUIDE.md      模板开发规范
tests/                      node 直接跑的自检（无测试框架）
serve.go                    预览服务器（go:embed 嵌入 index.html/src/templates/vendor，单文件双击启动）
tools/serve.py              零依赖预览服务器（自动选端口、开浏览器）
start.bat / start.command / start.sh   Windows / macOS / Linux 一键启动
```

## 常用命令

```bash
./start.sh                  # 一键启动预览（macOS 双击 start.command，Windows 双击 start.bat）
python3 tools/serve.py --no-browser --port 8000   # 手动起服务
node tests/template.test.mjs   # 模板数据/段时长/导出元数据自检
node tests/vendor.test.mjs     # GSAP/Three 加载与示例模板冒烟
```

注意：ES module 需要 http 协议，不能用 `file://` 直接打开 index.html。

## 红线（不要破坏）

- **render 必须是 t 的纯函数**：`render(ctx, t, state, W, H)` 同一 t 永远画同一帧。
  预览拖动、逐帧导出、重播都靠它。禁止在 render 里依赖实时时钟、随机数、
  或只靠 rAF 累积的状态（动画库用法见规范「动画与 3D 库」一节）。
- **核心与模板分离**：新模板默认只加 `templates/<id>/` 目录 + `templates/registry.js` 一行；
  也可以提交公共部分代码（`src/` 公用脚本、样式、`index.html`、工具脚本等），但须与模板改动分开提交、
  说明影响范围，维护者会重点审核公共部分。
- **资源自包含**：模板的封面/默认图/默认音频（如有）放自己目录 `assets/`，路径写仓库根相对路径
  （如 `templates/<id>/assets/cover.jpg`）。
- **不提交有版权的媒体内容**：开源仓库会公开再分发，禁止提交无授权的音乐、图片、视频、字体等媒体素材，
  包括从参考视频/平台提取的帧与音频、截取的片段（哪怕只有几秒、不商用）。只允许自有、公有领域或
  明确可再分发许可（如 CC BY / CC BY-SA）的素材，并附来源/许可记录（见规范「资源与版权」）；
  拿不准授权的一律不提交，用程序化占位或让用户自行上传代替。
- **vendor 只增不改**：不修改 `vendor/` 里的库文件；升级版本要同步 `vendor/README.md` 并跑冒烟测试。
- **现有功能不回退**：段时长自定义、禁用段即删除场景、导出时长元数据、1080p/720p、
  音频截断/循环/音量、进度条后台不冻结——改动后跑全部测试并实际打开页面验证。
- **UI 数值规范**（better-ui / better-motion）：同心圆角（外圆角 = 内圆角 + padding + 边框）、
  按压 scale 0.96 / 150ms、入场错峰 100ms、hover 只在 `@media (hover: hover)`、
  动效受 `prefers-reduced-motion` 门控。改样式时保持这些数值。

## 提交规范

- 细化提交：一个逻辑改动一个 commit，信息用 `type(scope): 中文说明`
  （如 `feat(template): 新增 xxx 模板`、`fix(export): …`、`docs: …`、`refactor: …`）。
- 提交前跑 `node tests/template.test.mjs && node tests/vendor.test.mjs`，并启动预览实测关键路径
  （页面加载无 404、预览播放、导出入口可用）。
- 新模板 `author` 可留占位：PR 合并后由维护者补齐（名=提交者用户名，
  链接=其 GitHub 主页；可用 tools/fill-template-author.py），
  直接提交推送 main，不再开第二个 PR；贡献者自己写好的不覆盖。
- 新模板 PR 以自己的 `templates/<id>/` 目录与 `templates/registry.js` 注册行为主；
  允许同时提交公用脚本、样式等公共代码，但请拆成独立 commit 并在 PR 说明里单独列出，
  维护者重点审核公共部分（兼容性、现有功能不回退、UI 数值规范）。
