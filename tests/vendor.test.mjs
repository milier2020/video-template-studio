// vendor 库与示例模板冒烟：node tests/vendor.test.mjs
import assert from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const gsap = require("../vendor/gsap/gsap.min.js").gsap;
assert.equal(typeof gsap.to, "function", "GSAP 可加载且有 to()");
assert.equal(typeof gsap.timeline, "function", "GSAP 有 timeline()");
// 确定性用法：手动 seek 时间线，同一进度永远同一值（导出逐帧靠这个）
const obj = { x: 0 };
const tl = gsap.timeline({ paused: true }).to(obj, { x: 100, duration: 2, ease: "none" });
tl.seek(1);
assert.equal(obj.x, 50, "GSAP 时间线 seek(1) 应为中间值");
tl.seek(0.5);
assert.equal(obj.x, 25, "GSAP 时间线可回退 seek");
console.log("ok vendor GSAP 3.15.1 加载与确定性 seek");

const THREE = await import("../vendor/three/three.module.min.js");
assert.equal(typeof THREE.WebGLRenderer, "function", "Three.js 可加载且有 WebGLRenderer");
assert.equal(typeof THREE.Scene, "function", "Three.js 有 Scene");
console.log("ok vendor Three.js 0.160.0 加载");

// 示例模板：接口完整且 render 可在假 ctx 上跑通（无图走占位画面）
const { exampleTemplate } = await import("../templates/_example/template.js");
assert.ok(exampleTemplate.id && exampleTemplate.slots.length === 2);
const grad = { addColorStop() {} };
const ctx = new Proxy({}, {
  get: (o, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : () => {}),
  set: () => true,
});
exampleTemplate.render(ctx, 3, { images: {}, texts: { title: "示例标题" } }, 1280, 720);
console.log("ok templates/_example 示例模板接口与 render");
console.log("全部 vendor 冒烟通过");
