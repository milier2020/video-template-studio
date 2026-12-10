// 模板：问尘缘
// 10 张画面，每张 4 秒，共 40 秒；无默认音乐，用户自行上传音频。
// 时间线拆解见同目录 README.md。新增模板照 docs/TEMPLATE_GUIDE.md。
// render 必须是 t 的纯函数：同一 t 永远画同一帧。

import {
  clamp01,
  lerp,
  seg,
  easeOutCubic,
  easeInOutCubic,
  drawSlotFull,
} from "../../src/renderer.js";

const REC = { w: 1920, h: 1080 };
const MIN = { w: 1280, h: 720 };
const TOTAL_SECONDS = 40;
const SLOT_SECONDS = 4;
const FADE_SECONDS = 1;

function slot(id, label, group, hint) {
  return { id, label, group, hint, recommended: REC, minimum: MIN };
}

export const reunion60s = {
  id: "reunion-60s",
  name: "问尘缘",
  description: "若无向前，何必再相遇；若是情深，又怎会留不住你。",
  cover: "templates/reunion-60s/assets/cover.jpg",
  author: { name: "muse0202", url: "https://github.com/muse0202" },
  width: 1280,
  height: 720,
  duration: TOTAL_SECONDS,
  fps: 30,
  defaultAudio: null,
  slots: [
    slot("img01", "图 1 · 开场主图", "开场", "两人并肩走在夕阳路上，主体放中间"),
    slot("img02", "图 2 · 车站黄昏", "启程", "站台与列车，主体居中"),
    slot("img03", "图 3 · 雨夜街头", "雨夜", "湿路面反光，主体别贴底"),
    slot("img04", "图 4 · 旧信件", "回忆", "信件平铺，主体居中"),
    slot("img05", "图 5 · 田野路", "同行", "两人走在田野路，主体居中"),
    slot("img06", "图 6 · 田野剪影", "黄昏", "剪影走在田野，主体居中"),
    slot("img07", "图 7 · 海边剪影", "海边", "海边剪影，主体居中"),
    slot("img08", "图 8 · 雨夜霓虹", "夜色", "霓虹倒影，主体居中"),
    slot("img09", "图 9 · 雨夜雨伞", "雨夜", "雨夜行人带伞，主体居中"),
    slot("img10", "图 10 · 旧照片", "结尾", "最后一张停留到结尾，选最想定格的一张"),
  ],
  texts: [
    { id: "title", label: "标题", default: "问尘缘", maxLength: 12, hideable: true },
    { id: "subtitle", label: "副标题", default: "若无向前，何必再相遇", maxLength: 20, hideable: true },
    { id: "ending", label: "结尾大字", default: "问尘缘", maxLength: 12, hideable: true },
  ],
};

reunion60s.slots.forEach((slotDef, i) => {
  slotDef.defaultImage = `templates/reunion-60s/assets/defaults/img${String(i + 1).padStart(2, "0")}.jpg`;
});

// ---------- 转场段 ----------
// 10 段，每段 4 秒，共 40 秒；每段对应一张图（段数须与槽位数一致），
// 段末 1 秒转场到下一张；图 9 的转场是折扇展开，其余为交叉淡化。
const SEGMENT_BOUNDS = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40];
const SEGMENT_LABELS = ["开场", "启程", "雨夜街头", "旧信件", "同行", "黄昏", "海边", "夜色", "雨夜雨伞", "结尾"];
export const SEGMENTS = SEGMENT_LABELS.map((label, i) => ({
  id: `seg${String(i + 1).padStart(2, "0")}`,
  label,
  origStart: SEGMENT_BOUNDS[i],
  origEnd: SEGMENT_BOUNDS[i + 1],
  defaultDuration: SEGMENT_BOUNDS[i + 1] - SEGMENT_BOUNDS[i],
}));
reunion60s.segments = SEGMENTS;

export function segmentDurations(state) {
  const given = state?.segmentDurations || [];
  return SEGMENTS.map((s, i) => {
    const v = Number(given[i]);
    return Number.isFinite(v) && v > 0 ? Math.max(0.1, v) : s.defaultDuration;
  });
}
export function segmentDisabled(state) {
  const given = state?.segmentDisabled || [];
  return SEGMENTS.map((_, i) => !!given[i]);
}
export function totalDuration(state) {
  const disabled = segmentDisabled(state);
  return segmentDurations(state).reduce((a, b, i) => a + (disabled[i] ? 0 : b), 0);
}
reunion60s.durationFor = totalDuration;

export function locateSegment(t, state) {
  const durations = segmentDurations(state);
  const disabled = segmentDisabled(state);
  const active = SEGMENTS.map((_, i) => i).filter((i) => !disabled[i]);
  if (!active.length) return null;
  const total = totalDuration(state);
  const clamped = Math.min(Math.max(t, 0), total);
  let acc = 0;
  for (const i of active) {
    const d = durations[i];
    if (clamped < acc + d || i === active[active.length - 1]) {
      return { index: i, start: acc, duration: d, progress: Math.min(1, Math.max(0, (clamped - acc) / d)) };
    }
    acc += d;
  }
  return null;
}
export function mapSegmentTime(t, state) {
  const loc = locateSegment(t, state);
  if (!loc) return 0;
  const s = SEGMENTS[loc.index];
  return s.origStart + loc.progress * (s.origEnd - s.origStart);
}
reunion60s.mapTime = mapSegmentTime;

function drawTextOverlay(ctx, t, state, W, H) {
  const title = state.texts.titleHidden ? "" : state.texts.title || "";
  const subtitle = state.texts.subtitleHidden ? "" : state.texts.subtitle || "";
  const ending = state.texts.endingHidden ? "" : state.texts.ending || "";
  // 开场 0–4s 淡入标题与副标题，结尾 36–40s 显示结尾大字（可改、可隐藏）。
  const introA = seg(t, 0.5, 1.5) * (1 - seg(t, 3, 4));
  const outroA = seg(t, 36, 37) * (1 - seg(t, 39, 40));
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (introA > 0 && (title || subtitle)) {
    ctx.globalAlpha = introA;
    if (title) {
      ctx.font = `900 ${Math.round(H * 0.11)}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillText(title, W / 2 + 3, H * 0.46 + 3);
      ctx.fillStyle = "#fff";
      ctx.fillText(title, W / 2, H * 0.46);
    }
    if (subtitle) {
      ctx.font = `${Math.round(H * 0.032)}px system-ui, sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillText(subtitle, W / 2, H * 0.46 + H * 0.11);
    }
  }
  if (outroA > 0 && ending) {
    ctx.globalAlpha = outroA;
    ctx.font = `900 ${Math.round(H * 0.13)}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillText(ending, W / 2 + 3, H * 0.5 + 3);
    ctx.fillStyle = "#fff";
    ctx.fillText(ending, W / 2, H * 0.5);
  }
  ctx.restore();
}

function drawVignette(ctx, W, H) {
  const g = ctx.createLinearGradient(0, H * 0.6, 0, H);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// 折扇展开：扇面从画面下方中心向两侧打开，露出下一张图。
// p 为 0..1 的转场进度（纯函数，只依赖 p）。
function drawFanReveal(ctx, p, state, next, W, H) {
  const cx = W / 2;
  const cy = H;
  const radius = Math.hypot(W, H);
  const halfAngle = lerp(0.05, Math.PI * 0.42, easeOutCubic(clamp01(p)));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, radius, -Math.PI / 2 - halfAngle, -Math.PI / 2 + halfAngle);
  ctx.closePath();
  ctx.clip();
  drawSlotFull(ctx, reunion60s, state, next, W, H, 1.0);
  ctx.restore();
  // 扇骨微光：从扇心向外画几条淡金线，随 p 展开。
  ctx.save();
  ctx.globalAlpha = 0.35 * clamp01(p);
  ctx.strokeStyle = "rgba(255, 220, 150, 0.8)";
  ctx.lineWidth = Math.max(1, W * 0.0015);
  for (let k = -2; k <= 2; k += 1) {
    const a = -Math.PI / 2 + (k / 2) * halfAngle;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderReunion60s(ctx, t, state, W, H) {
  const disabled = segmentDisabled(state);
  const loc = locateSegment(t, state);
  if (!loc) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const time = Math.min(Math.max(mapSegmentTime(t, state), 0), TOTAL_SECONDS);
  // 当前槽位：每 4 秒一张
  const index = Math.min(9, Math.floor(time / SLOT_SECONDS));
  const local = time - index * SLOT_SECONDS;
  const zoom = lerp(1.0, 1.08, easeOutCubic(clamp01(local / SLOT_SECONDS)));
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  drawSlotFull(ctx, reunion60s, state, index, W, H, zoom);
  // 段末 1 秒转场到下一张（下一段被禁用时不转场，避免闪出已删除的画面）。
  const next = index + 1;
  const inFade = local >= SLOT_SECONDS - FADE_SECONDS && next <= 9 && !disabled[next];
  if (inFade) {
    const p = easeInOutCubic(seg(local, SLOT_SECONDS - FADE_SECONDS, SLOT_SECONDS));
    if (p > 0) {
      if (next === 8) {
        // 图 9：折扇展开
        drawFanReveal(ctx, p, state, next, W, H);
      } else {
        ctx.save();
        ctx.globalAlpha = p;
        const zoom2 = lerp(1.0, 1.02, p);
        drawSlotFull(ctx, reunion60s, state, next, W, H, zoom2);
        ctx.restore();
      }
    }
  }
  drawVignette(ctx, W, H);
  drawTextOverlay(ctx, time, state, W, H);
}

reunion60s.render = renderReunion60s;
