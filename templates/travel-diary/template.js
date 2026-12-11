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
    // 原片 0–2.45s：菱形逐个出现（中→左→右）→ 扩张旋转成斜条 → 回正竖条拼合，
    // 标题自 1.42s 起逐字打出（高瘦衬线、左对齐）。
    const ts = p * 2.45;
    const n = 6;
    const starts = [0.31, 0.5, 0.18, 0.05, 0.57, 0.64];
    for (let k = 0; k < n; k++) {
      const pop = easeOutCubic(clamp01((ts - starts[k]) / 0.18));
      if (pop <= 0) continue;
      const cx = W * (k + 0.5) / n, cy = H * 0.5, halfW = W / n / 2;
      // 0.8–1.35s 菱形扩张成斜条（顶边右移、底边左移），1.35–1.75s 回正并长满全高
      const rot = easeInOutCubic(clamp01((ts - 0.8) / 0.55));
      const straight = easeInOutCubic(clamp01((ts - 1.35) / 0.4));
      const slant = W * 0.055 * rot * (1 - straight);
      const bump = Math.sin(rot * Math.PI); // 旋转中途菱形放大重叠（原片约 1.0s）
      const stripHalfH = lerp(H * 0.185, H * 0.32, rot) + bump * H * 0.03;
      const halfH = lerp(stripHalfH, H * 0.5, straight) * (rot > 0 ? 1 : pop);
      const wHalf = halfW * lerp(pop, 0.84, rot * (1 - straight)) * (1 + bump * 0.15 * (1 - straight)) * (straight > 0 ? lerp(1, 1 / 0.84, straight) : 1);
      const mix = (a, b) => lerp(a, b, rot);
      const pts = [
        [mix(cx, cx - wHalf + slant), mix(cy - halfH, cy - halfH)],
        [mix(cx + wHalf, cx + wHalf + slant), mix(cy, cy - halfH)],
        [mix(cx, cx + wHalf - slant), mix(cy + halfH, cy + halfH)],
        [mix(cx - wHalf, cx - wHalf - slant), mix(cy, cy + halfH)],
      ];
      clipDraw(ctx, () => poly(ctx, pts), () => full(0, 1.04));
      if (straight > 0.5 && k > 0) {
        ctx.strokeStyle = "rgba(0,0,0,.9)"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(W * k / n, 0); ctx.lineTo(W * k / n, H); ctx.stroke();
      }
    }
    const title = texts.title || "";
    const shown = title.slice(0, Math.ceil(title.length * clamp01((ts - 1.38) / 0.78)));
    if (shown) {
      ctx.save();
      ctx.translate(W * 0.315, H * 0.52); ctx.scale(0.55, 1);
      ctx.font = `600 ${H * 0.24}px Georgia, 'Times New Roman', serif`;
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = H * 0.02;
      ctx.fillStyle = "#fff"; ctx.fillText(shown, 0, 0);
      ctx.restore();
    }
  } else if (i === 1) {
    // 原片 2.45–6s：斜带揭示成 X → 左右黑菱形退场（左先右后）→ 上下黑三角收缩成线框
    // → 左右尖角线 + 上下小菱形线框 → 中央大菱形框扩张，文字自中心向两侧展开。
    const ts = 2.45 + p * 3.55;
    const cx = W / 2, cy = H / 2;
    full(1, 1.05);
    ctx.fillStyle = "#000";
    const P = (x, y) => [x * W, y * H];
    const fillPoly = (pts) => { ctx.beginPath(); poly(ctx, pts.map(([x, y]) => P(x, y))); ctx.fill(); };
    // 右上 / 左下黑角退场，露出 \ 斜带（2.45–2.9s）
    const corner = easeInOutCubic(clamp01((ts - 2.45) / 0.45));
    if (corner < 1) {
      const a = lerp(0.2, 1.02, corner), b = lerp(0.42, 0.02, corner);
      fillPoly([[a, 0], [1, 0], [1, b], [lerp(0.4, 1.02, corner), b]]);
      fillPoly([[0, lerp(0.58, 0.98, corner)], [lerp(0.14, -0.02, corner), lerp(0.58, 0.8, corner)], [lerp(0.34, -0.02, corner), 1], [0, 1]]);
    }
    // 左右黑菱形：左 2.75–3.0s 退场，右 2.6–3.25s 退场
    const leftApex = lerp(0.34, -0.04, easeInOutCubic(clamp01((ts - 2.75) / 0.25)));
    if (ts > 2.6 && leftApex > -0.03) fillPoly([[0, 0.12], [leftApex, 0.5], [0, 0.88], [-0.06, 0.5]]);
    const rightApex = lerp(0.5, 1.04, easeInOutCubic(clamp01((ts - 2.6) / 0.65)));
    if (rightApex < 1.03) fillPoly([[1, 0.1], [rightApex, 0.5], [1, 0.9], [1.06, 0.5]]);
    // 上下黑三角：2.62s 起长入，上三角 3.25–3.5s 收成线框，下三角填充至约 4.1s
    const triIn = easeOutCubic(clamp01((ts - 2.62) / 0.26));
    const topOut = easeInOutCubic(clamp01((ts - 3.25) / 0.25));
    if (triIn > 0 && topOut < 1) {
      const hw = 0.09 * triIn * (1 - topOut * 0.2), apexY = 0.2 * triIn * (1 - topOut);
      fillPoly([[0.5 - hw, 0], [0.5 + hw, 0], [0.5, apexY]]);
    }
    const botOut = easeInOutCubic(clamp01((ts - 3.85) / 0.3));
    if (triIn > 0 && botOut < 1) {
      const hw = 0.09 * triIn * (1 - botOut * 0.2), apexY = 1 - 0.2 * triIn * (1 - botOut);
      fillPoly([[0.5 - hw, 1], [0.5 + hw, 1], [0.5, apexY]]);
    }
    // 线框：左右尖角（> <）+ 上下小菱形，3.0s 起出现
    const qLine = clamp01((ts - 3.0) / 0.4);
    if (qLine > 0) {
      const fade = 1 - easeInOutCubic(clamp01((ts - 4.25) / 1.25)) * 0.75;
      ctx.strokeStyle = `rgba(0,0,0,${0.9 * qLine * fade})`; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(...P(0.02, 0)); ctx.lineTo(...P(0.32, 0.5)); ctx.lineTo(...P(0.02, 1));
      ctx.moveTo(...P(0.98, 0)); ctx.lineTo(...P(0.68, 0.5)); ctx.lineTo(...P(0.98, 1));
      // 上下小菱形线框（中心在画面上下边）
      ctx.moveTo(...P(0.41, 0)); ctx.lineTo(...P(0.5, 0.17)); ctx.lineTo(...P(0.59, 0));
      ctx.moveTo(...P(0.41, 1)); ctx.lineTo(...P(0.5, 0.83)); ctx.lineTo(...P(0.59, 1));
      ctx.stroke();
    }
    // 中央大菱形框 3.75s 起扩张至 6s 接近满幅，带微光
    const qDia = easeInOutCubic(clamp01((ts - 3.75) / 2.25));
    if (qDia > 0) {
      const dw = lerp(0.3, 0.68, qDia) * W, dh = lerp(0.42, 0.98, qDia) * H;
      ctx.save();
      ctx.strokeStyle = "rgba(0,0,0,.9)"; ctx.lineWidth = 3;
      ctx.shadowColor = "rgba(255,255,255,.8)"; ctx.shadowBlur = 6 * (1 - qDia);
      ctx.beginPath();
      ctx.moveTo(cx, cy - dh / 2); ctx.lineTo(cx + dw / 2, cy);
      ctx.lineTo(cx, cy + dh / 2); ctx.lineTo(cx - dw / 2, cy); ctx.closePath();
      ctx.stroke(); ctx.restore();
    }
    // 文字 4.75s 起自中心向两侧展开，位于中央菱形内
    const qText = clamp01((ts - 4.75) / 1.0);
    if (qText > 0 && texts.cloudLine) {
      ctx.save(); ctx.beginPath();
      ctx.rect(cx - W * 0.32 * qText, H * 0.42, W * 0.64 * qText, H * 0.2); ctx.clip();
      text(ctx, texts.cloudLine, cx, H * 0.52, H * 0.055, "#fff", SERIF_CN, 1, 4);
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
