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
  audioHint: "建议音乐：轻快的旅行氛围曲（请自行准备有授权的音频）。支持格式：MP3、WAV、OGG、Opus、FLAC。建议使用 Chrome 或 Edge 浏览器，兼容性最佳。",
  cover: "templates/travel-diary/assets/cover.jpg",
  poster: "templates/travel-diary/assets/cover.jpg",
  author: { name: "milier2020", url: "https://github.com/milier2020" },
  width: 1280, height: 720, duration: 32, fps: 30,
  defaultAudio: null,
  slots: [
    slot("img01", "图 1 · 开场公路", "开场菱形", "菱形小窗展开后斜切拼合，主体居中"),
    slot("img02", "图 2 · 云海", "X框云海", "X 形对角线框展开，云海占满画面"),
    slot("img03", "图 3 · 日照金山", "日照金山", "快闪推镜，山峰居中"),
    slot("img04", "图 4 · 湖边城堡", "九宫格城堡", "九宫格逐格拼合，主体居中"),
    slot("img05", "图 5 · 雪原公路", "九宫格公路", "九宫格切换，公路横贯画面"),
    slot("img06", "图 6 · 湖面雪山", "拱形竖窗", "拱形竖窗拼合，倒影完整"),
    slot("img07", "图 7 · 云海航拍", "斜切云海", "4 个平行四边形自左向右拼合"),
    slot("img08", "图 8 · 风车云海", "横条风车", "横条拼合，风车居中"),
    slot("img09", "图 9 · 雪山湖公路", "矩形框拼合", "矩形框拼合"),
    slot("img10", "图 10 · 落日剪影", "斜切三联", "斜切三联，剪影居中"),
    slot("img11", "图 11 · 雪地木屋", "木屋拍立得", "夜景全幅 + 拍立得拼贴"),
    slot("img12", "图 12 · 雪顶鎏金", "雪顶鎏金", "结尾大特写，选最震撼的雪峰"),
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

const BOUNDS = [0, 2.45, 6, 8, 11, 14, 17, 19, 21.5, 23.5, 25.5, 27.6, 32];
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
travelDiary.durationFor = totalDuration;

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
      return { index: i, prevIndex: pos > 0 ? active[pos - 1] : -1, start: acc, duration: d, progress: clamp01((clamped - acc) / d) };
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
  const rawTexts = state.texts || {};
  const texts = Object.fromEntries(Object.entries(rawTexts).map(([k, v]) =>
    [k, rawTexts[k + "Hidden"] ? "" : v]));
  black(ctx, W, H);
  const full = (idx, zoom = 1) => drawSlotFull(ctx, travelDiary, state, idx, W, H, zoom);

  if (i === 0) {
    // 原片 0–2.45s：菱形逐个出现（中→左→右）→ 扩张旋转成斜条 → 回正竖条拼合，
    // 标题自 1.42s 起逐字打出（高瘦衬线、左对齐）。
    const ts = p * 2.45;
    const n = 5;
    const starts = [0.31, 0.5, 0.18, 0.05, 0.57];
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
      ctx.translate(W / 2, H * 0.52); ctx.scale(0.55, 1);
      ctx.font = `600 ${H * 0.24}px Georgia, 'Times New Roman', serif`;
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = H * 0.02;
      ctx.fillStyle = "#fff"; ctx.fillText(shown, -ctx.measureText(title).width / 2, 0);
      ctx.restore();
    }
  } else if (i === 1) {
    // 第二场景（原片逐帧量测，坐标为占画面宽/高的比例）：
    // 两条宽斜带先后自上而下生长成大 X（\ 带顶边 6.4%–39.4%W，/ 带镜像），
    // 四个黑缺口再按左→右→上→下以三角形从外缘向顶点填充，填满后留下
    // 左右 > / < chevron 线与上下 V / ^ 线（顶点 34%/66%W、21%/79%H，
    // 不是角到角的直对角线）；随后沿线光扫，中央菱形自 4.6s 起扩张
    // （约每 0.75s 一道、边与斜带平行），文字自中心向两侧展开。
    const ts = 2.45 + p * 3.55;
    const cx = W / 2, cy = H / 2;
    const img = () => full(1, 1.02);
    // 斜带多边形：\ 带与 / 带（顶边各占约 33%W）
    const bandA = [[0.064, 0], [0.394, 0], [0.936, 1], [0.606, 1]];
    const bandB = [[0.606, 0], [0.936, 0], [0.394, 1], [0.064, 1]];
    const drawBand = (band, depth) => {
      if (depth <= 0) return;
      ctx.save(); ctx.beginPath();
      poly(ctx, band.map(([x, y]) => [x * W, y * H]));
      ctx.clip();
      ctx.beginPath(); ctx.rect(0, 0, W, H * depth); ctx.clip();
      img(); ctx.restore();
    };
    // \ 带切入时已生长大半（2.47s 深约 82%H），约 2.55s 到底；
    // / 带约 2.60s 自右上出现，约 2.76s 到底，大 X 形成。
    drawBand(bandA, clamp01(0.74 + (ts - 2.45) * 3));
    drawBand(bandB, clamp01((ts - 2.62) / 0.135));
    // 缺口填充：揭示三角形自外缘向顶点生长，未填部分即黑色 chevron/V 带
    const fills = [
      { t0: 2.80, dur: 0.17, tri: (s) => [[0, 0.5 - 0.5 * s], [0.064 * s, 0.5 - 0.5 * s], [0.34 * s, 0.5], [0.064 * s, 0.5 + 0.5 * s], [0, 0.5 + 0.5 * s]] },
      { t0: 2.97, dur: 0.24, ease: (q) => Math.pow(q, 2.8), tri: (s) => [[1, 0.5 - 0.5 * s], [1 - 0.064 * s, 0.5 - 0.5 * s], [1 - 0.34 * s, 0.5], [1 - 0.064 * s, 0.5 + 0.5 * s], [1, 0.5 + 0.5 * s]] },
      { t0: 3.30, dur: 0.10, tri: (s) => [[0.5 - 0.11 * s, 0], [0.5 + 0.11 * s, 0], [0.5, 0.21 * s]] },
      { t0: 3.47, dur: 0.16, tri: (s) => [[0.5 - 0.11 * s, 1], [0.5 + 0.11 * s, 1], [0.5, 1 - 0.21 * s]] },
    ];
    const fillQ = fills.map((f) => clamp01((ts - f.t0) / f.dur));
    fills.forEach((f, k) => {
      const s = (f.ease || easeInOutCubic)(fillQ[k]);
      if (s <= 0) return;
      clipDraw(ctx, () => poly(ctx, f.tri(s).map(([x, y]) => [x * W, y * H])), img);
    });
    // 填满后留下的折线（chevron / V / ^），随填充完成淡入
    const lines = [
      [[0.064, 0], [0.34, 0.5], [0.064, 1]],
      [[0.936, 0], [0.66, 0.5], [0.936, 1]],
      [[0.394, 0], [0.5, 0.21], [0.606, 0]],
      [[0.394, 1], [0.5, 0.79], [0.606, 1]],
    ];
    const strokePts = (pts) => {
      ctx.beginPath();
      pts.forEach(([x, y], k) => (k ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
      ctx.stroke();
    };
    ctx.lineJoin = "miter";
    lines.forEach((pts, k) => {
      let a = clamp01((fillQ[k] - 0.75) / 0.25);
      if (k >= 2) a *= 1 - clamp01((ts - 4.7) / 0.4); // 菱形扩张后上下 V/^ 线融入菱形边
      if (a <= 0) return;
      ctx.strokeStyle = `rgba(0,0,0,${0.9 * a})`;
      ctx.lineWidth = Math.max(2, H * 0.010);
      strokePts(pts);
    });
    // 沿折线的光扫（约 3.7–4.7s）：白色虚线辉光沿线流动
    const sweep = clamp01((ts - 3.7) / 0.25) * (1 - clamp01((ts - 4.45) / 0.3));
    if (sweep > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(230,245,255,${0.9 * sweep})`;
      ctx.lineWidth = Math.max(2, H * 0.005);
      ctx.shadowColor = "rgba(200,230,255,.95)"; ctx.shadowBlur = H * 0.03;
      ctx.setLineDash([H * 0.22, H * 0.55]);
      ctx.lineDashOffset = -ts * H * 0.9;
      lines.forEach(strokePts);
      ctx.restore();
    }
    // 中央菱形扩张：半宽约 13.5%W 起、每秒 +16.5%W（半高按斜带坡度同比），
    // 约每 0.75s 一道新菱形跟上（5.8s 时外道约 16%/84%W、内道约 29%/71%W）
    for (let k = 0; k < 1; k++) {
      const age = ts - (4.6 + k * 0.75);
      if (age <= 0) continue;
      const hwFrac = 0.135 + 0.175 * age;
      const hw = hwFrac * W, hh = (hwFrac / 0.552) * H;
      ctx.strokeStyle = `rgba(0,0,0,${0.9 * clamp01(age / 0.15)})`;
      ctx.lineWidth = Math.max(2, H * 0.010);
      ctx.beginPath();
      ctx.moveTo(cx, cy - hh); ctx.lineTo(cx + hw, cy);
      ctx.lineTo(cx, cy + hh); ctx.lineTo(cx - hw, cy); ctx.closePath();
      ctx.stroke();
    }
    // 文字自中心向两侧展开（约 4.7s 起，5.55s 完整）
    const qText = clamp01((ts - 4.62) / 0.9);
    if (qText > 0 && texts.cloudLine) {
      ctx.save(); ctx.beginPath();
      ctx.rect(cx - W * 0.30 * qText, H * 0.40, W * 0.60 * qText, H * 0.24); ctx.clip();
      text(ctx, texts.cloudLine, cx, H * 0.515, H * 0.07, "#fff", SERIF_CN, 1, H * 0.012);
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
    // 图7：4 个平行四边形交替自上而下 / 自下而上进入拼合，
    // 斜边向右上倾、细黑缝分隔，同一张图连续贯穿，拼满后停留。
    const n = 4, slant = W * 0.085, colW = (W + slant * 2) / n;
    for (let k = 0; k < n; k++) {
      const q = easeInOutCubic(clamp01(p * 2.2 - k * 0.35));
      if (q <= 0) continue;
      const x0 = colW * k - slant, w = colW;
      const dy = (k % 2 === 0 ? -1 : 1) * (1 - q) * H;
      clipDraw(ctx, () => poly(ctx, [
        [x0 + slant, dy], [x0 + w + slant, dy],
        [x0 + w - slant, H + dy], [x0 - slant, H + dy],
      ]), () => full(6, 1.02));
      if (q >= 1 && k < n - 1) {
        ctx.strokeStyle = "rgba(0,0,0,.9)"; ctx.lineWidth = Math.max(2, H * 0.004);
        ctx.beginPath();
        ctx.moveTo(x0 + colW + slant, 0); ctx.lineTo(x0 + colW - slant, H); ctx.stroke();
      }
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
    // 5 个矩形无重叠拼合（风车式分区，四侧窄条）：5 个动画同时执行：四侧分别从下侧、左侧、上侧、右侧移入，中间矩形同步放大带制作字。
    const rects = [
      { r: [0, .24, .24, .76], dx: 0, dy: 1 },
      { r: [0, 0, .76, .24], dx: -1, dy: 0 },
      { r: [.76, 0, .24, .76], dx: 0, dy: -1 },
      { r: [.24, .76, .76, .24], dx: 1, dy: 0 },
    ];
    rects.forEach(({ r: [rx, ry, rw, rh], dx, dy }, k) => {
      const q = easeInOutCubic(clamp01(p / 0.65));
      if (q <= 0) return;
      const x = rx * W + dx * (1 - q) * W, y = ry * H + dy * (1 - q) * H;
      const w = rw * W, h = rh * H;
      clipDraw(ctx, () => ctx.rect(x, y, w, h), () => full(8, 1.02));
      ctx.strokeStyle = "rgba(0,0,0,.9)"; ctx.lineWidth = Math.max(2, H * 0.004);
      ctx.strokeRect(x, y, w, h);
    });
    const cq = easeInOutCubic(clamp01(p / 0.65));
    if (cq > 0) {
      const w = W * 0.52 * cq, h = H * 0.52 * cq;
      const x = W / 2 - w / 2, y = H / 2 - h / 2;
      ctx.save(); ctx.globalAlpha = Math.min(1, cq * 2);
      clipDraw(ctx, () => ctx.rect(x, y, w, h), () => full(8, 1.05));
      ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "rgba(0,0,0,.9)"; ctx.lineWidth = Math.max(2, H * 0.004);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
      text(ctx, texts.produce, W / 2, H / 2, H * 0.06 * cq, "#fff", "Georgia,serif", cq, 3);
    }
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
