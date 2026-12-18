import {
  clamp01,
  lerp,
  seg,
  easeOutCubic,
  easeInOutCubic,
  drawSlot,
  drawSlotFull,
} from "../../src/renderer.js";

// 模板：问尘缘
// 同一张脸、十个江湖梦境。无默认音乐，用户自行上传音频。
// 每段一个不同的酷炫转场 + 粒子（花瓣/雪/火星/光尘）+ 逐字标题动画。
// render 必须是 t 的纯函数：同一 t 永远画同一帧（粒子用确定性伪随机）。



const REC = { w: 1920, h: 1080 };
const MIN = { w: 1280, h: 720 };

function slot(id, label, group, hint) {
  return { id, label, group, hint, recommended: REC, minimum: MIN };
}

export const wenChenYuan = {
  id: "wen-chen-yuan",
  name: "问尘缘",
  description: "若无向前，何必再相遇；若是情深，又怎会留不住你。",
  audioHint: "建议音乐：古风纯音乐或吟唱类氛围曲（请自行准备有授权的音频）。支持格式：MP3、WAV、OGG、Opus、FLAC。建议使用 Chrome 或 Edge 浏览器，兼容性最佳。",
  cover: "templates/wen-chen-yuan/assets/cover.jpg", // 第 10 张云海图 + 「问尘缘」标题字
  poster: "templates/wen-chen-yuan/assets/cover.jpg",
  author: { name: "muse0202", url: "https://github.com/muse0202" },
  width: 1280,
  height: 720,
  duration: 40,
  fps: 30,
  defaultAudio: null, // 无默认音乐，用户自行上传音频
  slots: [
    slot("img01", "图 1 · 桃花回眸", "开场", "竖片拼合开场 + 花瓣飘落，主体居中偏右"),
    slot("img02", "图 2 · 湖畔撑伞", "江湖", "箭头斜切转场，主体居中"),
    slot("img03", "图 3 · 竹林吹笛", "江湖", "百叶切片拼合，主体居中"),
    slot("img04", "图 4 · 灯火长街", "夜色", "圆形光圈展开 + 火星上升，主体居中"),
    slot("img05", "图 5 · 雪梅红裘", "冬雪", "横向条带交错滑入 + 飘雪，主体居中"),
    slot("img06", "图 6 · 瀑布白衣", "山水", "菱形旋转展开，主体居中"),
    slot("img07", "图 7 · 落日泛舟", "黄昏", "波浪边缘扫过，主体别贴底"),
    slot("img08", "图 8 · 玉兰庭院", "回忆", "马赛克方块翻入，主体居中"),
    slot("img09", "图 9 · 月下莲灯", "月夜", "折扇展开 + 光尘，主体居中"),
    slot("img10", "图 10 · 云海定格", "结尾", "金色光尘 + 白色大字定格（结尾大字可改可隐藏），选最想定格的一张"),
  ],
  texts: [
    { id: "title", label: "标题", default: "问尘缘", maxLength: 12, hideable: true },
    { id: "subtitle", label: "副标题", default: "若无向前，何必再相遇", maxLength: 20, hideable: true },
    { id: "endingTitle", label: "结尾大字", default: "问尘缘", maxLength: 12, hideable: true },
  ],
};

wenChenYuan.slots.forEach((slotDef, i) => {
  slotDef.defaultImage = `templates/wen-chen-yuan/assets/defaults/img${String(i + 1).padStart(2, "0")}.jpg`;
});

// ---------- 转场段 ----------
// 10 段，每段 4 秒，共 40 秒；每段对应一张图（核心 UI 按槽位逐卡挂段控件，
// 段数须与槽位数一致）。
const SEGMENT_BOUNDS = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40];
const SEGMENT_LABELS = ["桃花回眸", "湖畔撑伞", "竹林吹笛", "灯火长街", "雪梅红裘", "瀑布白衣", "落日泛舟", "玉兰庭院", "月下莲灯", "云海定格"];
export const SEGMENTS = SEGMENT_LABELS.map((label, i) => ({
  id: `seg${String(i + 1).padStart(2, "0")}`,
  label,
  origStart: SEGMENT_BOUNDS[i],
  origEnd: SEGMENT_BOUNDS[i + 1],
  defaultDuration: SEGMENT_BOUNDS[i + 1] - SEGMENT_BOUNDS[i],
}));
wenChenYuan.segments = SEGMENTS;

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
wenChenYuan.durationFor = totalDuration;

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
export function mapSegmentTime(t, state) {
  const loc = locateSegment(t, state);
  if (!loc) return 0;
  const s = SEGMENTS[loc.index];
  return s.origStart + loc.progress * (s.origEnd - s.origStart);
}
wenChenYuan.mapTime = mapSegmentTime;

// 每张 4 秒：段首约 1 秒一种专属转场，段内推镜/摇移 + 粒子 + 光扫。
const SLOT_SECONDS = 4;
const TRANS_SECONDS = 1.0;
// 每段粒子：颜色 / 方向（1 下落 -1 上升）/ 形状
const PARTICLES = [
  { color: "255,183,197", dir: 1, shape: "petal" },
  { color: "190,220,255", dir: 1, shape: "dot" },
  { color: "190,242,160", dir: 1, shape: "petal" },
  { color: "255,176,92", dir: -1, shape: "dot" },
  { color: "255,255,255", dir: 1, shape: "dot" },
  { color: "255,230,180", dir: -1, shape: "dot" },
  { color: "255,190,110", dir: -1, shape: "dot" },
  { color: "255,205,220", dir: 1, shape: "petal" },
  { color: "200,225,255", dir: -1, shape: "dot" },
  { color: "255,214,140", dir: -1, shape: "dot" },
];
const TINTS = ["255,150,170", "120,170,255", "110,220,140", "255,120,60", "170,200,255", "255,205,120", "255,140,70", "120,220,205", "110,150,255", "255,170,90"];

const easeOutBack = (p) => { const c = 1.70158; const q = clamp01(p) - 1; return 1 + (c + 1) * q * q * q + c * q * q; };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const mod = (a, n) => ((a % n) + n) % n;

// 带推镜/摇移地画一张图（progress 为段内 0..1，extraZoom 为转场冲击缩放）
function drawMotion(ctx, state, index, W, H, progress, extraZoom = 0, alpha = 1, rotate = 0) {
  const pushIn = index % 2 === 0;
  const zoom = lerp(pushIn ? 1.035 : 1.105, pushIn ? 1.105 : 1.04, easeInOutCubic(clamp01(progress))) + extraZoom;
  const panX = lerp(index % 3 === 0 ? -0.012 : 0.012, index % 3 === 0 ? 0.012 : -0.012, clamp01(progress)) * W;
  const panY = lerp(0.006, -0.007, clamp01(progress)) * H;
  const w = W * zoom;
  const h = H * zoom;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (rotate) { ctx.translate(W / 2, H / 2); ctx.rotate(rotate); ctx.translate(-W / 2, -H / 2); }
  drawSlot(ctx, wenChenYuan, state, index, (W - w) / 2 + panX, (H - h) / 2 + panY, w, h);
  ctx.restore();
}

// ---------- 十种转场：p 为段首进度 0..1 ----------
function drawTransition(ctx, state, index, W, H, p, progress) {
  const punch = (1 - easeOutCubic(p)) * 0.032;
  const cur = (alpha = 1, rotate = 0) => drawMotion(ctx, state, index, W, H, progress, punch, alpha, rotate);
  if (p >= 1) { cur(); return; }
  const e = easeInOutCubic(p);
  // 柔边底:新图先整幅淡入垫底,形状转场再叠上去,硬切边不再把脸切成两半,
  // 条带/方块的缝隙里也是新图而不是上一张的残块。
  if (index !== 9) cur(0.46 * e);

  if (index === 0) {
    // 1 竖片拼合：5 条竖片上下交错展开
    const n = 5, sw = W / n;
    for (let i = 0; i < n; i++) {
      const r = easeOutCubic(seg(p, i * 0.09, i * 0.09 + 0.6));
      if (r <= 0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * sw, i % 2 ? H * (1 - r) : 0, sw + 1, H * r);
      ctx.clip(); cur(); ctx.restore();
      ctx.fillStyle = `rgba(255,215,170,${(0.28 * (1 - r)).toFixed(3)})`;
      ctx.fillRect(i * sw + sw - 2, 0, 2, H);
    }
  } else if (index === 1) {
    // 2 箭头斜切：45° 箭头边缘冲入
    const tip = lerp(-H * 0.6, W + H * 0.6, e);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(tip - H / 2, 0); ctx.lineTo(tip, H / 2);
    ctx.lineTo(tip - H / 2, H); ctx.lineTo(0, H); ctx.closePath();
    ctx.clip(); cur(); ctx.restore();
    ctx.save();
    ctx.strokeStyle = "rgba(255,240,220,0.55)";
    ctx.lineWidth = Math.max(2, H * 0.004);
    ctx.shadowColor = "rgba(160,210,255,0.55)"; ctx.shadowBlur = H * 0.045;
    ctx.beginPath();
    ctx.moveTo(tip - H / 2, 0); ctx.lineTo(tip, H / 2); ctx.lineTo(tip - H / 2, H);
    ctx.stroke(); ctx.restore();
  } else if (index === 2) {
    // 3 百叶切片：12 条竖切片错位拼合
    const n = 12, sw = W / n;
    for (let i = 0; i < n; i++) {
      const r = easeOutCubic(seg(p, (i % 4) * 0.07 + Math.floor(i / 4) * 0.05, 0.55 + (i % 4) * 0.07));
      if (r <= 0) continue;
      ctx.save();
      ctx.beginPath(); ctx.rect(i * sw, 0, sw + 1, H); ctx.clip();
      ctx.translate((1 - r) * sw * 0.38 * (i % 2 ? 1 : -1), (1 - r) * H * 0.018 * (i % 2 ? -1 : 1));
      cur(0.35 + 0.65 * r); ctx.restore();
    }
  } else if (index === 3) {
    // 4 光圈展开：圆形虹膜 + 发光环
    const cx = W * 0.6, cy = H * 0.42;
    const R = e * Math.hypot(W, H) * 0.72;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.1, R), 0, Math.PI * 2); ctx.clip();
    cur(); ctx.restore();
    ctx.save();
    ctx.strokeStyle = `rgba(255,190,110,${(0.5 * (1 - p)).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, H * 0.006);
    ctx.shadowColor = "rgba(255,150,60,0.95)"; ctx.shadowBlur = H * 0.045;
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.1, R), 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  } else if (index === 4) {
    // 5 条带交错：6 条横带左右交错滑入
    const n = 6, sh = H / n;
    for (let i = 0; i < n; i++) {
      const r = easeOutCubic(seg(p, i * 0.07, i * 0.07 + 0.62));
      if (r <= 0) continue;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, i * sh, W, sh + 1); ctx.clip();
      ctx.translate((1 - r) * W * 0.055 * (i % 2 ? 1 : -1), 0);
      cur(0.45 + 0.55 * r); ctx.restore();
    }
  } else if (index === 5) {
    // 6 菱形旋转展开 + 画面轻微回正
    const R = e * Math.hypot(W, H) * 0.62;
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.rotate((1 - e) * 0.22);
    ctx.beginPath();
    ctx.moveTo(0, -R); ctx.lineTo(R, 0); ctx.lineTo(0, R); ctx.lineTo(-R, 0); ctx.closePath();
    ctx.clip();
    ctx.rotate(-(1 - e) * 0.22); ctx.translate(-W / 2, -H / 2);
    cur(1, (1 - e) * -0.014);
    ctx.restore();
  } else if (index === 6) {
    // 7 波浪扫过：正弦边缘从左扫到右
    const edge = lerp(-W * 0.15, W * 1.15, e);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(0, 0);
    for (let y = 0; y <= H; y += H / 24) {
      ctx.lineTo(edge + Math.sin(y / H * Math.PI * 3 + p * 9) * W * 0.035, y);
    }
    ctx.lineTo(0, H); ctx.closePath(); ctx.clip(); cur(); ctx.restore();
    ctx.save();
    ctx.strokeStyle = `rgba(255,205,140,${(0.45 * (1 - p)).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, H * 0.005);
    ctx.shadowColor = "rgba(255,160,70,0.9)"; ctx.shadowBlur = H * 0.035;
    ctx.beginPath();
    for (let y = 0; y <= H; y += H / 24) {
      const x = edge + Math.sin(y / H * Math.PI * 3 + p * 9) * W * 0.035;
      if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke(); ctx.restore();
  } else if (index === 7) {
    // 8 马赛克翻入：8×4 方块由中心向外逐个放大
    const cols = 8, rows = 4, tw = W / cols, th = H / rows;
    for (let rI = 0; rI < rows; rI++) {
      for (let cI = 0; cI < cols; cI++) {
        const dist = Math.hypot(cI - (cols - 1) / 2, (rI - (rows - 1) / 2) * 1.6) / 4.6;
        const r = easeOutBack(seg(p, dist * 0.45, dist * 0.45 + 0.5));
        if (r <= 0) continue;
        const s = 0.9 + 0.1 * Math.min(1, r);
        ctx.save();
        ctx.beginPath();
        ctx.rect(cI * tw + tw * (1 - s) / 2, rI * th + th * (1 - s) / 2, tw * s + 1, th * s + 1);
        ctx.clip(); cur(Math.min(1, 0.35 + 0.65 * r)); ctx.restore();
      }
    }
  } else if (index === 8) {
    // 9 折扇展开：扇面自画面下方中心向两侧打开，扇骨带月光微光
    const cx = W / 2, cy = H * 1.06;
    const radius = Math.hypot(W / 2, cy) * 1.04;
    const maxA = Math.atan2(W * 0.56, cy) + 0.08;
    const openA = maxA * e;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, -Math.PI / 2 - openA, -Math.PI / 2 + openA);
    ctx.closePath(); ctx.clip(); cur(); ctx.restore();
    // 扇骨：随扇面展开逐根露出，临近收尾时淡出，不在脸上留硬线
    ctx.save();
    ctx.lineCap = "round";
    const ribs = 9;
    for (let i = 0; i < ribs; i++) {
      const a = -maxA + (2 * maxA * i) / (ribs - 1);
      if (Math.abs(a) > openA) continue;
      const edge = Math.abs(a) / Math.max(openA, 0.001);
      ctx.strokeStyle = `rgba(205,228,255,${(0.2 * (1 - p) * (0.45 + 0.55 * edge)).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, H * 0.003);
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(a) * radius * 0.16, cy - Math.cos(a) * radius * 0.16);
      ctx.lineTo(cx + Math.sin(a) * radius, cy - Math.cos(a) * radius);
      ctx.stroke();
    }
    // 两侧扇边：展开前沿的月光亮线
    ctx.strokeStyle = `rgba(225,240,255,${(0.55 * (1 - p)).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, H * 0.0045);
    ctx.shadowColor = "rgba(150,195,255,0.9)"; ctx.shadowBlur = H * 0.04;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + s * Math.sin(openA) * radius, cy - Math.cos(openA) * radius);
      ctx.stroke();
    }
    ctx.restore();
    // 月晕：扇面打开时上方泛起一层清冷月光
    const halo = Math.sin(clamp01(p) * Math.PI);
    const g = ctx.createRadialGradient(cx, H * 0.16, 0, cx, H * 0.16, W * 0.55);
    g.addColorStop(0, `rgba(205,228,255,${(halo * 0.2).toFixed(3)})`);
    g.addColorStop(1, "rgba(205,228,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else {
    // 10 结尾：金光闪 + 推镜定格
    cur(easeOutCubic(p));
    const flash = Math.sin(clamp01(p) * Math.PI);
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, W * 0.75);
    g.addColorStop(0, `rgba(255,226,170,${(flash * 0.3).toFixed(3)})`);
    g.addColorStop(1, "rgba(255,180,90,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}

// ---------- 粒子：花瓣 / 雪 / 火星 / 光尘（确定性伪随机，t 的纯函数） ----------
function drawParticles(ctx, t, index, W, H) {
  const cfg = PARTICLES[index];
  const count = 32;
  ctx.save();
  for (let i = 0; i < count; i++) {
    const seed = index * 100 + i;
    const speed = 0.018 + hash(seed + 1) * 0.035; // 每秒走过的画面比例
    const x = mod(hash(seed) + t * (0.006 + hash(seed + 2) * 0.012) + Math.sin(t * 0.9 + i) * 0.008, 1) * W;
    const y = mod(hash(seed + 3) + cfg.dir * t * speed, 1) * H;
    const size = (0.0035 + hash(seed + 4) * 0.008) * H;
    const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.2 + hash(seed + 5)) + i * 1.7));
    ctx.fillStyle = `rgba(${cfg.color},${(0.5 * twinkle).toFixed(3)})`;
    if (cfg.shape === "petal") {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * (0.8 + hash(seed + 6)) + i);
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 1.5, size * 0.75, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.restore();
    } else {
      ctx.shadowColor = `rgba(${cfg.color},0.9)`;
      ctx.shadowBlur = size * 2.4;
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
  ctx.restore();
}

// 对角光扫：每段中段一道柔光斜扫过画面
function drawLightSweep(ctx, local, W, H) {
  const p = seg(local, 1.55, 2.4);
  if (p <= 0 || p >= 1) return;
  const x = lerp(-W * 0.35, W * 1.35, easeInOutCubic(p));
  ctx.save();
  ctx.translate(x, 0); ctx.rotate(0.42);
  const g = ctx.createLinearGradient(-W * 0.16, 0, W * 0.16, 0);
  g.addColorStop(0, "rgba(255,240,210,0)");
  g.addColorStop(0.5, `rgba(255,240,210,${(0.13 * Math.sin(p * Math.PI)).toFixed(3)})`);
  g.addColorStop(1, "rgba(255,240,210,0)");
  ctx.fillStyle = g;
  ctx.fillRect(-W * 0.16, -H, W * 0.32, H * 3);
  ctx.restore();
}

function drawGrade(ctx, index, W, H) {
  // 色调罩 + 暗角
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, `rgba(${TINTS[index]},0.10)`);
  g.addColorStop(0.55, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(10,6,24,0.22)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.72);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.3)");
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// 电影黑边：转场时收紧，段内缓缓打开
function drawLetterbox(ctx, local, W, H) {
  const bar = H * 0.042; // 恒定高度:段与段之间黑边不再跳动
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, bar);
  ctx.fillRect(0, H - bar, W, bar);
}

// 大标题：逐字弹入 + 字距展开 + 金色渐变 + 副标题淡入（开场与结尾）
function drawTitle(ctx, local, index, state, W, H) {
  const isIntro = index === 0;
  if (!isIntro && index !== 9) return;
  const title = isIntro
    ? (state.texts.titleHidden ? "" : state.texts.title || "")
    : (state.texts.endingTitleHidden ? "" : state.texts.endingTitle ?? "问尘缘");
  const subtitle = state.texts.subtitleHidden ? "" : state.texts.subtitle || "";
  if (!title && !subtitle) return;
  const inP = seg(local, isIntro ? 0.4 : 0.6, isIntro ? 1.5 : 1.75);
  const outA = isIntro ? 1 - seg(local, 3.1, 3.8) : 1 - seg(local, 3.7, 4);
  if (inP <= 0 || outA <= 0) return;
  ctx.save();
  ctx.globalAlpha = outA;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (title) {
    const chars = [...title];
    const size = H * 0.17;
    const spacing = size * lerp(0.92, 1.28, easeOutCubic(inP));
    const totalW = spacing * (chars.length - 1);
    ctx.font = `900 ${Math.round(size)}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    chars.forEach((ch, i) => {
      const r = easeOutBack(seg(inP, i * 0.16, i * 0.16 + 0.55));
      if (r <= 0) return;
      ctx.save();
      ctx.globalAlpha = outA * clamp01(r);
      ctx.translate(W / 2 - totalW / 2 + i * spacing, H * 0.44 + (1 - r) * H * 0.09);
      ctx.scale(0.6 + 0.4 * r, 0.6 + 0.4 * r);
      const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
      if (isIntro) {
        g.addColorStop(0, "#fff7e0");
        g.addColorStop(0.55, "#ffd98a");
        g.addColorStop(1, "#e8934a");
      } else {
        // 结尾大字:白色
        g.addColorStop(0, "#ffffff");
        g.addColorStop(1, "#f3ead9");
      }
      ctx.shadowColor = isIntro ? "rgba(255,170,70,0.75)" : "rgba(0,0,0,0.65)";
      ctx.shadowBlur = H * 0.045;
      ctx.fillStyle = g;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    // 标题下金线展开
    const lineP = easeOutCubic(seg(inP, 0.35, 0.95));
    const lw = (totalW + size * 1.5) * lineP;
    const lg = ctx.createLinearGradient(W / 2 - lw / 2, 0, W / 2 + lw / 2, 0);
    lg.addColorStop(0, "rgba(255,205,130,0)");
    lg.addColorStop(0.5, "rgba(255,205,130,0.95)");
    lg.addColorStop(1, "rgba(255,205,130,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(W / 2 - lw / 2, H * 0.44 + size * 0.72, lw, Math.max(2, H * 0.004));
  }
  if (subtitle) {
    const sP = seg(inP, 0.45, 1);
    ctx.save();
    ctx.globalAlpha = outA * sP;
    ctx.font = `${Math.round(H * 0.034)}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    ctx.shadowColor = "rgba(0,0,0,0.7)"; ctx.shadowBlur = H * 0.014;
    ctx.fillStyle = "rgba(255,246,230,0.96)";
    const spaced = [...subtitle].join("  ");
    ctx.fillText(spaced, W / 2, H * 0.44 + H * 0.185 + (1 - easeOutCubic(sP)) * H * 0.03);
    ctx.restore();
  }
  ctx.restore();
}

export function renderWenChenYuan(ctx, t, state, W, H) {
  const disabled = segmentDisabled(state);
  const loc = locateSegment(t, state);
  if (!loc) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const index = loc.index;
  const progress = loc.progress;
  const local = progress * SLOT_SECONDS;
  const time = index * SLOT_SECONDS + local;
  // 上一个启用段（转场底图）；没有则黑底
  const prev = loc.prevIndex ?? -1; // 按播放顺序的上一启用段

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const p = clamp01(local / TRANS_SECONDS);
  if (p < 1 && prev >= 0) {
    drawMotion(ctx, state, prev, W, H, 1, easeInOutCubic(p) * 0.018);
    ctx.fillStyle = `rgba(0,0,0,${(easeInOutCubic(p) * 0.2).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawTransition(ctx, state, index, W, H, p, progress);
  drawGrade(ctx, index, W, H);
  drawParticles(ctx, time, index, W, H);
  drawLightSweep(ctx, local, W, H);
  drawLetterbox(ctx, local, W, H);
  drawTitle(ctx, local, index, state, W, H);
}

wenChenYuan.render = renderWenChenYuan;
