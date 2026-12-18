// 浏览器本地导出：优先 WebCodecs 离线逐帧编码（不受切标签页影响），
// 不支持时回退 Canvas captureStream + MediaRecorder 实时录制。
// 图片与音频不离开本机。
import { scheduleFrame } from "./frame-scheduler.js";
import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4Target } from "../vendor/mp4-muxer/mp4-muxer.mjs";
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmTarget } from "../vendor/webm-muxer/webm-muxer.mjs";

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function pickMimeType(hasAudio = true, format = "auto") {
  if (typeof MediaRecorder === "undefined") return null;
  let candidates = hasAudio
    ? MIME_CANDIDATES
    : MIME_CANDIDATES.filter((m) => !m.includes("mp4a") && !m.includes("opus"));
  if (format === "mp4" || format === "webm")
    candidates = candidates.filter((m) => m.includes(`video/${format}`));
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
  const duration = opts.duration ?? opts.template.durationFor?.(opts.state) ?? opts.template.duration;
  if (!(duration > 0)) throw new Error("视频总时长为 0，至少启用一段场景再导出。");
  // 输出格式：auto 现有逻辑（MP4 优先）；mp4/webm 按选择走，浏览器不支持时提示并回退自动
  let format = ["mp4", "webm"].includes(opts.format) ? opts.format : "auto";
  if (opts.transparent && format === "mp4") {
    // MP4 无 Alpha 通道：自动切黑底并提示，不假装透明
    opts.onNotice?.("MP4 不支持透明背景，已自动切换为黑底导出；要保留透明请选 WebM 或自动。");
    opts = { ...opts, transparent: false,
      state: { ...opts.state, lyrics: { ...opts.state.lyrics, background: "black" } } };
  }
  let plan = opts.method === "realtime" ? null : await offlinePlan({ ...opts, format });
  if (!opts.transparent && format !== "auto" && opts.method !== "realtime" && !plan) {
    if (pickMimeType(!!opts.audioBlob, format)) {
      opts.onNotice?.(`当前浏览器不支持离线编码 ${format.toUpperCase()}，改走实时录制同格式，请勿操作浏览器。`);
    } else {
      opts.onNotice?.(`当前浏览器不支持 ${format.toUpperCase()} 导出，已回退自动格式。`);
      format = "auto";
      plan = await offlinePlan({ ...opts, format });
    }
  }
  if (!opts.transparent && format !== "auto" && opts.method === "realtime" &&
      !pickMimeType(!!opts.audioBlob, format)) {
    opts.onNotice?.(`当前浏览器不支持实时录制 ${format.toUpperCase()}，已回退自动格式。`);
    format = "auto";
  }
  opts = { ...opts, format };
  if (opts.transparent && !plan?.alpha) {
    // 离线 VP9 Alpha（alpha:'keep'）多数浏览器不支持；改走实时 MediaRecorder
    // WebM VP9，Canvas 透明通道会写入 AlphaMode。两者都不行才回退黑底，不假装透明。
    if (typeof MediaRecorder !== "undefined" &&
        ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp9"].some((m) => MediaRecorder.isTypeSupported(m))) {
      opts.onNotice?.("透明背景使用实时录制导出 WebM Alpha，请勿操作浏览器。");
      plan = null;
    } else {
      opts.onNotice?.("当前浏览器不支持透明 WebM Alpha 导出，已回退黑底导出。");
      opts = { ...opts, transparent: false,
        state: { ...opts.state, lyrics: { ...opts.state.lyrics, background: "black" } } };
      plan = opts.method === "realtime" ? null : await offlinePlan({ ...opts, format });
    }
  }
  if (plan) {
    opts.onMode?.("offline");
    try {
      return await exportOffline({ ...opts, duration, plan });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      // 离线编码在个别浏览器报错/卡死时回退实时导出
      if (opts.transparent) {
        opts.onNotice?.("透明 WebM 离线编码失败，改走实时录制 WebM Alpha。");
      } else if (format !== "auto" && !pickMimeType(!!opts.audioBlob, format)) {
        opts.onNotice?.(`离线编码失败且浏览器不支持实时录制 ${format.toUpperCase()}，已回退自动格式实时导出。`);
        opts = { ...opts, format: "auto" };
      }
      opts.onMode?.("realtime");
    }
  }
  opts.onMode?.("realtime");
  return exportRealtime({ ...opts, duration });
}

// 离线方案按优先级：MP4(H.264+AAC) → WebM(VP9+Opus)；都不支持才回退实时
async function offlinePlan({ audioBlob, width, height, template, transparent, format = "auto" }) {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  if (audioBlob && typeof AudioEncoder === "undefined") return null;
  const fps = template.fps || 30;
  const plans = transparent ? [
    { kind: "webm", mime: "video/webm", alpha: true,
      video: { codec: "vp09.00.10.08", width, height, bitrate: width >= 1920 ? 16_000_000 : 8_000_000, framerate: fps, alpha: "keep" },
      audio: { codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 } },
  ] : [
    { kind: "mp4", mime: "video/mp4",
      video: { codec: width >= 1920 ? "avc1.640028" : "avc1.64001f", width, height, bitrate: width >= 1920 ? 16_000_000 : 8_000_000, framerate: fps },
      audio: { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 } },
    { kind: "webm", mime: "video/webm",
      video: { codec: "vp09.00.10.08", width, height, bitrate: width >= 1920 ? 16_000_000 : 8_000_000, framerate: fps },
      audio: { codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 } },
  ];
  const wanted = transparent || format === "auto" ? plans : plans.filter((pl) => pl.kind === format);
  for (const plan of wanted) {
    try {
      if (!(await VideoEncoder.isConfigSupported(plan.video)).supported) continue;
      if (audioBlob && !(await AudioEncoder.isConfigSupported(plan.audio)).supported) continue;
      return plan;
    } catch { /* 试下一个 */ }
  }
  return null;
}

// MessageChannel 让出主线程：隐藏标签页里 setTimeout 会被节流到 1s，MessageChannel 不会
const yieldTask = () => new Promise((r) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => r();
  ch.port2.postMessage(0);
});

async function exportOffline(opts) {
  const { canvas, template, state, audioBlob, audioMode, volume = 1, width, height, duration, onProgress, signal, plan } = opts;
  const fps = template.fps || 30;
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const prevW = canvas.width, prevH = canvas.height;
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  let videoEncoder, audioEncoder;
  try {
    const muxer = plan.kind === "mp4"
      ? new Mp4Muxer({
          target: new Mp4Target(),
          video: { codec: "avc", width, height },
          ...(audioBlob ? { audio: { codec: "aac", sampleRate: 48000, numberOfChannels: 2 } } : {}),
          fastStart: "in-memory",
          firstTimestampBehavior: "offset",
        })
      : new WebmMuxer({
          target: new WebmTarget(),
          video: { codec: "V_VP9", width, height, frameRate: fps, ...(plan.alpha ? { alpha: true } : {}) },
          ...(audioBlob ? { audio: { codec: "A_OPUS", sampleRate: 48000, numberOfChannels: 2 } } : {}),
          firstTimestampBehavior: "offset",
        });
    let encErr = null;
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encErr = e; },
    });
    videoEncoder.configure(plan.video);
    if (audioBlob) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => { encErr = e; },
      });
      audioEncoder.configure(plan.audio);
      const rendered = await renderAudioOffline(audioBlob, audioMode, volume, duration, signal);
      encodeAudio(audioEncoder, rendered);
    }
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException("已取消导出", "AbortError");
      if (encErr) throw encErr;
      template.render(ctx, Math.min(i / fps, duration), state, width, height);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(i * 1e6 / fps),
        duration: Math.round(1e6 / fps),
      });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      onProgress?.((i + 1) / totalFrames);
      while (videoEncoder.encodeQueueSize > 8) await yieldTask();
      if (i % 4 === 3) await yieldTask();
    }
    await videoEncoder.flush();
    if (audioEncoder) await audioEncoder.flush();
    if (encErr) throw encErr;
    muxer.finalize();
    return { blob: new Blob([muxer.target.buffer], { type: plan.mime }), mime: plan.mime };
  } finally {
    try { videoEncoder?.close(); } catch {}
    try { audioEncoder?.close(); } catch {}
    canvas.width = prevW; canvas.height = prevH;
  }
}

async function renderAudioOffline(audioBlob, audioMode, volume, duration, signal) {
  const probe = new OfflineAudioContext(2, 48000, 48000);
  const buf = await probe.decodeAudioData(await audioBlob.arrayBuffer());
  if (signal?.aborted) throw new DOMException("已取消导出", "AbortError");
  const off = new OfflineAudioContext(2, Math.ceil(duration * 48000), 48000);
  const source = off.createBufferSource();
  source.buffer = buf;
  source.loop = audioMode === "loop" && buf.duration < duration;
  const gain = off.createGain();
  gain.gain.value = volume;
  const fadeStart = Math.max(0, duration - 0.5);
  gain.gain.setValueAtTime(volume, fadeStart);
  gain.gain.linearRampToValueAtTime(0, duration);
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -3; comp.ratio.value = 12;
  source.connect(gain).connect(comp).connect(off.destination);
  source.start();
  return off.startRendering();
}

function encodeAudio(encoder, buffer) {
  const sr = buffer.sampleRate, total = buffer.length, chunkFrames = 1024;
  const left = buffer.getChannelData(0), right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  for (let off = 0; off < total; off += chunkFrames) {
    const n = Math.min(chunkFrames, total - off);
    const data = new Float32Array(n * 2);
    data.set(left.subarray(off, off + n), 0);
    data.set(right.subarray(off, off + n), n);
    const ad = new AudioData({
      format: "f32-planar", sampleRate: sr, numberOfFrames: n, numberOfChannels: 2,
      timestamp: Math.round(off * 1e6 / sr), data,
    });
    encoder.encode(ad);
    ad.close();
  }
}

async function exportRealtime(opts) {
  const { canvas, template, state, audioBlob, audioMode, volume = 1, width, height, duration, onProgress, signal } = opts;
  // 透明模式强制 WebM VP9（带 AlphaMode），其余按常规候选
  const mime = opts.transparent
    ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp9", "video/webm"]
        .find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m))
    : pickMimeType(!!audioBlob, opts.format || "auto"); // 无音频时导出无音轨视频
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
