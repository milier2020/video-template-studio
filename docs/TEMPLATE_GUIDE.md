# 模板开发规范

面向开发者与 AI Agent：照本文一步步做，即可为视频合成工具新增一个模板。
接口与当前代码（`src/app.js` 消费方式）严格一致；参考实现：
完整版 [templates/sunset-2026/template.js](../templates/sunset-2026/template.js)、
最小骨架 [templates/_example/template.js](../templates/_example/template.js)。

## 1. 目录约定

每个模板一个独立目录，代码与资源自包含：

```
templates/<your-id>/
  template.js        模板数据 + 渲染函数（必需）
  README.md          模板说明：时间线/槽位/素材来源（必需）
  assets/
    cover.jpg        模板卡片封面（建议 16:9）
    defaults/        默认图（可选）：img01.jpg … 与 CREDITS.md 来源记录
    audio/           默认音频（可选；无默认音乐时 defaultAudio 填 null）
```

- `<your-id>` 用小写 kebab-case，如 `sunset-2026`，与模板对象的 `id` 一致。
- 资源路径一律写**仓库根相对路径**：`templates/<your-id>/assets/cover.jpg`
  （页面在仓库根，相对路径从根解析，不要写 `./assets/...`）。
- 核心代码在 `src/`，新模板**不要改** `src/` 与 `index.html`，
  只新增自己的目录并在 `templates/registry.js` 注册（第 6 节）。

## 2. 模板对象接口

`template.js` 导出一个模板对象（命名导出或默认导出均可，注册时对应 import）：

| 字段 | 类型 | 必需 | 说明 |
| --- | --- | --- | --- |
| `id` | string | ✓ | 唯一 id，与目录名一致 |
| `name` | string | ✓ | 模板卡片标题 |
| `description` | string | ✓ | 一句话说明（卡片副标题） |
| `cover` | string | ✓ | 封面图仓库根相对路径 |
| `author` | `{ name, url }` | 可选 | 作者名与 GitHub 主页链接，显示在模板卡片下；留占位或不填时，PR 合并后维护者补齐（名=提交者用户名，链接=其 GitHub 主页），自己写好的不覆盖 |
| `width` / `height` | number | ✓ | 模板画幅（预览画布尺寸），如 1280×720 |
| `duration` | number | ✓ | 默认总时长（秒）；带 `segments` 时应等于各段 `defaultDuration` 之和 |
| `fps` | number | — | 帧率标注（当前仅展示/记录用途） |
| `defaultAudio` | `{src, name}` 或 `null` | ✓ | 默认音频路径与显示名；无默认音乐填 `null` |
| `slots` | Slot[] | ✓ | 图片槽位，见第 3 节 |
| `texts` | TextField[] | ✓ | 可编辑文字，见第 4 节（可为空数组） |
| `segments` | Segment[] | — | 转场段（可自定义时长/禁用），见第 5 节 |
| `durationFor(state)` | function | 带 segments 时 ✓ | 按段时长/禁用算总时长 |
| `render(ctx, t, state, W, H)` | function | ✓ | 渲染函数，见第 7 节 |

## 3. 图片槽位 slots

UI 按槽位自动生成导入卡片（逐张/批量导入、替换进度、建议尺寸提示）：

```js
{
  id: "img01",                    // 唯一，state.images 的键
  label: "图 1 · 开场主图",        // 卡片标题
  group: "开场四分屏",             // 分组名，同组卡片归在一起
  hint: "主体放中间",              // 构图提示
  recommended: { w: 1920, h: 1080 },  // 建议尺寸
  minimum: { w: 1280, h: 720 },       // 最低尺寸
  defaultImage: "templates/<your-id>/assets/defaults/img01.jpg", // 可选默认图
}
```

- 未导入且无 `defaultImage` 时，渲染层用占位画面（`drawSlot` 自动处理），
  保证一打开就有完整预览。
- 图片按 cover 方式居中裁切填充画幅，非同比例图片会被裁边，`hint` 里要提醒构图。

## 4. 可编辑文字 texts

```js
{ id: "title", label: "标题", default: "示例标题", maxLength: 12, hideable: true }
```

- `hideable: true` 时 UI 多一个显示/隐藏开关，隐藏后 `state.texts[id]` 为空字符串，
  渲染时判空跳过。
- `default` 长度不得超过 `maxLength`（自检会验）。

## 5. 转场段 segments（可选）

想让用户逐段改时长、或禁用某场景时提供。UI 自动生成「转场时长与开关」面板：
每段一个秒数输入（0.3–30s，步进 0.1）+ 启用开关。

```js
segments: [
  { id: "seg01", label: "开场", defaultDuration: 3.0 },
  { id: "seg02", label: "转场 1", defaultDuration: 1.33 },
],
durationFor(state) { /* 见下 */ }
```

语义（核心层已定，模板必须遵守）：

- `state.segmentDurations[i]` 是用户改后的段时长（数组与 segments 同序）；
  `state.segmentDisabled[i]` 为 true 表示**该场景整段从视频中删除**：
  时长不计入总时长，相邻启用段直接衔接，重新启用恢复原时长。
- `durationFor({segmentDurations, segmentDisabled})` 返回当前总时长；
  核心用它算进度条最大值、音频截断点与导出时长。
- `render` 收到的 `t` 是**删除禁用段之后**的时间轴。推荐做法（sunset-2026 同款）：
  模板内部维护原始时间线，把 `t` 按启用段逐段线性映射回原始时间再渲染，
  禁用段的原始区间被整段跳过。可直接参考其 `locateSegment/mapSegmentTime/totalDuration`
  实现改造成自己的段边界。
- `state.segmentOrder` 是段下标的播放顺序排列（UI 拖动场景列表调整，缺省为默认顺序）；
  `locateSegment` 须按此顺序遍历启用段，段时长/禁用跟随段本身，转场底图取播放顺序的上一启用段。
- 不提供 `segments` 时总时长固定为 `duration`，UI 不显示段面板与场景顺序列表。

## 6. 注册

在 `templates/registry.js` 加一行 import 并把模板加入数组：

```js
import { myTemplate } from "./my-template/template.js";
export const templates = [sunset2026, myTemplate];
```

完成。UI、预览、导出层无需改动。

## 7. 渲染函数 render

```js
render(ctx, t, state, W, H)
```

- `ctx`：2D 上下文；`t`：当前时间（秒，0..总时长）；`W/H`：画布像素尺寸
  （预览为模板画幅，导出时可能是 1920×1080，**所有坐标按 W/H 比例计算，不要写死像素**）。
- `state.images`：`{slotId: HTMLImageElement}`（只含已导入/已加载默认图的槽位）；
  `state.texts`：`{textId: string}`；
  `state.segmentDurations / state.segmentDisabled`：见第 5 节。
- **纯函数红线**：同一 `t` 永远画同一帧。预览拖动、逐帧导出、重播都靠它。
  禁止依赖 `performance.now()`、随机数、或靠 rAF 逐帧累积的状态。
- 通用工具在 `src/renderer.js`，从模板目录这样 import：

```js
import { clamp01, lerp, seg, easeOutCubic, easeInOutCubic,
         drawCover, drawSlot, drawSlotFull } from "../../src/renderer.js";
```

  - `seg(t, start, end)`：t 在区间内的 0..1 进度；配缓动函数做转场。
  - `drawSlot(ctx, template, state, index, x, y, w, h)`：画槽位图（无图自动占位）。
  - `drawSlotFull(ctx, template, state, index, W, H, zoom=1)`：全幅画槽位，可选推镜缩放。

## 8. 动画与 3D 库（vendor/）

仓库本地打包了成熟库，离线可用（版本与许可证见 [vendor/README.md](../vendor/README.md)）：

- **GSAP 3.15.1**：`index.html` 已全局引入，模板里直接用 `window.gsap`
  （仅核心，插件未打包）。许可证：自 2025-04-30 起免费含商用与原 Club 插件，
  但属 GreenSock 专有标准许可证、非 OSI 开源，仓库 MIT 不覆盖它；
  不得用于与 Webflow 竞争的无代码可视化动画工具，勿移除其许可证声明
  （见 `vendor/gsap/LICENSE.md`）。
  ⚠️ 导出兼容：不要用 GSAP 自己实时播放动画（rAF 驱动、与导出逐帧脱节）。
  正确用法是建 `paused: true` 的时间线，在 render 里按 t 手动 seek：

  ```js
  const obj = { x: 0 };
  const tl = window.gsap.timeline({ paused: true })
    .to(obj, { x: 1, duration: 2, ease: "power2.out" });
  // render 内：tl.seek(t); 然后用 obj.x 画这一帧 —— 同一 t 永远同一值
  ```

- **Three.js 0.160.0**：ES module 按需 import：

  ```js
  import * as THREE from "../../vendor/three/three.module.min.js";
  ```

  ⚠️ 导出兼容：离屏建 `WebGLRenderer`（自己的 canvas），render 时按 t 设置
  相机/物体姿态（纯函数），`renderer.render(scene, camera)` 后把其 canvas
  `drawImage` 到主 ctx。不要用 `requestAnimationFrame` 循环驱动场景状态；
  渲染器尺寸随 W/H 设置，导出 1080p 时同步放大。
- 新引第三方库：本地打包进 `vendor/<name>/`，记录版本与许可证，不依赖 CDN。

## 9. 资源与版权

- 默认图/封面/音频必须是**可合法再分发**的素材（CC0/CC BY/公有领域/自有版权等），
  在 `assets/defaults/CREDITS.md` 或模板 README 里逐项记录来源链接与许可证；
  CC BY / CC BY-SA 必须保留署名信息。
- 不要提交无授权的商业音乐、影视截图、他人照片。默认音频同理。
- 资源体积克制：默认图建议裁切到建议尺寸、JPEG 质量适中；音频用 MP3。
- 现有模板 sunset-2026 不带默认音乐（已删除，避免版权风险），用户自行上传。

## 10. 最小示例骨架

复制 [templates/_example/](../templates/_example/template.js) 起步（两图交叉淡化 + 标题，
未注册）。核心结构：

```js
import { seg, easeInOutCubic, drawSlotFull } from "../../src/renderer.js";

export const myTemplate = {
  id: "my-template",
  name: "我的模板",
  description: "一句话说明",
  cover: "templates/my-template/assets/cover.jpg",
  author: { name: "你的 GitHub 用户名", url: "https://github.com/你的用户名" },
  width: 1280, height: 720, duration: 6, fps: 30,
  defaultAudio: null, // 或 { src: "templates/my-template/assets/audio/default.mp3", name: "默认音乐" }
  slots: [ /* 见第 3 节 */ ],
  texts: [ { id: "title", label: "标题", default: "标题", maxLength: 12 } ],
  render(ctx, t, state, W, H) {
    drawSlotFull(ctx, myTemplate, state, 0, W, H);
    const p = easeInOutCubic(seg(t, 2.5, 3.5));
    if (p > 0) {
      ctx.save(); ctx.globalAlpha = p;
      drawSlotFull(ctx, myTemplate, state, 1, W, H);
      ctx.restore();
    }
  },
};
```

## 11. 测试与验收清单

提交前逐项确认：

- [ ] `node tests/template.test.mjs` 与 `node tests/vendor.test.mjs` 全部通过
      （自检会验每个已注册模板的 id/画幅/时长/render/defaultAudio/槽位/文字约束）
- [ ] `./start.sh`（或 start.command / start.bat）启动，页面加载无 404、无控制台错误
- [ ] 模板卡片封面、名称、槽位数、时长显示正确；点选后槽位/文字/段面板正确生成
- [ ] 不导入任何图片时占位预览完整；导入图片后逐张替换、批量导入顺序正确
- [ ] 预览播放/暂停/拖动进度条画面正确；拖动到任意 t 画面与播放到该 t 一致（纯函数）
- [ ] 带 segments 时：改段时长总时长联动；禁用一段场景被整段删除、总时长减少该段时长
- [ ] 音频：无默认音乐时静音预览/导出无音轨正常；上传音频后截断/循环/静音补齐符合预期
- [ ] 导出 720p 与 1080p 各一次：文件能播、总时长元数据正确、画面与预览一致
- [ ] 素材来源/许可证已记录在模板目录内；无无授权素材
- [ ] 只改了自己的模板目录 + `templates/registry.js` 注册行（改核心另行说明）
