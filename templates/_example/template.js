// 最小示例模板（未注册，不会出现在模板列表里）
// 复制本目录为 templates/<your-id>/，按 docs/TEMPLATE_GUIDE.md 改 id/槽位/渲染，
// 再到 templates/registry.js 注册。封面暂时借用 sunset-2026 的文件占位，
// 正式模板必须换成自己目录 assets/ 下的资源。
import { seg, easeInOutCubic, drawSlotFull } from "../../src/renderer.js";

export const exampleTemplate = {
  id: "example",
  name: "示例模板",
  description: "两张图交叉淡入淡出的最小骨架，演示模板接口。",
  cover: "templates/sunset-2026/assets/cover.jpg", // 占位：换成 templates/<your-id>/assets/cover.jpg
  author: { name: "你的 GitHub 用户名", url: "https://github.com/你的用户名" }, // 作者 GitHub 主页；可留占位，PR 合并后维护者补齐，也可自己改好
  width: 1280,
  height: 720,
  duration: 6, // 秒；带 segments 时还要实现 durationFor，见规范
  fps: 30,
  defaultAudio: null, // 可选：无默认音乐；也可填 { src, name }（须可合法再分发）
  slots: [
    {
      id: "img01", label: "图 1 · 开场", group: "示例", hint: "主体居中",
      recommended: { w: 1920, h: 1080 }, minimum: { w: 1280, h: 720 },
      // defaultImage: "templates/example/assets/defaults/img01.jpg", // 可选：默认图
    },
    {
      id: "img02", label: "图 2 · 结尾", group: "示例", hint: "主体居中",
      recommended: { w: 1920, h: 1080 }, minimum: { w: 1280, h: 720 },
    },
  ],
  texts: [
    { id: "title", label: "标题", default: "示例标题", maxLength: 12 },
  ],
  // render 必须是 t 的纯函数：同一 t 永远画出同一帧（预览拖动/导出逐帧都靠它）。
  render(ctx, t, state, W, H) {
    drawSlotFull(ctx, exampleTemplate, state, 0, W, H);
    const p = easeInOutCubic(seg(t, 2.5, 3.5)); // 2.5–3.5s 交叉淡化到图 2
    if (p > 0) {
      ctx.save();
      ctx.globalAlpha = p;
      drawSlotFull(ctx, exampleTemplate, state, 1, W, H);
      ctx.restore();
    }
    ctx.fillStyle = "#fff";
    ctx.font = `600 ${Math.round(H * 0.06)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(state.texts.title || "", W / 2, H * 0.88);
  },
};
