// 通用渲染工具：所有模板共用。渲染函数必须是 t 的纯函数，
// 这样预览拖动、逐帧导出和重播都得到同一画面。

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const lerp = (a, b, p) => a + (b - a) * p;
// t 在 [start, end] 内的进度，钳制到 0..1
export const seg = (t, start, end) => clamp01((t - start) / (end - start));
export const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
export const easeInOutCubic = (p) =>
  p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;

// 按 cover 方式把图片画进矩形（居中裁切），可选源图偏移比例 fx/fy（0..1，默认居中）
export function drawCover(ctx, img, x, y, w, h, fx = 0.5, fy = 0.5) {
  const iw = img.naturalWidth || img.videoWidth;
  const ih = img.naturalHeight || img.videoHeight;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) * fx;
  const sy = (ih - sh) * fy;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

// 未导入图片时的占位画面：按槽位序号变化的落日渐变，保证预览一打开就有完整效果
const PALETTES = [
  ["#2b1055", "#7597de", "#ff9a56"],
  ["#0f2027", "#2c5364", "#f5af19"],
  ["#41295a", "#ff6e7f", "#feb47b"],
  ["#141e30", "#e96443", "#904e95"],
  ["#1a2a6c", "#b21f1f", "#fdbb2d"],
  ["#0b486b", "#f56217", "#f9d423"],
  ["#3a1c71", "#d76d77", "#ffaf7b"],
];

export function drawPlaceholder(ctx, slot, index, x, y, w, h) {
  const [deep, mid, glow] = PALETTES[index % PALETTES.length];
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, deep);
  g.addColorStop(0.55, mid);
  g.addColorStop(0.72, glow);
  g.addColorStop(1, deep);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);

  // 太阳与海面反光
  const sunX = x + w * (0.3 + (index % 5) * 0.1);
  const sunY = y + h * 0.62;
  const sunR = Math.min(w, h) * 0.09;
  const rg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 4);
  rg.addColorStop(0, "rgba(255,240,200,0.95)");
  rg.addColorStop(0.25, "rgba(255,190,90,0.55)");
  rg.addColorStop(1, "rgba(255,150,60,0)");
  ctx.fillStyle = rg;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#fff3d6";
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  ctx.fillRect(x, y + h * 0.72, w, h * 0.28);

  // 槽位编号，提示这里还没导入图片
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `600 ${Math.round(h * 0.045)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`图 ${index + 1} · 待导入`, x + w / 2, y + h * 0.86);
}

// 画某个槽位：有图画图，没图画占位
export function drawSlot(ctx, template, state, index, x, y, w, h) {
  const slot = template.slots[index];
  const img = state.images[slot.id];
  if (img) drawCover(ctx, img, x, y, w, h);
  else drawPlaceholder(ctx, slot, index, x, y, w, h);
}

// 全幅画某个槽位（可选整体缩放，做缓慢推镜）
export function drawSlotFull(ctx, template, state, index, W, H, zoom = 1) {
  const w = W * zoom;
  const h = H * zoom;
  drawSlot(ctx, template, state, index, (W - w) / 2, (H - h) / 2, w, h);
}
