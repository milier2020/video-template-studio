// 模板数据自检：node tests/template.test.mjs
import assert from "node:assert";
import { templates } from "../templates/registry.js";

for (const tpl of templates) {
  assert.ok(tpl.id && tpl.name, "模板要有 id 和 name");
  assert.ok(tpl.duration > 0 && tpl.width > 0 && tpl.height > 0, "时长与画幅为正数");
  assert.equal(typeof tpl.render, "function", `${tpl.id} 要有 render 函数`);
  assert.ok(tpl.defaultAudio === null || tpl.defaultAudio?.src, `${tpl.id} defaultAudio 应为 null 或带 src`);

  const ids = new Set();
  for (const slot of tpl.slots) {
    assert.ok(!ids.has(slot.id), `槽位 id 重复: ${slot.id}`);
    ids.add(slot.id);
    assert.ok(slot.recommended.w >= slot.minimum.w, `${slot.id} 建议尺寸不小于最低尺寸`);
    assert.ok(slot.label && slot.hint, `${slot.id} 要有名称和构图提示`);
  }
  for (const text of tpl.texts) {
    assert.ok(text.default.length <= text.maxLength, `${text.id} 默认值不超长`);
  }
  console.log(`ok ${tpl.id}: ${tpl.slots.length} 个图片槽位, ${tpl.duration}s, ${tpl.width}x${tpl.height}`);
}
console.log("全部模板自检通过");

// 转场段时长：默认值清单、总时长与时间映射
import { SEGMENTS, segmentDurations, segmentDisabled, totalDuration, mapSegmentTime, locateSegment, renderSunset2026, sunset2026 } from "../templates/sunset-2026/template.js";
import { patchMp4Duration, patchWebmDuration } from "../src/exporter.js";

assert.equal(SEGMENTS.length, 19, "19 个转场段");
const defaults = SEGMENTS.map((s) => s.defaultDuration);
assert.deepEqual(defaults, [5.25, 1.33, 1.33, 1.33, 1.33, 1.33, 1.33, 2.45, 1.33, 1.33, 1.33, 1.2, 2.7, 2.8, 1.26, 1.33, 1.33, 1.32, 2.06]);
assert.ok(Math.abs(totalDuration({}) - 33.67) < 0.001, "默认总时长 33.67s");
assert.ok(Math.abs(totalDuration({ segmentDurations: defaults.map((d) => d * 2) }) - 67.34) < 0.001, "段长翻倍总时长翻倍");
assert.equal(segmentDurations({ segmentDurations: [0, -1, "x"] })[0], 5.25, "非法段长回退默认");
// 映射：段边界对齐原片启动点，单调递增，终点为原片总长
assert.ok(Math.abs(mapSegmentTime(0, {}) - 0) < 1e-9);
assert.ok(Math.abs(mapSegmentTime(5.25, {}) - 3.62) < 1e-9, "开场段末映射到箭头启动");
assert.ok(Math.abs(mapSegmentTime(33.67, {}) - 23.25) < 1e-9, "终点映射到原片结尾");
let prev = -1;
for (let t = 0; t <= 33.67; t += 0.37) { const m = mapSegmentTime(t, {}); assert.ok(m >= prev, "映射单调"); prev = m; }
console.log("ok 转场段时长默认值与映射");

// MP4 时长补齐：构造最小 moov>mvhd/trak>tkhd+mdia>mdhd
{
  const box = (type, body) => {
    const b = new Uint8Array(8 + body.length);
    new DataView(b.buffer).setUint32(0, b.length);
    b.set([...type].map((c) => c.charCodeAt(0)), 4);
    b.set(body, 8);
    return b;
  };
  const mvhd = new Uint8Array(20); new DataView(mvhd.buffer).setUint32(12, 1000); // timescale
  const tkhd = new Uint8Array(24);
  const mdhd = new Uint8Array(20); new DataView(mdhd.buffer).setUint32(12, 90000);
  const trak = box("trak", new Uint8Array([...box("tkhd", tkhd), ...box("mdia", box("mdhd", mdhd))]));
  const mp4 = box("moov", new Uint8Array([...box("mvhd", mvhd), ...trak]));
  const out = patchMp4Duration(mp4, 12.5);
  const dv = new DataView(out.buffer);
  assert.equal(dv.getUint32(8 + 8 + 16), 12500, "mvhd duration 已写入");
  assert.ok(out.some((v) => v !== 0), "tkhd/mdhd 已写入");
  console.log("ok MP4 mvhd/tkhd/mdhd 时长补齐");
}

// WebM 时长补齐：Segment>Info(TimestampScale) 无 Duration 时插入
{
  // EBML 头省略，构造 Segment(unknown size) + Info{TimestampScale=1000000}
  const infoBody = new Uint8Array([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]);
  const info = new Uint8Array([0x15, 0x49, 0xa9, 0x66, 0x80 | infoBody.length, ...infoBody]);
  const seg = new Uint8Array([0x18, 0x53, 0x80, 0x67, 0xff, ...info]);
  const out = patchWebmDuration(seg, 7.5);
  assert.equal(out.length, seg.length + 11, "插入 11 字节 Duration");
  const dv = new DataView(out.buffer, out.byteOffset);
  assert.equal(dv.getFloat64(out.length - 8), 7500, "Duration=7500ms");
  console.log("ok WebM Info Duration 插入");
}

// 禁用转场 = 删除该场景：时长不计入总时长，时间映射跳过该段，相邻段直接衔接
{
  const only = (i) => SEGMENTS.map((_, j) => j === i);
  // 总时长减少被删段的时长（默认时长与自定义时长都不计入）
  assert.ok(Math.abs(totalDuration({ segmentDisabled: only(2) }) - (33.67 - 1.33)) < 0.001, "禁用一段总时长减少该段默认时长");
  assert.ok(Math.abs(totalDuration({ segmentDisabled: only(0) }) - (33.67 - 5.25)) < 0.001, "禁用开场总时长减少 5.25s");
  const custom = defaults.slice(); custom[2] = 10;
  assert.ok(Math.abs(totalDuration({ segmentDurations: custom, segmentDisabled: only(2) }) - (33.67 - 1.33)) < 0.001, "禁用段的自定义时长不计入");
  assert.ok(Math.abs(totalDuration({ segmentDurations: custom }) - (33.67 - 1.33 + 10)) < 0.001, "重新启用恢复场景及原自定义时长");
  assert.equal(totalDuration({ segmentDisabled: SEGMENTS.map(() => true) }), 0, "全部禁用总时长为 0");
  assert.deepEqual(segmentDisabled({ segmentDisabled: [true, 1, 0] }).slice(0, 3), [true, true, false]);
  // 定位与映射跳过禁用段：段 2 被删后，自定义时间 6.58s（段1末）直接进入段 3
  const st = { segmentDisabled: only(2) };
  assert.equal(locateSegment(6.58, st).index, 3, "禁用段不占时间，下一段提前衔接");
  assert.ok(Math.abs(mapSegmentTime(6.58, st) - SEGMENTS[3].origStart) < 1e-9, "映射跳过被删段原片区间");
  assert.ok(mapSegmentTime(6.57, st) < SEGMENTS[1].origEnd, "衔接点前仍在前一段");
  assert.equal(locateSegment(0, { segmentDisabled: SEGMENTS.map(() => true) }), null);

  // 渲染状态：被删场景的图片不出现，相邻场景直接衔接
  const drawnAt = (t, state) => {
    const drawn = [];
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get: (_, k) => {
        if (k === "drawImage") return (img) => drawn.push(img.id);
        if (k === "createLinearGradient" || k === "createRadialGradient") return () => grad;
        return () => {};
      },
      set: () => true,
    });
    const images = Object.fromEntries(sunset2026.slots.map((slot) => [slot.id, { id: slot.id, naturalWidth: 1920, naturalHeight: 1080 }]));
    const texts = Object.fromEntries(sunset2026.texts.map((f) => [f.id, f.default]));
    renderSunset2026(ctx, t, { images, texts, ...state }, 1280, 720);
    return drawn;
  };
  let drawn = drawnAt(6.58, st); // 段3 开始：底图应为段1的图2，转入图4，图3 已删除
  assert.ok(drawn.includes("img02") && drawn.includes("img04") && !drawn.includes("img03"), `删除箭头2后图4直接盖图2: ${drawn}`);
  drawn = drawnAt(0, { segmentDisabled: only(0) }); // 开场被删：直接从箭头1开始，无图1
  assert.ok(drawn.includes("img02") && !drawn.includes("img01"), `删除开场后无图1: ${drawn}`);
  const finale2Start = defaults.slice(0, 14).reduce((a, b) => a + b, 0); // 结尾1被删时结尾2的起始时刻
  drawn = drawnAt(finale2Start, { segmentDisabled: only(14) });
  assert.ok(drawn.includes("img14") && drawn.includes("img16") && !drawn.includes("img15"), `删除结尾1后图16直接叠化图14: ${drawn}`);
  drawn = drawnAt(0, { segmentDisabled: SEGMENTS.map(() => true) });
  assert.equal(drawn.length, 0, "全部禁用只画黑画面");
  console.log("ok 禁用转场删除场景：总时长/映射/渲染衔接");
}

// 帧调度：rAF 停摆（页面后台）时定时器推进；两路只触发一次；cancel 后不触发
{
  const { createFrameScheduler } = await import("../src/frame-scheduler.js");
  const fakeEnv = () => {
    const env = { rafCb: null, timerCb: null, rafCancelled: false, timerCleared: false };
    env.requestAnimationFrame = (cb) => { env.rafCb = cb; return 1; };
    env.cancelAnimationFrame = () => { env.rafCancelled = true; };
    env.setTimeout = (cb) => { env.timerCb = cb; return 2; };
    env.clearTimeout = () => { env.timerCleared = true; };
    return env;
  };
  // 后台：rAF 永不触发，定时器到点推进，且只执行一次
  let env = fakeEnv();
  let calls = 0;
  createFrameScheduler(env)(() => calls++);
  env.timerCb();
  env.rafCb(); // 迟到的 rAF 不得重复执行
  assert.equal(calls, 1, "rAF 停摆时定时器推进且只执行一次");
  assert.ok(env.rafCancelled, "定时器先到时取消 rAF");
  // 前台：rAF 先到，定时器被清掉
  env = fakeEnv(); calls = 0;
  createFrameScheduler(env)(() => calls++);
  env.rafCb();
  env.timerCb();
  assert.equal(calls, 1, "rAF 先到时只执行一次");
  assert.ok(env.timerCleared, "rAF 先到时清掉定时器");
  // cancel 后两路都不执行
  env = fakeEnv(); calls = 0;
  const cancel = createFrameScheduler(env)(() => calls++);
  cancel();
  env.rafCb(); env.timerCb();
  assert.equal(calls, 0, "cancel 后不执行");
  // 无 rAF 环境（纯定时器）也能推进
  env = fakeEnv(); calls = 0;
  createFrameScheduler({ ...env, requestAnimationFrame: null, cancelAnimationFrame: null })(() => calls++);
  env.timerCb();
  assert.equal(calls, 1, "无 rAF 时定时器推进");
  console.log("ok 帧调度：后台推进/单次触发/cancel");
}

console.log("全部附加测试通过");
