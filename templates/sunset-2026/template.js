// 模板一：2026 · 不负热爱
// 时间线拆解见同目录 README.md。新增模板照 docs/TEMPLATE_GUIDE.md 在 templates/<id>/ 建目录，
// 再到 templates/registry.js 注册即可，UI 与导出层不需要改。

import {
  clamp01,
  lerp,
  seg,
  easeOutCubic,
  easeInOutCubic,
  drawSlot,
  drawSlotFull,
} from "../../src/renderer.js";

const REC = { w: 1920, h: 1080 }; // 建议尺寸
const MIN = { w: 1280, h: 720 }; // 最低尺寸（等于导出画幅）

function slot(id, label, group, hint) {
  return { id, label, group, hint, recommended: REC, minimum: MIN };
}

export const sunset2026 = {
  id: "sunset-2026",
  name: "2026 · 不负热爱",
  description: "19 张落日照片，剪成一支会发光的短片。",
  audioHint: "建议音乐：《落日公路》这类落日公路氛围曲（请自行准备有授权的音频）。支持格式：MP3、WAV、OGG、Opus、FLAC。建议使用 Chrome 或 Edge 浏览器，兼容性最佳。",
  cover: "templates/sunset-2026/assets/cover.jpg",
  poster: "templates/sunset-2026/assets/poster.jpg", // 首帧预览图（未播放时显示）
  author: { name: "milier2020", url: "https://github.com/milier2020" },
  width: 1280,
  height: 720,
  duration: 33.67, // 各转场默认时长之和（原片 23.25s × 1.45 放慢，逐段取整到 0.01s）
  fps: 30,
  defaultAudio: null, // 公开版不带默认音乐，用户可上传自己的音频
  slots: [
    slot("img01", "图 1 · 开场主图", "开场四分屏", "同一张图切成 4 条竖片再拼回全幅，主体放中间，四个大字会压在画面中部"),
    slot("img02", "图 2 · 箭头转场 1", "箭头转场", "箭头从左向右扫过，主体居中偏左更早露出"),
    slot("img03", "图 3 · 箭头转场 2", "箭头转场", "主体居中偏左"),
    slot("img04", "图 4 · 箭头转场 3", "箭头转场", "主体居中偏左"),
    slot("img05", "图 5 · 箭头转场 4", "箭头转场", "主体居中偏左"),
    slot("img06", "图 6 · 箭头转场 5", "箭头转场", "主体居中偏左"),
    slot("img07", "图 7 · 箭头转场 6", "箭头转场", "主体居中偏左"),
    slot("img08", "图 8 · 箭头转场 7", "箭头转场", "这一张最后会停成全幅，主体居中"),
    slot("img09", "图 9 · 卷页转场 1", "卷页转场", "从左卷入，主体居中"),
    slot("img10", "图 10 · 卷页转场 2", "卷页转场", "主体居中"),
    slot("img11", "图 11 · 卷页转场 3", "卷页转场", "主体居中"),
    slot("img12", "图 12 · 卷页转场 4", "卷页转场", "这一张最后会停成全幅，主体居中"),
    slot("img13", "图 13 · 竖向百叶 1", "竖向百叶", "4 条竖片依次展开，横向构图、主体别只挤在一侧"),
    slot("img14", "图 14 · 竖向百叶 2", "竖向百叶", "横向构图，主体居中"),
    slot("img15", "图 15 · 结尾全幅 1", "结尾全幅", "全幅停留约 0.9 秒，底部有小字，主体别贴底"),
    slot("img16", "图 16 · 结尾全幅 2", "结尾全幅", "主体别贴底"),
    slot("img17", "图 17 · 结尾全幅 3", "结尾全幅", "主体别贴底"),
    slot("img18", "图 18 · 结尾全幅 4", "结尾全幅", "主体别贴底"),
    slot("img19", "图 19 · 结尾全幅 5", "结尾全幅", "最后一张停留到结尾，选最想定格的一张"),
  ],
  texts: [
    { id: "digits", label: "开场数字（4 位）", default: "2026", maxLength: 4 },
    { id: "chars", label: "四个大字", default: "不负热爱", maxLength: 4 },
    { id: "topLine", label: "顶部红字", default: "THROUGH THE MOUNTAIN", maxLength: 32, hideable: true },
    { id: "bottomLine", label: "底部小字", default: "ALL GREYS SHOPPING SHARING", maxLength: 40, hideable: true },
  ],
};

sunset2026.slots.forEach((slotDef, i) => {
  slotDef.defaultImage = `templates/sunset-2026/assets/defaults/img${String(i + 1).padStart(2, "0")}.jpg`;
});

// 时间线关键点（秒，2026-12-09 逐帧复核量测，见同目录 README.md）
const T = {
  bandTop: 0.28, // 开场横带上沿（占 H）
  bandBottom: 0.72,
  dropStart: -0.2, // 竖片掉入横带：首条启动，间隔 0.43
  dropGap: 0.43,
  expandStart: 1.79, // 竖片展开全高+白闪：首条启动，间隔 0.42
  expandGap: 0.42,
  chevronStart: 3.62, // 箭头边缘首条启动，间隔 0.92
  curveStart: 10.83, // 卷页首张启动，间隔 0.92，方向交替
  curveEach: 0.92,
  blindsStarts: [14.42, 16.28], // 两张竖片闪入的启动时刻，条间隔 0.46
  finaleCuts: [18.21, 19.08, 20.0, 20.92, 21.83],
};

// ---------- 可自定义的转场段时长 ----------
// 原片时间线分段边界（秒）：开场 / 箭头×7 / 卷页×4 / 百叶×2 / 结尾×5。
// 默认时长 = 原片段长 × 1.45（与此前整体放慢一致），用户改段长后，
// 渲染按段线性映射回原片时间，总时长随之变化。
const SEGMENT_BOUNDS = [
  0, 3.62, // 开场四分屏
  4.54, 5.46, 6.38, 7.3, 8.22, 9.14, 10.83, // 箭头转场 1–7（末段到卷页启动）
  11.75, 12.67, 13.59, 14.42, // 卷页转场 1–4
  16.28, 18.21, // 竖向百叶 1–2
  19.08, 20.0, 20.92, 21.83, 23.25, // 结尾全幅 1–5
];
const SEGMENT_LABELS = [
  "开场四分屏",
  ...Array.from({ length: 7 }, (_, i) => `箭头转场 ${i + 1}`),
  ...Array.from({ length: 4 }, (_, i) => `卷页转场 ${i + 1}`),
  "竖向百叶 1", "竖向百叶 2",
  ...Array.from({ length: 5 }, (_, i) => `结尾全幅 ${i + 1}`),
];
export const SEGMENTS = SEGMENT_LABELS.map((label, i) => ({
  id: `seg${String(i + 1).padStart(2, "0")}`,
  label,
  origStart: SEGMENT_BOUNDS[i],
  origEnd: SEGMENT_BOUNDS[i + 1],
  defaultDuration: Math.round((SEGMENT_BOUNDS[i + 1] - SEGMENT_BOUNDS[i]) * 145) / 100,
}));
sunset2026.segments = SEGMENTS;

export function segmentDurations(state) {
  const given = state?.segmentDurations || [];
  return SEGMENTS.map((seg, i) => {
    const v = Number(given[i]);
    return Number.isFinite(v) && v > 0 ? Math.max(0.1, v) : seg.defaultDuration;
  });
}
// 禁用 = 整段场景从视频中删除：时长不计入总时长，相邻启用段直接衔接。
// 时长输入值仍保留，重新启用即恢复该场景及原时长。
export function segmentDisabled(state) {
  const given = state?.segmentDisabled || [];
  return SEGMENTS.map((_, i) => !!given[i]);
}

// 播放顺序：state.segmentOrder 是段下标的排列（拖动排序），缺省/非法时回退默认顺序；
// 未列出的段按默认顺序补在后面，保证每段恰好出现一次。
export function segmentOrder(state) {
  const given = Array.isArray(state?.segmentOrder) ? state.segmentOrder : [];
  const seen = new Set(); const order = [];
  for (const v of given) {
    const i = Number(v);
    if (Number.isInteger(i) && i >= 0 && i < SEGMENTS.length && !seen.has(i)) { seen.add(i); order.push(i); }
  }
  SEGMENTS.forEach((_, i) => { if (!seen.has(i)) order.push(i); });
  return order;
}
export function totalDuration(state) {
  const disabled = segmentDisabled(state);
  return segmentDurations(state).reduce((a, b, i) => a + (disabled[i] ? 0 : b), 0);
}
sunset2026.durationFor = totalDuration;

// 自定义时间 t 落在哪个启用段（禁用段不占时间）；全部禁用时返回 null
export function locateSegment(t, state) {
  const durations = segmentDurations(state);
  const disabled = segmentDisabled(state);
  const active = segmentOrder(state).filter((i) => !disabled[i]);
  if (!active.length) return null;
  const total = totalDuration(state);
  const clamped = Math.min(Math.max(t, 0), total);
  let acc = 0;
  for (let pos = 0; pos < active.length; pos++) {
    const i = active[pos];
    const d = durations[i];
    if (clamped < acc + d || i === active[active.length - 1]) {
      return { index: i, prevIndex: pos > 0 ? active[pos - 1] : -1, start: acc, duration: d, progress: Math.min(1, Math.max(0, (clamped - acc) / d)) };
    }
    acc += d;
  }
  return null;
}

// 自定义时间 t → 原片时间：启用段逐段线性映射，禁用段的原片区间被整段跳过
export function mapSegmentTime(t, state) {
  const loc = locateSegment(t, state);
  if (!loc) return 0;
  const seg = SEGMENTS[loc.index];
  return seg.origStart + loc.progress * (seg.origEnd - seg.origStart);
}
sunset2026.mapTime = mapSegmentTime;

// 白闪强度：p 在 0..1 内先升后降
const flash = (p) => Math.sin(clamp01(p) * Math.PI);

// ---------- 开场：竖片掉入横带 → 逐条展开白闪换字 ----------
function drawIntro(ctx, t, state, W, H) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const stripW = W / 4;
  const bandY = H * T.bandTop;
  const bandH = H * (T.bandBottom - T.bandTop);
  const digits = (state.texts.digits || "2026").padEnd(4, " ");
  const chars = (state.texts.chars || "不负热爱").padEnd(4, " ");

  for (let i = 0; i < 4; i++) {
    const drop = easeInOutCubic(seg(t, T.dropStart + i * T.dropGap, T.dropStart + i * T.dropGap + 0.42));
    if (drop <= 0) continue;
    const expandP = seg(t, T.expandStart + i * T.expandGap, T.expandStart + i * T.expandGap + 0.5);
    const expand = easeOutCubic(seg(t, T.expandStart + i * T.expandGap, T.expandStart + i * T.expandGap + 0.22));
    // 展开前停在横带，展开后占满全高；掉入阶段整条从上方落下
    const top = lerp(bandY, 0, expand) - (1 - drop) * (bandY + bandH);
    const height = lerp(bandH, H, expand);
    const x = i * stripW;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, top, stripW, height);
    ctx.clip();
    // 图片内容静止对齐全幅，竖片只是揭示窗口（掉入时窗口下移、内容随窗口）
    ctx.translate(0, top - lerp(bandY, 0, expand));
    drawSlotFull(ctx, sunset2026, state, 0, W, H, 1.0);
    ctx.restore();

    // 展开白闪
    if (expandP > 0 && expandP < 1) {
      ctx.fillStyle = `rgba(255,255,255,${(flash(expandP) * 0.88).toFixed(3)})`;
      ctx.fillRect(x, top, stripW, height);
    }
    // 黑色分隔线
    ctx.fillStyle = "#000";
    ctx.fillRect(x + stripW - 1.5, top, 3, height);

    // 数字/大字：展开开始即换字，位置固定在画面中部
    const ch = expandP > 0.05 ? chars[i] : digits[i];
    ctx.save();
    ctx.translate(x + stripW / 2, H / 2 - (1 - drop) * (bandY + bandH));
    ctx.font = `900 ${Math.round(H * 0.18)}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillText(ch, 4, 5);
    ctx.fillStyle = "#fff";
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  }

  // 顶部红字：两行宽体斜体，量测 bbox x=484–796, y=65–121（720p）
  if (state.texts.topLineHidden) return;
  ctx.save();
  ctx.fillStyle = "#d40000";
  ctx.textAlign = "center";
  ctx.translate(W / 2, 0);
  ctx.transform(1.28, 0, -0.18, 1, 0, 0); // 拉宽 + 斜切，近似原片字体
  ctx.font = `italic 900 ${Math.round(H * 0.04)}px "Arial Black", system-ui, sans-serif`;
  const words = (state.texts.topLine || "").split(" ");
  const mid = Math.ceil(words.length / 2);
  ctx.fillText(words.slice(0, mid).join(" "), 0, H * 0.128);
  if (words.length > 1) ctx.fillText(words.slice(mid).join(" "), 0, H * 0.168);
  ctx.restore();
}

// ---------- 箭头带：45° 边缘先冲入后匀速右移，内容静止 ----------
function chevronTipX(age, W, H) {
  // 量测：启动后约 0.45s 冲到画面中部，随后约 0.28W/s 匀速右移，边缘间距约 360px
  const burst = W * 0.64 * easeOutCubic(clamp01(age / 0.45));
  const drift = W * 0.28 * Math.max(0, age - 0.45);
  return burst + drift;
}

function chevronPath(ctx, tipX, H) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(tipX - H / 2, 0);
  ctx.lineTo(tipX, H / 2);
  ctx.lineTo(tipX - H / 2, H);
  ctx.lineTo(0, H);
  ctx.closePath();
}

function drawChevrons(ctx, t, state, W, H, disabled) {
  for (let k = 1; k <= 7; k++) {
    if (disabled[k]) continue; // 已删除的场景不画，后一张直接盖在前一启用场景上
    const start = T.chevronStart + (k - 1) * 0.92;
    const age = t - start;
    if (age < 0) break;
    const tipX = chevronTipX(age, W, H);
    ctx.save();
    chevronPath(ctx, tipX, H);
    ctx.clip();
    drawSlotFull(ctx, sunset2026, state, k, W, H, 1.0);
    ctx.restore();
    if (tipX > 0 && tipX - H / 2 < W) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = Math.max(1.5, H * 0.003);
      ctx.beginPath();
      ctx.moveTo(tipX - H / 2, 0);
      ctx.lineTo(tipX, H / 2);
      ctx.lineTo(tipX - H / 2, H);
      ctx.stroke();
      ctx.restore();
    }
  }
}

// ---------- 交替卷页：圆形弧边卷入（对照原片 10.85–14.35s 逐帧） ----------
// 原片特征：边界是圆弧（非浅抛物线），先快速冲入约半幅、随后明显放缓爬行，
// 下一张启动时上一张尚未完全覆盖；弧边外侧有柔和投影、内侧有亮边+渐暗。
function curlRadius(age, W, isLast) {
  // 一张卷完（完全覆盖）才轮到下一张：半径在本段时长内冲满，
  // 不再拖长爬行与下一张对向动画重叠
  const burst = 0.85 * Math.sqrt(clamp01(age / (age + 0.09)));
  const finish = 0.95 * easeInOutCubic(seg(age, 0.30, 0.75));
  return W * (burst + finish);
}

function drawCurl(ctx, t, state, W, H, index, start, fromLeft, isLast) {
  const age = t - start;
  if (age < 0) return;
  const R = curlRadius(age, W, isLast);
  // 圆心移到左下/右上角外侧，弧边沿对角线斜向推进（约 35°）：
  // 奇数张从左下向右上卷，偶数张从右上向左下卷
  const cx = fromLeft ? -0.12 * W : 1.12 * W;
  const cy = fromLeft ? 1.12 * H : -0.12 * H;
  const tilt = -0.38;
  const arcPath = (r) => ctx.ellipse(cx, cy, r, r * 0.86, tilt, 0, Math.PI * 2);
  // 弧边外侧投影（落在旧图上）
  ctx.save();
  ctx.beginPath();
  arcPath(R);
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = H * 0.045;
  ctx.fillStyle = "rgba(0,0,0,0.001)";
  ctx.fill();
  ctx.restore();
  // 圆形裁剪揭示新图（内容静止对齐全幅）
  ctx.save();
  ctx.beginPath();
  arcPath(R);
  ctx.clip();
  drawSlotFull(ctx, sunset2026, state, index, W, H, 1.0);
  // 内侧渐暗：靠弧边一带压暗，模拟卷起的纸面 shading
  const g = ctx.createRadialGradient(cx, cy, Math.max(0, R - W * 0.30), cx, cy, R);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.75, "rgba(0,0,0,0.10)");
  g.addColorStop(1, "rgba(0,0,0,0.34)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  // 弧边亮线
  ctx.save();
  ctx.beginPath();
  arcPath(Math.max(0, R - 1));
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = Math.max(1.5, H * 0.003);
  ctx.stroke();
  ctx.restore();
}

function drawCurves(ctx, t, state, W, H, disabled, current) {
  drawBaseBefore(ctx, state, W, H, disabled, 8); // 卷页组之前最后一个启用场景打底
  for (let k = 0; k < 4; k++) {
    if (8 + k > current || disabled[8 + k]) continue;
    const start = T.curveStart + k * T.curveEach;
    if (t < start) break;
    drawCurl(ctx, t, state, W, H, 8 + k, start, k % 2 === 0, k === 3);
  }
}

// ---------- 竖片闪入：逐条自上而下揭示 + 白闪，旧图渐暗 ----------
function drawBlindsImage(ctx, t, state, W, H, index, start) {
  const stripW = W / 4;
  for (let i = 0; i < 4; i++) {
    const s = start + i * 0.46;
    const reveal = easeOutCubic(seg(t, s, s + 0.12));
    if (reveal <= 0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(i * stripW, 0, stripW, H * reveal);
    ctx.clip();
    drawSlotFull(ctx, sunset2026, state, index, W, H, 1.0);
    ctx.restore();
    const fp = seg(t, s, s + 0.24);
    if (fp > 0 && fp < 1) {
      ctx.fillStyle = `rgba(255,255,255,${(Math.pow(1 - fp, 1.4) * 0.94).toFixed(3)})`;
      ctx.fillRect(i * stripW, 0, stripW, H * reveal);
    }
    ctx.fillStyle = "#000";
    ctx.fillRect(i * stripW + stripW - 1.5, 0, 3, H);
  }
}

function drawBlinds(ctx, t, state, W, H, disabled, current) {
  drawBaseBefore(ctx, state, W, H, disabled, 12); // 百叶组之前最后一个启用场景打底
  if (!disabled[12]) {
    // 旧图随闪入进度变暗
    const dark1 = clamp01((t - T.blindsStarts[0]) / 1.9) * 0.45;
    ctx.fillStyle = `rgba(0,0,0,${dark1.toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    drawBlindsImage(ctx, t, state, W, H, 12, T.blindsStarts[0]);
  }
  if (current >= 13 && !disabled[13]) {
    const dark2 = clamp01((t - T.blindsStarts[1]) / 1.9) * 0.45;
    // 第二张闪入时，未揭示区域是第一张图变暗（近似：整幅压暗后重画已揭示条）
    ctx.fillStyle = `rgba(0,0,0,${dark2.toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    drawBlindsImage(ctx, t, state, W, H, 13, T.blindsStarts[1]);
  }
}

// ---------- 结尾全幅：切点叠化 + 缓慢推近下移 ----------
function drawFinale(ctx, t, state, W, H, disabled, current, playPrev = -2) {
  const idx = current - 14;
  const local = t - T.finaleCuts[idx];
  const drawOne = (slotIndex, age, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    const zoom = lerp(1.09, 1.03, clamp01(age / 0.92));
    const dy = -H * 0.015 * clamp01(age / 0.92);
    const w = W * zoom;
    const h = H * zoom;
    drawSlot(ctx, sunset2026, state, slotIndex, (W - w) / 2, (H - h) / 2 + dy, w, h);
    ctx.restore();
  };
  // 叠化底图 = 当前段之前最后一个启用场景（被删场景不出现）
  let prev = playPrev;
  if (prev === -2) { prev = -1; for (let i = current - 1; i >= 0; i--) if (!disabled[i]) { prev = i; break; } }
  if (prev < 0) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }
  else if (prev === 0) drawIntro(ctx, T.chevronStart, state, W, H);
  else if (prev >= 14) drawOne(prev, local + 0.92, 1);
  else drawSlotFull(ctx, sunset2026, state, prev, W, H, 1.0);
  drawOne(current, local, seg(local, 0, 0.22));
}

// ---------- 底部小字：约 0.75s 淡入，随开场展开下移至最终位置 ----------
function drawBottomLine(ctx, t, state, W, H) {
  if (state.texts.bottomLineHidden) return;
  const alpha = seg(t, 0.6, 1.2);
  if (alpha <= 0) return;
  const settle = easeOutCubic(seg(t, T.expandStart, 3.5));
  const baseY = lerp(H * 0.82, H * 0.937, settle);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.font = `italic 800 ${Math.round(H * 0.028)}px system-ui, sans-serif`;
  ctx.fillText(state.texts.bottomLine || "", W / 2 + 2, baseY + 2);
  ctx.fillStyle = "#fff";
  ctx.fillText(state.texts.bottomLine || "", W / 2, baseY);
  ctx.font = `italic ${Math.round(H * 0.0155)}px Georgia, "Times New Roman", serif`;
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  const lines = [
    "How you live your life is your business. Just remember: our hearts and our bodies are given to",
    "us only once. Before you know it, your heart is worn out, as your body does; there comes a point",
    "when no one looks at it, much less wants to come near it.",
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, baseY + H * 0.024 * (i + 1)));
  ctx.restore();
}

// 某段之前最后一个启用场景的结束画面（转场底图）；前面全被删则黑底
function drawBaseBefore(ctx, state, W, H, disabled, beforeIndex) {
  for (let i = beforeIndex - 1; i >= 0; i--) {
    if (disabled[i]) continue;
    if (i === 0) drawIntro(ctx, T.chevronStart, state, W, H);
    else drawSlotFull(ctx, sunset2026, state, i, W, H, 1.0);
    return;
  }
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
}

// ---------- 模板渲染入口：t 的纯函数 ----------
export function renderSunset2026(ctx, t, state, W, H) {
  const disabled = segmentDisabled(state);
  const loc = locateSegment(t, state);
  if (!loc) { // 全部禁用（UI 会拦住至少保留一段，这里兜底黑画面）
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const time = Math.min(Math.max(mapSegmentTime(t, state), 0), 23.25);
  const current = loc.index;
  if (current === 0) {
    drawIntro(ctx, time, state, W, H);
  } else if (current <= 7) {
    drawBaseBefore(ctx, state, W, H, disabled, 1);
    drawChevrons(ctx, time, state, W, H, disabled);
  } else if (current <= 11) {
    drawCurves(ctx, time, state, W, H, disabled, current);
  } else if (current <= 13) {
    drawBlinds(ctx, time, state, W, H, disabled, current);
  } else {
    drawFinale(ctx, time, state, W, H, disabled, current, loc.prevIndex ?? -1);
  }
  drawBottomLine(ctx, time, state, W, H);
}

sunset2026.render = renderSunset2026;
