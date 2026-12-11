import { clamp01, lerp, seg, easeOutCubic, easeInOutCubic, drawSlot, drawSlotFull } from "../../src/renderer.js";

// 模板：旅行日记 My Travel Diary
// 黑底几何窗（菱形/X框/九宫格/拱窗/斜切条带/拍立得）拼合旅行照片，结尾雪顶鎏金。
// 无默认音乐。render 为 t 的纯函数。

const REC = { w: 1920, h: 1080 };
const MIN = { w: 1280, h: 720 };
function slot(id, label, group, hint) {
  return { id, label, group, hint, recommended: REC, minimum: MIN,
    defaultImage: `templates/travel-diary/assets/defaults/${id}.jpg` };
}

export const travelDiary = {
  id: "travel-diary",
  name: "旅行日记",
  description: "几何窗拼合雪山云海，写一页 My travel diary。",
  cover: "templates/travel-diary/assets/cover.jpg",
  poster: "templates/travel-diary/assets/cover.jpg",
  author: { name: "milier2020", url: "https://github.com/milier2020" },
  width: 1280, height: 720, duration: 32, fps: 30,
  defaultAudio: null,
  slots: [
    slot("img01", "图 1 · 开场公路", "开场", "菱形小窗展开后斜切拼合，主体居中"),
    slot("img02", "图 2 · 云海", "云海", "X 形对角线框展开，云海占满画面"),
    slot("img03", "图 3 · 日照金山", "雪山", "快闪推镜，山峰居中"),
    slot("img04", "图 4 · 湖边城堡", "拼图", "九宫格逐格拼合，主体居中"),
    slot("img05", "图 5 · 雪原公路", "拼图", "九宫格切换，公路横贯画面"),
    slot("img06", "图 6 · 湖面雪山", "湖山", "拱形竖窗拼合，倒影完整"),
    slot("img07", "图 7 · 云海航拍", "云海", "斜切条带扫过"),
    slot("img08", "图 8 · 风车云海", "云海", "横条拼合，风车居中"),
    slot("img09", "图 9 · 雪山湖公路", "拼图", "矩形框拼合"),
    slot("img10", "图 10 · 落日剪影", "黄昏", "斜切三联，剪影居中"),
    slot("img11", "图 11 · 雪地木屋", "夜色", "夜景全幅 + 拍立得拼贴"),
    slot("img12", "图 12 · 雪顶鎏金", "结尾", "结尾大特写，选最震撼的雪峰"),
  ],
  texts: [
    { id: "title", label: "主标题", default: "My travel diary", maxLength: 24, hideable: true },
    { id: "cloudLine", label: "云海句", default: "一城浮云海 万境入情欢", maxLength: 24, hideable: true },
    { id: "year", label: "年份", default: "2026", maxLength: 8, hideable: true },
    { id: "travel", label: "TRAVEL 字", default: "TRAVEL", maxLength: 16, hideable: true },
    { id: "produce", label: "制作字", default: "PRODUCE BY EDITING", maxLength: 28, hideable: true },
    { id: "ending", label: "结尾大字", default: "雪顶鎏金", maxLength: 12, hideable: true },
  ],
};

const BOUNDS = [0, 2.45, 6, 8, 11, 14, 17, 19.5, 22, 25, 27, 29.5, 32];
const LABELS = ["菱形开场", "X框云海", "日照金山", "九宫格城堡", "九宫格公路", "拱形竖窗",
  "斜切云海", "横条风车", "矩形框拼合", "斜切三联", "木屋拍立得", "雪顶鎏金"];
export const SEGMENTS = LABELS.map((label, i) => ({
  id: `seg${String(i + 1).padStart(2, "0")}`, label,
  origStart: BOUNDS[i], origEnd: BOUNDS[i + 1],
  defaultDuration: BOUNDS[i + 1] - BOUNDS[i],
}));
travelDiary.segments = SEGMENTS;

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
travelDiary.durationFor = totalDuration;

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
      return { index: i, start: acc, duration: d, progress: clamp01((clamped - acc) / d) };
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
travelDiary.mapTime = mapSegmentTime;

// ---------- 绘制工具 ----------
function black(ctx, W, H) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }
function clipDraw(ctx, pathFn, drawFn) {
  ctx.save(); ctx.beginPath(); pathFn(); ctx.clip(); drawFn(); ctx.restore();
}
function poly(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
function text(ctx, str, x, y, size, color = "#fff", font = "Georgia, 'Times New Roman', serif", alpha = 1, spacing = 0) {
  if (!str) return;
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.font = `600 ${size}px ${font}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = size * 0.12;
  if (spacing && "letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillStyle = color; ctx.fillText(str, x, y);
  ctx.restore();
}
const SERIF_CN = "'Noto Serif SC','Songti SC',serif";

travelDiary.render = function render(ctx, t, state, W, H) {
  const loc = locateSegment(t, state);
  if (!loc) { black(ctx, W, H); return; }
  const i = loc.index, p = loc.progress;
  const texts = state.texts || {};
  black(ctx, W, H);
  const full = (idx, zoom = 1) => drawSlotFull(ctx, travelDiary, state, idx, W, H, zoom);

  if (i === 0) {
    // 6 个菱形逐个出现 → 逆时针旋转展开成斜条 → 回正竖条拼合 + 标题
    const n = 6;
    for (let k = 0; k < n; k++) {
      const cx = W * (k + 0.5) / n, cy = H * 0.5, halfW = W / n / 2;
      const pop = easeOutCubic(clamp01(p / 0.3 * n - k * 0.6));
      if (pop <= 0) continue;
      const rot = easeInOutCubic(clamp01((p - 0.32) / 0.33));
      const straight = easeInOutCubic(clamp01((p - 0.7) / 0.2));
      const slant = W * 0.045 * rot * (1 - straight);
      const dHW = halfW * pop, dHH = H * 0.19 * pop; // 菱形半宽/半高
      const pHH = H * 0.56; // 斜条半高
      // 顶点从菱形插值到平行四边形（逆时针：顶边左移、底边右移）
      const mix = (a, b) => lerp(a, b, rot);
      const pts = [
        [mix(cx, cx - halfW - slant), mix(cy - dHH, cy - pHH)],
        [mix(cx + dHW, cx + halfW - slant), mix(cy, cy - pHH)],
        [mix(cx, cx + halfW + slant), mix(cy + dHH, cy + pHH)],
        [mix(cx - dHW, cx - halfW + slant), mix(cy, cy + pHH)],
      ];
      clipDraw(ctx, () => poly(ctx, pts), () => full(0, 1.04));
      if (rot > 0.6) {
        ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - halfW - slant, 0); ctx.lineTo(cx - halfW + slant, H);
        ctx.stroke();
      }
    }
    const title = texts.title || "";
    const shown = title.slice(0, Math.ceil(title.length * clamp01((p - 0.68) / 0.28)));
    text(ctx, shown, W / 2, H * 0.52, H * 0.11, "#fff", "Georgia,serif", 1, 2);
  } else if (i === 1) {
    // X 形逐帧分析：四边中心菱形窗同步扩张揭示画面（黑区为菱形间隙）
    // → 上下小菱形框线展开 → 光扫 → 文字中心展开
    const cx = W / 2, cy = H / 2;
    const qReveal = easeInOutCubic(clamp01(p / 0.28));
    const rx = lerp(W * 0.28, W * 0.85, qReveal);
    const ry = lerp(H * 0.42, H * 1.05, qReveal);
    ctx.save(); ctx.beginPath();
    for (const [mx, my] of [[cx, 0], [cx, H], [0, cy], [W, cy]]) {
      ctx.moveTo(mx, my - ry); ctx.lineTo(mx + rx, my);
      ctx.lineTo(mx, my + ry); ctx.lineTo(mx - rx, my); ctx.closePath();
    }
    ctx.clip(); full(1, 1.05); ctx.restore();
    // 菱形窗边缘线
    ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 3;
    ctx.beginPath();
    for (const [mx, my] of [[cx, 0], [cx, H], [0, cy], [W, cy]]) {
      ctx.moveTo(mx, my - ry); ctx.lineTo(mx + rx, my);
      ctx.lineTo(mx, my + ry); ctx.lineTo(mx - rx, my); ctx.closePath();
    }
    ctx.stroke();
    // 上下小菱形框线展开（中心在上下半区）
    const qDia = easeInOutCubic(clamp01((p - 0.32) / 0.33));
    if (qDia > 0) {
      const dw = lerp(W * 0.04, W * 0.52, qDia), dh = lerp(H * 0.07, H * 0.52, qDia);
      ctx.beginPath();
      for (const yy of [H * 0.25, H * 0.75]) {
        ctx.moveTo(cx, yy - dh / 2); ctx.lineTo(cx + dw / 2, yy);
        ctx.lineTo(cx, yy + dh / 2); ctx.lineTo(cx - dw / 2, yy); ctx.closePath();
      }
      ctx.stroke();
      // 光扫过菱形边
      const qGlow = clamp01((p - 0.45) / 0.3);
      if (qGlow > 0 && qGlow < 1) {
        ctx.strokeStyle = `rgba(255,255,255,${0.7 * Math.sin(qGlow * Math.PI)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        const gx = lerp(W * 0.15, W * 0.85, qGlow);
        ctx.moveTo(gx, H * 0.55); ctx.lineTo(gx + W * 0.18, H * 0.95);
        ctx.stroke();
      }
    }
    const qText = clamp01((p - 0.62) / 0.28);
    if (qText > 0 && texts.cloudLine) {
      ctx.save(); ctx.beginPath();
      ctx.rect(cx - W * 0.5 * qText, H * 0.68, W * qText, H * 0.24); ctx.clip();
      text(ctx, texts.cloudLine, cx, H * 0.8, H * 0.05, "#fff", SERIF_CN, 1, 4);
      ctx.restore();
    }
  } else if (i === 2) {
    // 日照金山快闪推镜 + 白闪
    full(2, lerp(1.18, 1.02, easeOutCubic(p)));
    ctx.fillStyle = `rgba(255,240,210,${0.55 * Math.pow(1 - p, 2)})`;
    ctx.fillRect(0, 0, W, H);
  } else if (i === 3 || i === 4) {
    // 九宫格逐格拼合（图4→图5 切换）
    const idx = i === 3 ? 3 : 4;
    if (i === 4) full(3);
    const cols = 3, rows = 3;
    const order = [4, 1, 7, 3, 0, 5, 6, 2, 8];
    for (let k = 0; k < 9; k++) {
      const cell = order[k];
      const q = easeOutCubic(clamp01(p * 1.9 - k * 0.11));
      if (q <= 0) continue;
      const cx = (cell % cols) * (W / cols), cy = Math.floor(cell / cols) * (H / rows);
      const w = W / cols, h = H / rows;
      const s = q;
      clipDraw(ctx, () => ctx.rect(cx + w * (1 - s) / 2, cy + h * (1 - s) / 2, w * s, h * s),
        () => full(idx));
      ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 3;
      ctx.strokeRect(cx, cy, w, h);
    }
    if (i === 3) text(ctx, texts.year, W / 2, H / 2, H * 0.13, "#fff", "Georgia,serif", clamp01((p - 0.45) / 0.25), 6);
    else text(ctx, texts.travel, W / 2, H / 2, H * 0.12, "#fff", "Georgia,serif", clamp01((p - 0.5) / 0.25), 10);
  } else if (i === 5) {
    // 拱形竖窗逐扇展开
    const n = 7;
    for (let k = 0; k < n; k++) {
      const q = easeOutCubic(clamp01(p * 1.8 - k * 0.1));
      if (q <= 0) continue;
      const w = W / n, x = k * w + w * 0.06, ww = w * 0.88;
      const h = H * q, y = (H - h) / 2, r = ww / 2;
      clipDraw(ctx, () => {
        ctx.moveTo(x, y + h); ctx.lineTo(x, y + r);
        ctx.arc(x + r, y + r, r, Math.PI, 0);
        ctx.lineTo(x + ww, y + h); ctx.closePath();
      }, () => full(5));
    }
    if (p > 0.75) { ctx.globalAlpha = (p - 0.75) / 0.25; full(5); ctx.globalAlpha = 1; }
  } else if (i === 6) {
    // 斜切条带扫过云海
    const n = 5, slant = W * 0.09;
    for (let k = 0; k < n; k++) {
      const q = easeInOutCubic(clamp01(p * 1.7 - k * 0.13));
      const x0 = (W / n) * k - W * 0.1 + (1 - q) * -W * 0.35;
      const w = W / n + W * 0.12;
      clipDraw(ctx, () => poly(ctx, [[x0 + slant, 0], [x0 + w + slant, 0], [x0 + w - slant, H], [x0 - slant, H]]),
        () => full(6, 1.05));
      ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x0 + w + slant, 0); ctx.lineTo(x0 + w - slant, H); ctx.stroke();
    }
  } else if (i === 7) {
    // 横条交错拼合风车云海
    const n = 6;
    for (let k = 0; k < n; k++) {
      const q = easeInOutCubic(clamp01(p * 1.8 - k * 0.1));
      const h = H / n, y = k * h;
      const off = (1 - q) * (k % 2 ? W : -W);
      clipDraw(ctx, () => ctx.rect(off, y, W, h + 1), () => full(7));
      ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  } else if (i === 8) {
    // 矩形框拼合 + 制作字
    const rects = [[0, 0, .62, .55], [.62, 0, .38, .4], [0, .55, .45, .45], [.45, .4, .55, .6]];
    rects.forEach(([rx, ry, rw, rh], k) => {
      const q = easeOutCubic(clamp01(p * 1.9 - k * 0.16));
      if (q <= 0) return;
      const x = rx * W, y = ry * H, w = rw * W, h = rh * H;
      clipDraw(ctx, () => ctx.rect(x + w * (1 - q) / 2, y + h * (1 - q) / 2, w * q, h * q), () => full(8));
      ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
    });
    text(ctx, texts.produce, W / 2, H / 2, H * 0.06, "#fff", "Georgia,serif", clamp01((p - 0.55) / 0.25), 3);
  } else if (i === 9) {
    // 斜切三联：两侧湖山，中间剪影落日展开
    const q = easeInOutCubic(clamp01(p / 0.6));
    full(5);
    const slant = W * 0.08, half = lerp(W * 0.05, W * 0.3, q), cx = W / 2;
    clipDraw(ctx, () => poly(ctx, [[cx - half + slant, 0], [cx + half + slant, 0],
      [cx + half - slant, H], [cx - half - slant, H]]), () => full(9));
    ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - half + slant, 0); ctx.lineTo(cx - half - slant, H);
    ctx.moveTo(cx + half + slant, 0); ctx.lineTo(cx + half - slant, H);
    ctx.stroke();
    if (p > 0.8) { ctx.globalAlpha = (p - 0.8) / 0.2; full(9); ctx.globalAlpha = 1; }
  } else if (i === 10) {
    // 雪地木屋夜景 → 拍立得相框拼贴快闪
    if (p < 0.5) {
      full(10, lerp(1.1, 1.02, easeOutCubic(p * 2)));
    } else {
      const q = (p - 0.5) * 2;
      ctx.fillStyle = "#f4ead8"; ctx.fillRect(0, 0, W, H);
      const cards = [
        { idx: 2, x: .06, y: .12, r: -.1 }, { idx: 5, x: .36, y: .06, r: .05 },
        { idx: 10, x: .66, y: .14, r: -.06 }, { idx: 3, x: .22, y: .48, r: .08 },
        { idx: 11, x: .55, y: .44, r: -.04 },
      ];
      cards.forEach((c, k) => {
        const cq = easeOutCubic(clamp01(q * 1.8 - k * 0.14));
        if (cq <= 0) return;
        const w = W * 0.3, h = w * 0.78;
        ctx.save();
        ctx.translate(c.x * W + w / 2, c.y * H + h / 2);
        ctx.rotate(c.r); ctx.scale(cq, cq);
        ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
        ctx.fillStyle = "#fff"; ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.shadowColor = "transparent";
        ctx.save(); ctx.beginPath(); ctx.rect(-w / 2 + 12, -h / 2 + 12, w - 24, h - 64); ctx.clip();
        ctx.translate(-(c.x * W + w / 2), -(c.y * H + h / 2));
        drawSlotFull(ctx, travelDiary, state, c.idx, W, H);
        ctx.restore(); ctx.restore();
      });
    }
  } else {
    // 结尾日照金山大特写 + 雪顶鎏金书法字
    full(11, lerp(1.16, 1.03, easeOutCubic(p)));
    const a = clamp01((p - 0.25) / 0.35);
    const y = lerp(H * 0.78, H * 0.7, easeOutCubic(a));
    text(ctx, texts.ending, W / 2, y, H * 0.16, "#ffb84d", SERIF_CN, a, 8);
  }
};
