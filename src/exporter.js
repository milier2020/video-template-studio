// 浏览器本地导出：Canvas captureStream + WebAudio 混音 → MediaRecorder。
// 实时录制，耗时约等于模板时长；图片与音频不离开本机。
import { scheduleFrame } from "./frame-scheduler.js";

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function pickMimeType(hasAudio = true) {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = hasAudio
    ? MIME_CANDIDATES
    : MIME_CANDIDATES.filter((m) => !m.includes("mp4a") && !m.includes("opus"));
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

export function extensionFor(mime) {
  return mime && mime.includes("mp4") ? "mp4" : "webm";
}

/**
 * @param {object} opts
 * @param {HTMLCanvasElement} opts.canvas
 * @param {object} opts.template
 * @param {object} opts.state  { images: {slotId: HTMLImageElement}, texts: {} }
 * @param {Blob|null} opts.audioBlob  当前音频（可为 null，无音轨导出）
 * @param {"pad"|"loop"} opts.audioMode 音频短于视频时的处理
 * @param {number} opts.width @param {number} opts.height
 * @param {(p:number)=>void} opts.onProgress 0..1
 * @param {AbortSignal} opts.signal
 * @returns {Promise<{blob: Blob, mime: string}>}
 */
export async function exportVideo(opts) {
  const { canvas, template, state, audioBlob, audioMode, volume = 1, width, height, onProgress, signal } = opts;
  const duration = opts.duration ?? template.durationFor?.(state) ?? template.duration;
  if (!(duration > 0)) throw new Error("视频总时长为 0，至少启用一段场景再导出。");
  const mime = pickMimeType(!!audioBlob); // 无音频时导出无音轨视频
  if (!mime) throw new Error("当前浏览器不支持 MediaRecorder 导出，请换 Chrome / Edge / Safari 再试。");
  if (!canvas.captureStream) throw new Error("当前浏览器不支持 Canvas 录制，请换 Chrome / Edge / Safari 再试。");

  const prevW = canvas.width;
  const prevH = canvas.height;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const stream = canvas.captureStream(template.fps || 30);

  // 音频：解码后经 MediaStreamDestination 混入录制流。
  // 解码耗时随文件大小变化，这段时间进度条停在准备阶段；解码失败/取消时
  // 必须恢复画布尺寸再抛错，否则预览画布会留在导出分辨率。
  let audioCtx = null;
  let source = null;
  if (audioBlob) {
   try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await audioCtx.decodeAudioData(await audioBlob.arrayBuffer());
    if (signal?.aborted) throw new DOMException("已取消导出", "AbortError");
    const dest = audioCtx.createMediaStreamDestination();
    source = audioCtx.createBufferSource();
    source.buffer = buf;
    source.loop = audioMode === "loop" && buf.duration < duration;
    const gain = audioCtx.createGain();
    gain.gain.value = volume;
    // 音频长于视频时在截断点前 0.5s 淡出，避免爆音
    const fadeStart = Math.max(0, duration - 0.5);
    gain.gain.setValueAtTime(volume, audioCtx.currentTime + fadeStart);
    gain.gain.linearRampToValueAtTime(0, audioCtx.currentTime + duration);
    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -3; comp.ratio.value = 12;
    source.connect(gain).connect(comp).connect(dest);
    dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
   } catch (err) {
    await audioCtx?.close().catch(() => {});
    canvas.width = prevW;
    canvas.height = prevH;
    throw err.name === "AbortError" ? err : new Error(`音频解码失败：${err.message}`);
   }
  }

  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: width >= 1920 ? 16_000_000 : 8_000_000,
    audioBitsPerSecond: 192_000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((resolve) => (recorder.onstop = resolve));

  try {
    recorder.start(250);
    if (source) source.start();
    const t0 = performance.now();
    await new Promise((resolve, reject) => {
      // 用帧调度器而非裸 rAF：页面切后台时 rAF 停摆、录制与音频却继续，
      // 进度条会冻结且成片出现长时间静止帧；定时器兜底让导出按时推进完成。
      // 渲染抛错必须 reject——否则循环静默死亡，进度条永久卡住且取消也无效。
      const tick = () => {
        try {
          if (signal?.aborted) return reject(new DOMException("已取消导出", "AbortError"));
          const t = (performance.now() - t0) / 1000;
          onProgress?.(Math.min(1, t / duration));
          template.render(ctx, Math.min(t, duration), state, width, height);
          if (t >= duration) return resolve();
          scheduleFrame(tick);
        } catch (err) {
          reject(err);
        }
      };
      tick();
    });
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    try { source?.stop(); } catch { /* 已停止 */ }
    await stopped;
    await audioCtx?.close().catch(() => {});
    canvas.width = prevW;
    canvas.height = prevH;
  }

  if (signal?.aborted) throw new DOMException("已取消导出", "AbortError");
  if (!chunks.length) throw new Error("录制未产生任何数据，请重试或换浏览器。");
  const raw = new Blob(chunks, { type: mime });
  // MediaRecorder 产物常缺总时长元数据（播放器显示不出时长），导出后补齐
  const blob = await fixDurationMetadata(raw, mime, duration).catch(() => raw);
  return { blob, mime };
}

// ---------- 总时长元数据补齐 ----------
// MP4：改写 mvhd / tkhd / mdhd 的 duration 字段；
// WebM：改写或插入 Segment>Info>Duration（单位为 TimestampScale，默认 1ms）。

export async function fixDurationMetadata(blob, mime, durationSec) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const fixed = mime.includes("mp4")
    ? patchMp4Duration(buf, durationSec)
    : patchWebmDuration(buf, durationSec);
  return new Blob([fixed], { type: mime });
}

const u32 = (b, o) => (b[o] * 0x1000000 + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]) >>> 0;
const putU32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };
const boxType = (b, o) => String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);

export function patchMp4Duration(buf, durationSec) {
  const out = new Uint8Array(buf);
  let movieTimescale = 1000;
  const walk = (start, end, depth) => {
    let o = start;
    while (o + 8 <= end) {
      let size = u32(out, o);
      const type = boxType(out, o);
      let header = 8;
      if (size === 1) { size = u32(out, o + 8) * 0x100000000 + u32(out, o + 12); header = 16; }
      else if (size === 0) size = end - o;
      if (size < header || o + size > end + 8) break;
      const body = o + header;
      if (type === "mvhd" || type === "mdhd") {
        const version = out[body];
        if (version === 1) {
          const ts = u32(out, body + 20);
          if (type === "mvhd") movieTimescale = ts;
          const v = Math.round(durationSec * ts);
          putU32(out, body + 24, Math.floor(v / 0x100000000));
          putU32(out, body + 28, v >>> 0);
        } else {
          const ts = u32(out, body + 12);
          if (type === "mvhd") movieTimescale = ts;
          putU32(out, body + 16, Math.round(durationSec * ts));
        }
      } else if (type === "tkhd") {
        const version = out[body];
        const v = Math.round(durationSec * movieTimescale);
        if (version === 1) {
          putU32(out, body + 28, Math.floor(v / 0x100000000));
          putU32(out, body + 32, v >>> 0);
        } else {
          putU32(out, body + 20, v);
        }
      } else if (["moov", "trak", "mdia"].includes(type) && depth < 6) {
        walk(body, o + size, depth + 1);
      }
      o += size;
    }
  };
  walk(0, out.length, 0);
  return out;
}

// EBML 变长整数：返回 { value（去掉标记位）, length, unknown }
function readVint(b, o) {
  const first = b[o];
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || o + len > b.length) return null;
  let value = first & (0xff >> len);
  for (let i = 1; i < len; i++) value = value * 256 + b[o + i];
  const unknown = value === Math.pow(2, 7 * len) - 1;
  return { value, length: len, unknown };
}
function readId(b, o) {
  const first = b[o];
  let len = 1;
  while (len <= 4 && !(first & (0x80 >> (len - 1)))) len++;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[o + i];
  return { id, length: len };
}

export function patchWebmDuration(buf, durationSec) {
  // 定位 Segment(0x18538067) > Info(0x1549A966)，在其内找 TimestampScale(0x2AD7B1) 与 Duration(0x4489)
  let o = 0;
  let info = null;
  while (o < buf.length - 4) {
    const { id, length: idLen } = readId(buf, o);
    const size = readVint(buf, o + idLen);
    if (!size) break;
    const body = o + idLen + size.length;
    if (id === 0x18538067) { o = body; continue; } // 进入 Segment
    if (id === 0x1549a966) { info = { start: o, body, end: body + size.value, sizeField: o + idLen, sizeLen: size.length, sizeValue: size.value }; break; }
    if (size.unknown) break;
    o = body + size.value;
  }
  if (!info) return buf;

  let scaleNs = 1_000_000;
  let durEl = null;
  let p = info.body;
  while (p < info.end) {
    const { id, length: idLen } = readId(buf, p);
    const size = readVint(buf, p + idLen);
    if (!size || size.unknown) break;
    const body = p + idLen + size.length;
    if (id === 0x2ad7b1) {
      scaleNs = 0;
      for (let i = 0; i < size.value; i++) scaleNs = scaleNs * 256 + buf[body + i];
    } else if (id === 0x4489) {
      durEl = { body, size: size.value };
    }
    p = body + size.value;
  }
  const durationUnits = (durationSec * 1e9) / scaleNs;

  if (durEl) {
    const out = new Uint8Array(buf);
    const dv = new DataView(out.buffer, out.byteOffset);
    if (durEl.size === 4) dv.setFloat32(durEl.body, durationUnits);
    else if (durEl.size === 8) dv.setFloat64(durEl.body, durationUnits);
    return out;
  }
  // 插入 Duration 元素（id 4489 + size 88 + float64 共 11 字节），Info 大小同宽改写
  const insert = new Uint8Array(11);
  insert[0] = 0x44; insert[1] = 0x89; insert[2] = 0x88;
  new DataView(insert.buffer).setFloat64(3, durationUnits);
  const out = new Uint8Array(buf.length + insert.length);
  out.set(buf.subarray(0, info.end), 0);
  out.set(insert, info.end);
  out.set(buf.subarray(info.end), info.end + insert.length);
  // Info size 字段保持原字节宽，值 +11（须仍装得下）
  const newSize = info.sizeValue + insert.length;
  const maxForWidth = Math.pow(2, 7 * info.sizeLen) - 2;
  if (newSize > maxForWidth) return buf;
  let v = newSize;
  for (let i = info.sizeLen - 1; i >= 0; i--) { out[info.sizeField + i] = v & 0xff; v = Math.floor(v / 256); }
  out[info.sizeField] |= 0x80 >> (info.sizeLen - 1);
  return out;
}
