// 模板：歌词烟雾 Lyrics Smoke
// 导入音频 + LRC/SRT 歌词，当前句以烟雾粒子聚拢成字、停留、消散。
// 背景可选透明（导出 WebM Alpha）/ 黑色 / 绿色；位置、方向、边距、字体、字号、颜色、整体偏移可调。
// render 为 t 的纯函数：粒子位置由种子伪随机决定，离线逐帧与预览一致。
import { clamp01, easeInOutCubic } from "../../src/renderer.js";

const EXAMPLE_LINES = [
  { start: 0, end: 4, text: "导入歌词后，这里显示当前句" },
  { start: 4, end: 8, text: "烟雾聚拢成字，再缓缓消散" },
];

// 系统字体栈（不引入字体文件），覆盖 Windows / macOS / Linux 常见中文字体
const FONT_STACKS = {
  sans: '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif',
  hei: '"SimHei","Heiti SC","Microsoft YaHei","Noto Sans SC",sans-serif',
  song: '"SimSun","Songti SC","STSong","Noto Serif SC",serif',
  kai: '"KaiTi","Kaiti SC","STKaiti","Noto Serif SC",serif',
  mono: '"Consolas","SF Mono","Menlo","Noto Sans Mono CJK SC",monospace',
};
function fontString(cfg, fontPx) {
  const stack = FONT_STACKS[cfg.fontFamily] || FONT_STACKS.sans;
  return `${cfg.italic ? "italic " : ""}${cfg.bold === false ? 400 : 700} ${fontPx}px ${stack}`;
}

export const lyricsSmoke = {
  id: "lyrics-smoke",
  name: "歌词烟雾",
  description: "导入音频与 LRC/SRT 歌词，烟雾粒子聚拢成字，可透明背景叠加。",
  audioHint: "上传歌曲音频，再导入与之对应的 LRC/SRT 歌词；歌词时间以音频为准，可用整体偏移对齐。支持格式：MP3、WAV、OGG、Opus、FLAC。建议使用 Chrome 或 Edge 浏览器，兼容性最佳。",
  cover: "templates/lyrics-smoke/assets/cover.jpg",
  author: { name: "milier2020", url: "https://github.com/milier2020" },
  width: 1280,
  height: 720,
  duration: 8,
  fps: 30,
  defaultAudio: null,
  slots: [],
  texts: [],
  lyrics: true, // 核心 UI 据此显示歌词面板
  // 有音频以音频时长为准；无音频以最后一句结束 +1s，至少 8s 示例
  durationFor(state) {
    if (state?.audioDuration > 0) return state.audioDuration;
    const lines = state?.lyrics?.lines || [];
    if (!lines.length) return 8;
    const offset = state.lyrics.offset || 0;
    const lastEnd = Math.max(...lines.map((l) => (l.end ?? l.start + 3) + offset));
    return Math.max(8, lastEnd + 1);
  },
  render(ctx, t, state, W, H) {
    const cfg = state.lyrics || {};
    const bg = cfg.background || "transparent";
    ctx.clearRect(0, 0, W, H);
    if (bg === "black") { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }
    if (bg === "green") { ctx.fillStyle = "#00b140"; ctx.fillRect(0, 0, W, H); }

    const offset = cfg.offset || 0;
    const source = cfg.lines?.length ? cfg.lines : EXAMPLE_LINES;
    // 最后一帧必须为空：所有句的结束（含消散）提前到总时长结束前 0.3s 完成，
    // 之后只剩背景，方便合成/循环；尾奏长时最后一句正常消散后保持空画面。
    const total = this.durationFor(state);
    const clearAt = Math.max(0, total - 0.3);
    if (t >= clearAt) return;
    const lines = source.map((l, i) => ({
      text: l.text,
      start: l.start + offset,
      end: Math.min(
        (l.end ?? (source[i + 1] ? source[i + 1].start : l.start + 3)) + offset,
        clearAt
      ),
    }));
    const line = lines.find((l) => t >= l.start && t < l.end);
    if (!line || !line.text.trim()) return;

    const span = Math.max(0.1, line.end - line.start);
    const local = t - line.start;
    const inDur = Math.min(0.9, span * 0.35);
    const outDur = Math.min(0.7, span * 0.28);
    const inP = easeInOutCubic(clamp01(local / inDur));
    const outP = easeInOutCubic(clamp01((local - (span - outDur)) / outDur));
    drawSmokeText(ctx, line.text.trim(), cfg, W, H, inP, outP);
  },
};

// ---------- 烟雾粒子 ----------
const particleCache = new Map();

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// 离屏采样文字像素得到粒子目标点（相对文字中心），结果缓存
function sampleText(text, fontPx, vertical, cfg, letterPx) {
  const key = `${text}|${fontPx}|${vertical ? "v" : "h"}|${cfg.fontFamily || "sans"}|${cfg.bold === false ? 400 : 700}|${cfg.italic ? "i" : ""}|${letterPx}`;
  if (particleCache.has(key)) return particleCache.get(key);
  const chars = [...text];
  const pad = Math.ceil(fontPx * 0.3);
  const pitch = fontPx * 1.12 + letterPx; // 纵向逐字间距（含字距）
  const w = vertical ? fontPx + pad * 2 : Math.ceil(fontPx * (chars.length * 0.62 + 1) + Math.max(0, letterPx) * chars.length) + pad * 2;
  const h = vertical ? Math.ceil(pitch * chars.length) + pad * 2 : Math.ceil(fontPx * 1.5);
  const c = document.createElement("canvas");
  c.width = Math.max(2, w); c.height = Math.max(2, h);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.font = fontString(cfg, fontPx);
  if ("letterSpacing" in g) g.letterSpacing = `${letterPx}px`;
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
  if (vertical) {
    chars.forEach((ch, i) => g.fillText(ch, w / 2, pad + pitch * (i + 0.5)));
  } else {
    g.fillText(text, w / 2, h / 2);
  }
  const data = g.getImageData(0, 0, c.width, c.height).data;
  const step = Math.max(2, Math.round(fontPx / 22));
  const points = [];
  for (let y = 0; y < c.height; y += step) {
    for (let x = 0; x < c.width; x += step) {
      if (data[(y * c.width + x) * 4 + 3] > 110) points.push([x - w / 2, y - h / 2]);
    }
  }
  const rand = rng(hashSeed(key));
  const particles = points.map(([x, y]) => ({
    x, y,
    // 聚拢前/消散后的烟雾散布位置（确定性）
    sx: x + (rand() - 0.5) * fontPx * 3.2,
    sy: y - rand() * fontPx * 1.6 + (rand() - 0.5) * fontPx,
    r: 0.8 + rand() * (fontPx / 26),
    drift: rand() * Math.PI * 2,
  }));
  const result = { particles, w, h };
  if (particleCache.size > 24) particleCache.clear();
  particleCache.set(key, result);
  return result;
}

function drawSmokeText(ctx, text, cfg, W, H, inP, outP) {
  const vertical = cfg.direction === "vertical";
  const scale = (cfg.fontScale || 100) / 100;
  let fontPx = Math.round(H * 0.085 * scale);
  // 长句自动缩字号适配画幅
  const chars = [...text].length;
  if (vertical) fontPx = Math.min(fontPx, Math.floor((H * 0.86) / (chars * 1.12)));
  else fontPx = Math.min(fontPx, Math.floor((W * 0.92) / (chars * 0.62)));
  fontPx = Math.max(14, fontPx);

  const pos = cfg.position || "bottom";
  // 边距以 1280×720 为基准 px，导出不同分辨率按比例缩放；正数离所在边缘更远
  const mx = (cfg.marginX || 0) * (W / 1280);
  const my = (cfg.marginY || 0) * (H / 720);
  const letterPx = Math.round((cfg.letterSpacing || 0) * (H / 720));
  let cx = W / 2, cy = H * 0.82;
  if (vertical) {
    cy = H / 2 + my;
    // 纵向复用为左/中/右：右侧正边距往左、左侧正边距往右、居中正数往右
    cx = pos === "top" ? W * 0.14 + mx : pos === "bottom" ? W * 0.86 - mx : W / 2 + mx;
  } else {
    cx = W / 2 + mx;
    if (pos === "center") cy = H / 2 + my;
    else if (pos === "top") cy = H * 0.18 + my;
    else cy = H * 0.82 - my; // 底部：正边距往上
  }

  const { particles } = sampleText(text, fontPx, vertical, cfg, letterPx);
  // 字体颜色：粒子与实字同色；默认白色保持原效果（粒子微蓝白、阴影淡蓝）。
  // 采样只取 alpha 形状，颜色不进粒子缓存，换色无需重采样。
  const color = /^#[0-9a-f]{6}$/i.test(cfg.color || "") ? cfg.color.toLowerCase() : "#ffffff";
  const isWhite = color === "#ffffff";
  const gather = inP * (1 - outP);
  ctx.save();
  for (const p of particles) {
    const wobble = Math.sin(p.drift + gather * 4) * fontPx * 0.05 * (1 - gather);
    const x = cx + p.sx + (p.x - p.sx) * gather + wobble;
    const y = cy + p.sy + (p.y - p.sy) * gather - outP * fontPx * 0.5;
    const alpha = (0.16 + 0.84 * gather) * (1 - outP * outP);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = isWhite ? "#f2f6ff" : color;
    ctx.beginPath();
    ctx.arc(x, y, p.r * (1.6 - 0.6 * gather), 0, Math.PI * 2);
    ctx.fill();
  }
  // 停留期叠一层实字保证可读，聚拢/消散时淡出
  const solid = clamp01((gather - 0.72) / 0.28);
  if (solid > 0) {
    ctx.globalAlpha = solid * 0.92;
    ctx.fillStyle = color;
    ctx.font = fontString(cfg, fontPx);
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${letterPx}px`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = isWhite ? "rgba(160,190,255,.8)" : color; ctx.shadowBlur = fontPx * 0.18;
    if (vertical) {
      const charsArr = [...text];
      const pitch = fontPx * 1.12 + letterPx;
      charsArr.forEach((ch, i) =>
        ctx.fillText(ch, cx, cy + (i - (charsArr.length - 1) / 2) * pitch));
    } else {
      ctx.fillText(text, cx, cy);
    }
  }
  ctx.restore();
}
