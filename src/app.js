// 视频合成工具 UI：选模板 → 导入图片 → 音频/文字 → 预览 → 导出。
import { templates, getTemplate } from "../templates/registry.js";
import { exportVideo, extensionFor } from "./exporter.js";
import { scheduleFrame } from "./frame-scheduler.js";
import { parseLyrics, withEnds } from "./lyrics.js";


const $ = (id) => document.getElementById(id);
// 滑杆填充百分比（配合 CSS --fill，满格顶满右端）
function paintRange(el) {
  if (!el) return;
  const min = Number(el.min || 0), max = Number(el.max || 100);
  const pct = max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 0;
  el.style.setProperty("--fill", `${Math.min(100, Math.max(0, pct))}%`);
}
document.querySelectorAll('input[type="range"]').forEach((el) => {
  paintRange(el);
  el.addEventListener("input", () => paintRange(el));
});
const canvas = $("preview");
const ctx = canvas.getContext("2d");
const audioEl = $("audioEl");
// 预览音量：经 WebAudio 增益（可超过 100%），压缩器防爆音
let previewGain = null;
function ensurePreviewGain() {
  if (previewGain) return previewGain;
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const src = ac.createMediaElementSource(audioEl);
  const gain = ac.createGain();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -3; comp.ratio.value = 12;
  src.connect(gain).connect(comp).connect(ac.destination);
  previewGain = { ac, gain };
  return previewGain;
}
function applyVolume() {
  const v = Number($("volume").value);
  $("volumeLabel").textContent = `${v}%`;
  if (previewGain) previewGain.gain.gain.value = v / 100;
}
$("volume").addEventListener("input", () => { ensurePreviewGain(); applyVolume(); });

const app = {
  template: templates[0],
  // slotId -> { img, url, name, w, h }
  images: {},
  texts: {},
  audio: { blob: null, url: null, name: "", isDefault: true, duration: null },
  playing: false,
  playT0: 0, // performance.now() - 当前播放位置
  position: 0,
  cancelTick: null, // 取消下一帧调度（见 frame-scheduler.js）
  scrubbing: false, // 用户正拖动进度条时，播放循环不回写滑块位置
  segmentDurations: [],
  segmentDisabled: [], // 禁用 = 该场景整段删除，时长不计入总时长
  segmentOrder: [], // 播放顺序：段下标排列，拖动场景列表调整
  lyrics: { lines: [], offset: 0, position: "bottom", direction: "horizontal", background: "transparent", fontScale: 100, fontFamily: "sans", bold: true, italic: false, letterSpacing: 0, marginX: 0, marginY: 0, color: "#ffffff" },
  exporting: false,
  exportAbort: null,
};

function totalDuration() {
  return app.template.durationFor
    ? app.template.durationFor({
        segmentDurations: app.segmentDurations, segmentDisabled: app.segmentDisabled, segmentOrder: app.segmentOrder,
        lyrics: app.lyrics, audioDuration: app.audio.duration,
      })
    : app.template.duration;
}

function renderState() {
  const images = {};
  for (const [id, entry] of Object.entries(app.images)) images[id] = entry.img;
  return { images, texts: app.texts, segmentDurations: app.segmentDurations, segmentDisabled: app.segmentDisabled, segmentOrder: app.segmentOrder, lyrics: app.lyrics, audioDuration: app.audio.duration };
}

function drawAt(t) {
  app.position = Math.min(Math.max(t, 0), totalDuration());
  app.template.render(ctx, app.position, renderState(), canvas.width, canvas.height);
  // 拖动进度条期间不回写滑块，否则每帧把滑块拽回播放位置，看起来像卡住拖不动
  if (!app.scrubbing) { $("seek").value = String(app.position); paintRange($("seek")); }
  $("timeLabel").textContent =
    `${app.position.toFixed(1)} / ${totalDuration().toFixed(1)}s`;
}

// ---------- 模板选择 ----------
function renderTemplateList() {
  const list = $("templateList");
  list.innerHTML = "";
  for (const tpl of templates) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "template-card" + (tpl.id === app.template.id ? " selected" : "");
    btn.innerHTML = `
      <img src="${tpl.cover}" alt="" />
      <span class="template-meta">
        <strong>${tpl.name}</strong>
        <p>${tpl.description}</p>
        ${tpl.id === app.template.id ? '<span class="template-badge">已选择</span>' : ""}
      </span>`;
    btn.addEventListener("click", () => selectTemplate(tpl.id));
    // 作者链接放在卡片按钮之外，避免嵌套点击冲突
    const wrap = document.createElement("div");
    wrap.className = "template-card-wrap";
    wrap.appendChild(btn);
    if (tpl.author) {
      const a = document.createElement("a");
      a.className = "template-author";
      a.href = tpl.author.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = `作者 ${tpl.author.name} ↗`;
      wrap.appendChild(a);
    }
    list.appendChild(wrap);
  }
}

async function loadDefaultImages(template) {
  // 默认图：打开即可预览接近原片的效果，逐张导入即可替换
  await Promise.all(
    template.slots.map(async (slot) => {
      if (!slot.defaultImage || app.images[slot.id]) return;
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = slot.defaultImage;
        });
        await img.decode?.().catch(() => {}); // 确保 naturalWidth/Height 已就绪再记录尺寸
        if (app.template !== template || app.images[slot.id]) return;
        app.images[slot.id] = {
          img, url: slot.defaultImage, name: "默认图",
          w: img.naturalWidth, h: img.naturalHeight, isDefault: true,
          original: { img, url: slot.defaultImage, w: img.naturalWidth, h: img.naturalHeight },
          crop: null,
        };
      } catch {
        /* 默认图加载失败时保留占位画面 */
      }
    })
  );
  if (app.template === template) renderSlots();
}

async function selectTemplate(id) {
  if (app.initialized && app.template.id === id) return; // 已选中再点不重置（首次初始化除外）
  const poster = $("poster");
  const tpl0 = templates.find((t) => t.id === id);
  if (poster && tpl0) { poster.src = tpl0.poster || tpl0.cover; poster.hidden = false; }
  stopPlayback();
  app.initialized = true;
  app.template = getTemplate(id);
  app.images = {};
  app.texts = Object.fromEntries(app.template.texts.map((t) => [t.id, t.default]));
  app.segmentDurations = (app.template.segments || []).map((seg) => seg.defaultDuration);
  app.segmentDisabled = (app.template.segments || []).map(() => false);
  app.segmentOrder = (app.template.segments || []).map((_, i) => i);
  $("seek").max = String(totalDuration()); paintRange($("seek"));
  const isLyrics = !!app.template.lyrics;
  $("lyricsPanel").hidden = !isLyrics;
  $("imagesPanel").hidden = isLyrics;
  $("replaceProgress").hidden = isLyrics;
  updateCheckerboard();
  updateExportFormatNote();
  $("audioHint").textContent = app.template.audioHint ||
    "请自行准备有授权的音频。支持格式：MP3、WAV、OGG、Opus、FLAC。建议使用 Chrome 或 Edge 浏览器，兼容性最佳。";
  renderTemplateList();
  renderSlots();
  renderSegmentFields();
  renderTextFields();
  await loadDefaultImages(app.template);
  await setDefaultAudio();
  drawAt(0);
}

// ---------- 图片槽位 ----------
function slotStatus(slot) {
  const entry = app.images[slot.id];
  if (!entry) return { cls: "", text: "未导入，预览使用占位画面" };
  if (entry.isDefault && !entry.crop) return { cls: "", text: `默认图 ${entry.w}×${entry.h} · 点击可替换` };
  const ratio = entry.w / entry.h;
  const target = slot.recommended.w / slot.recommended.h;
  const notes = [];
  if (entry.w < slot.minimum.w || entry.h < slot.minimum.h)
    notes.push(`小于最低 ${slot.minimum.w}×${slot.minimum.h}，导出会发糊`);
  if (Math.abs(ratio - target) / target > 0.06)
    notes.push("比例与建议不合，会居中裁切，可点「裁剪」选区域");
  const label = entry.crop ? "已裁剪" : entry.isDefault ? "默认图" : "已导入";
  return notes.length
    ? { cls: "warn", text: `${label} ${entry.w}×${entry.h} · ${notes.join("；")}` }
    : { cls: "ok", text: `${label} ${entry.w}×${entry.h} ✓` };
}

function renderSlots() {
  const wrap = $("slotList");
  wrap.innerHTML = "";
  const groups = [...new Set(app.template.slots.map((s) => s.group))];
  groups.forEach((group, gi) => {
    const title = document.createElement("h3");
    title.className = "slot-group-title";
    title.textContent = `3.${gi + 1} ${group}`; // 子场景从属编号，与主步骤区分
    wrap.appendChild(title);
    const grid = document.createElement("div");
    grid.className = "slot-grid";
    for (const slot of app.template.slots.filter((s) => s.group === group)) {
      grid.appendChild(slotCard(slot));
    }
    wrap.appendChild(grid);
  });
  updateSlotSummary();
}

function updateSlotSummary() {
  const total = app.template.slots.length;
  const filled = Object.values(app.images).filter((e) => !e.isDefault).length;
  const pct = total ? Math.round((filled / total) * 100) : 0;
  $("replaceProgressText").textContent = `已替换 ${filled} / ${total} · ${pct}%`;
  $("replaceProgressBar").style.width = `${pct}%`;
  const recs = [...new Set(app.template.slots.map((s) => `${s.recommended.w}×${s.recommended.h}`))];
  $("slotSummary").textContent =
    `共 ${total} 张，已替换 ${filled} 张，其余为默认图。建议尺寸 ${recs.join(" / ")}（裁剪框按每个场景的建议尺寸比例）；点缩略图或拖放图片到卡片上替换；拖照片右下角「⇄ 移位」到目标卡片可插入排序，中间照片按顺序顺移（场景顺序不变）。`;
}

function ratioMismatch(slot, entry) {
  if (!entry) return false;
  const target = slot.recommended.w / slot.recommended.h;
  return Math.abs(entry.w / entry.h - target) / target > 0.06;
}
function revokeEntryUrls(entry) {
  if (!entry) return;
  const urls = new Set([entry.url, entry.original?.url].filter((u) => u?.startsWith("blob:")));
  urls.forEach((u) => URL.revokeObjectURL(u));
}
function slotCard(slot) {
  const entry = app.images[slot.id];
  const status = slotStatus(slot);
  const card = document.createElement("div");
  card.className = "slot-card";
  card.dataset.slotId = slot.id;
  card.innerHTML = `
    <div class="slot-thumb" title="点击导入图片">
      ${entry ? `<img src="${entry.url}" alt="" loading="lazy" decoding="async" />` : `<span class="thumb-empty">点击导入</span>`}
      ${entry ? `<button type="button" class="photo-drag-handle" title="拖到目标卡片插入排序，中间照片顺移（场景顺序不变）" aria-label="拖动排序${slot.label}的照片">⇄ 移位</button>` : ""}
    </div>
    <div class="slot-label">${slot.label}</div>
    <div class="slot-size">建议 ${slot.recommended.w}×${slot.recommended.h} · 最低 ${slot.minimum.w}×${slot.minimum.h}</div>
    <div class="slot-hint">${slot.hint}</div>
    <div class="slot-status ${status.cls}">${status.text}</div>
    <div class="slot-segment"></div>
    <div class="slot-actions">
      <button type="button" class="btn btn-ghost" data-act="pick">${entry ? "替换" : "导入"}</button>
      ${entry ? `<button type="button" class="btn btn-ghost${ratioMismatch(slot, entry) ? " crop-warn-btn" : ""}" data-act="crop">${ratioMismatch(slot, entry) ? "裁剪 · 比例不合" : "裁剪"}</button>` : ""}
      ${entry?.crop ? `<button type="button" class="btn btn-ghost" data-act="restore">恢复原图</button>` : ""}
      ${entry ? `<button type="button" class="btn btn-ghost" data-act="remove">移除</button>` : ""}
    </div>`;

  // 本段时长与转场开关放在每个场景卡片下（与空间版一致）
  const segIndex = app.template.slots.indexOf(slot);
  const seg = (app.template.segments || [])[segIndex];
  if (seg) {
    const wrap = card.querySelector(".slot-segment");
    wrap.dataset.index = String(segIndex);
    const durRow = document.createElement("label");
    durRow.className = "slot-duration";
    durRow.innerHTML = `<span>本段时长</span>`;
    const input = document.createElement("input");
    input.type = "number"; input.min = "0.3"; input.max = "30"; input.step = "0.1";
    input.value = String(app.segmentDurations[segIndex] ?? seg.defaultDuration);
    input.setAttribute("aria-label", `${seg.label}时长（秒）`);
    input.addEventListener("change", () => {
      const v = Math.min(30, Math.max(0.3, Number(input.value) || seg.defaultDuration));
      input.value = String(v);
      app.segmentDurations[segIndex] = v;
      onDurationsChanged();
    });
    const unit = document.createElement("span");
    unit.textContent = "秒";
    durRow.append(input, unit);
    const toggleRow = document.createElement("div");
    toggleRow.className = "slot-toggle-row";
    toggleRow.innerHTML = `<span>转场动画</span>`;
    const toggle = document.createElement("label");
    toggle.className = "segment-toggle";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !app.segmentDisabled[segIndex];
    cb.setAttribute("aria-label", `${seg.label}场景启用`);
    const toggleText = document.createElement("span");
    toggleText.className = "segment-toggle-text";
    toggle.append(cb, toggleText);
    cb.addEventListener("change", () => {
      const active = app.segmentDisabled.filter((d) => !d).length;
      if (!cb.checked && active <= 1) { cb.checked = true; return; }
      app.segmentDisabled[segIndex] = !cb.checked;
      refreshSegmentStates();
      onDurationsChanged();
    });
    toggleRow.appendChild(toggle);
    wrap.append(durRow, toggleRow);
  }

  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.addEventListener("change", () => {
      if (input.files[0]) importImage(slot, input.files[0]);
    });
    input.click();
  };
  card.querySelector(".slot-thumb").addEventListener("click", (e) => {
    if (Date.now() - photoDragEndedAt < 300) return; // 刚拖完移位，不触发导入
    if (e.target.closest(".photo-drag-handle")) return;
    pick();
  });
  card.querySelector(".photo-drag-handle")?.addEventListener("pointerdown", (e) => startPhotoDrag(e, slot, card));
  card.querySelector('[data-act="pick"]').addEventListener("click", pick);
  card.querySelector('[data-act="crop"]')?.addEventListener("click", () => openCrop(slot));
  card.querySelector('[data-act="restore"]')?.addEventListener("click", () => restoreOriginal(slot));
  card.querySelector('[data-act="remove"]')?.addEventListener("click", () => {
    revokeEntryUrls(app.images[slot.id]);
    delete app.images[slot.id];
    renderSlots();
    drawAt(app.position);
  });
  card.addEventListener("dragover", (e) => {
    e.preventDefault();
    card.classList.add("dragover");
  });
  card.addEventListener("dragleave", () => card.classList.remove("dragover"));
  card.addEventListener("drop", (e) => {
    e.preventDefault();
    card.classList.remove("dragover");
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
    if (file) importImage(slot, file);
  });
  return card;
}



// ---------- 拖动边缘自动滚动（场景排序 / 照片移位共用） ----------
// 宽屏右侧 .controls 是内层滚动容器，手机端是页面滚动；旧实现只
// window.scrollBy 且只在 pointermove 时触发，宽屏滚不动、按住不动也不滚。
// 这里用 rAF 持续滚动：找锚点元素的可滚动祖先（找不到用页面），
// 指针进入容器上下 80px 边缘区开始滚，越靠近边缘越快（4~16px/帧）。
// 滚动后回调 onTick 让拖动逻辑按新位置重算落点；拖动中滚轮手动转发到容器。
function createDragAutoScroll(anchor, onTick, getBounds) {
  const EDGE = 80, MIN_SPEED = 4, MAX_SPEED = 16;
  let pointer = null, raf = 0, stopped = false;
  const scrollers = () => {
    const list = [];
    for (let el = anchor.parentElement; el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1)
        list.push(el);
    }
    list.push(document.scrollingElement);
    return list;
  };
  // 钳制范围：第一个元素顶部对齐容器内容顶部、最后一个元素底部对齐容器内容底部，
  // 到界后不再继续滚（否则向上会滚到列表上方的内容）。宽屏容器是 .controls
  //（padding 16），手机端是页面（padding 0），两种都按实际 rect/padding 算。
  const scrollRange = (el) => {
    const b = getBounds?.();
    if (!b?.first || !b?.last) return null;
    const isDoc = el === document.scrollingElement;
    const rect = isDoc ? { top: 0 } : el.getBoundingClientRect();
    const cs = isDoc ? null : getComputedStyle(el);
    const padT = cs ? parseFloat(cs.paddingTop) || 0 : 0;
    const padB = cs ? parseFloat(cs.paddingBottom) || 0 : 0;
    const borderT = isDoc ? 0 : el.clientTop || 0;
    const fr = b.first.getBoundingClientRect();
    const lr = b.last.getBoundingClientRect();
    const firstTop = fr.top - rect.top - borderT + el.scrollTop;
    const lastBottom = lr.bottom - rect.top - borderT + el.scrollTop;
    const viewH = isDoc ? innerHeight : el.clientHeight;
    return { min: firstTop - padT, max: lastBottom - viewH + padB };
  };
  const clampScroll = (el, delta) => {
    const before = el.scrollTop;
    const range = scrollRange(el);
    let next = before + delta;
    if (range) {
      if (range.max <= range.min) return before; // 列表一屏内完整可见，不用滚
      // 已在界外（如拖动前手动滚过头）时只许往回滚，不跳变、不继续越界
      if (delta < 0) next = before <= range.min ? before : Math.max(range.min, next);
      else next = before >= range.max ? before : Math.min(range.max, next);
    }
    el.scrollTop = next;
    return el.scrollTop;
  };
  const step = () => {
    raf = 0;
    if (stopped || !pointer) return;
    // 有钳制界时只滚最内层容器：内层到界后若再滚外层页面，
    // 列表上方内容又会被滚出来（第一个场景上边继续向上滚的 bug）。
    const list = getBounds ? scrollers().slice(0, 1) : scrollers();
    for (const el of list) {
      const isDoc = el === document.scrollingElement;
      const rect = isDoc
        ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth }
        : el.getBoundingClientRect();
      const top = Math.max(rect.top, 0), bottom = Math.min(rect.bottom, innerHeight);
      if (pointer.x < rect.left - 40 || pointer.x > rect.right + 40) continue;
      let delta = 0;
      if (pointer.y < top + EDGE)
        delta = -Math.round(MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.min(1, (top + EDGE - pointer.y) / EDGE));
      else if (pointer.y > bottom - EDGE)
        delta = Math.round(MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.min(1, (pointer.y - (bottom - EDGE)) / EDGE));
      if (!delta) continue;
      const before = el.scrollTop;
      if (clampScroll(el, delta) !== before) { onTick(pointer); break; }
      // 该容器已到界/顶/底；有钳制界时不外溢到外层容器
    }
    raf = requestAnimationFrame(step);
  };
  const onWheel = (ev) => {
    if (!pointer) return;
    // 指针捕获期间滚轮不一定落到滚动容器上，手动转发，避免拖动中滚不动
    ev.preventDefault(); // 只手动转发，避免与原生滚动叠加双倍
    const el = scrollers()[0];
    if (el && clampScroll(el, ev.deltaY) !== undefined) onTick(pointer);
  };
  addEventListener("wheel", onWheel, { passive: false });
  return {
    update(x, y) {
      pointer = { x, y };
      if (!raf && !stopped) raf = requestAnimationFrame(step);
    },
    stop() {
      stopped = true; pointer = null;
      if (raf) cancelAnimationFrame(raf);
      removeEventListener("wheel", onWheel);
    },
  };
}

// ---------- 照片拖动移位（与场景顺序拖动隔离） ----------
// 只认槽位卡片缩略图右下角的「⇄ 移位」手柄；场景拖动只认场景列表的 ⠿ 手柄，
// 两套 pointer 处理互不监听对方区域，不会互相触发。语义：插入移位——
// 第5张拖到第1张，1234 按顺序下移一位（往后拖则中间照片前移）；
// 空槽位同样参与顺移。照片的原图/裁剪状态随照片走，场景顺序不动。
let photoDragEndedAt = 0;
function startPhotoDrag(e, slot, card) {
  e.preventDefault();
  e.stopPropagation();
  const handle = e.currentTarget;
  const startX = e.clientX, startY = e.clientY;
  let dragging = false, ghost = null, targetCard = null, lastEv = null, finished = false;
  handle.setPointerCapture?.(e.pointerId);
  const autoScroll = createDragAutoScroll(card, () => { if (lastEv) onMove(lastEv, true); }, () => {
    const cards = document.querySelectorAll(".slot-card");
    return { first: cards[0], last: cards[cards.length - 1] };
  });
  const clearTarget = () => {
    targetCard?.classList.remove("photo-drop-target");
    targetCard = null;
  };
  const onMove = (ev, fromScroll = false) => {
    if (finished) return;
    lastEv = ev;
    if (!fromScroll) autoScroll.update(ev.clientX, ev.clientY);
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return; // 阈值防误触/滚动
      dragging = true;
      card.classList.add("photo-dragging");
      const img = card.querySelector(".slot-thumb img");
      if (img) {
        ghost = img.cloneNode();
        ghost.className = "photo-drag-ghost";
        document.body.appendChild(ghost);
      }
    }
    if (ghost) {
      ghost.style.left = `${ev.clientX - 36}px`;
      ghost.style.top = `${ev.clientY - 20}px`;
    }
    // 目标判定只看槽位卡片，场景列表不在其中
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    const over = el?.closest?.(".slot-card");
    if (over !== targetCard) {
      clearTarget();
      if (over && over !== card) {
        targetCard = over;
        targetCard.classList.add("photo-drop-target");
      }
    }
    // 移到空白/无效区域时跟随图变淡缩小，明确松手会取消，不出现孤立大图
    ghost?.classList.toggle("photo-drag-ghost-invalid", !targetCard);
  };
  const onUp = (ev) => {
    if (finished) return;
    finished = true;
    const cancelled = ev?.type !== "pointerup";
    autoScroll.stop();
    handle.removeEventListener("pointermove", onMove);
    handle.removeEventListener("pointerup", onUp);
    handle.removeEventListener("pointercancel", onUp);
    removeEventListener("pointerup", onUp, true);
    removeEventListener("pointercancel", onUp, true);
    removeEventListener("blur", onUp);
    document.removeEventListener("visibilitychange", onVis);
    removeEventListener("keydown", onKey, true);
    ghost?.remove();
    card.classList.remove("photo-dragging");
    const targetId = targetCard?.dataset.slotId;
    clearTarget();
    if (!dragging) return;
    photoDragEndedAt = Date.now();
    if (!cancelled && targetId && targetId !== slot.id) {
      // 插入移位：取出被拖照片插入目标位置，中间照片按顺序顺移一位
      const ids = app.template.slots.map((sl) => sl.id);
      const from = ids.indexOf(slot.id), to = ids.indexOf(targetId);
      if (from >= 0 && to >= 0) {
        const entries = ids.map((id) => app.images[id]);
        const [moved] = entries.splice(from, 1);
        entries.splice(to, 0, moved);
        ids.forEach((id, i) => {
          if (entries[i]) app.images[id] = entries[i]; else delete app.images[id];
        });
        renderSlots(); // 比例提示/裁剪状态按新槽位重算
        drawAt(app.position);
      }
    }
  };
  const onVis = () => { if (document.hidden) onUp({ type: "cancel" }); };
  const onKey = (ev) => { if (ev.key === "Escape") onUp({ type: "cancel" }); };
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
  // 兜底：松手在窗口/iframe 外、失焦、切后台时 handle 可能收不到 pointerup，
  // 幽灵图与目标高亮会残留；window 级监听 + blur/visibility/Esc 一并清理
  addEventListener("pointerup", onUp, true);
  addEventListener("pointercancel", onUp, true);
  addEventListener("blur", onUp);
  document.addEventListener("visibilitychange", onVis);
  addEventListener("keydown", onKey, true);
}

async function importImage(slot, file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
  await img.decode?.().catch(() => {});
  revokeEntryUrls(app.images[slot.id]);
  app.images[slot.id] = {
    img,
    url,
    name: file.name,
    w: img.naturalWidth,
    h: img.naturalHeight,
    original: { img, url, w: img.naturalWidth, h: img.naturalHeight },
    crop: null,
  };
  renderSlots();
  drawAt(app.position);
}


// ---------- 图片裁剪（基于原图，可反复调整） ----------
let cropState = null; // { slot, rect:{x,y,w,h} 原图比例坐标 0..1 }

// 原图尺寸以 img.naturalWidth/Height 为准：个别环境 onload 时记录到 1×1
// 占位尺寸，会让裁剪框比例和输出尺寸全错，打开裁剪时在此修正。
function origOf(entry) {
  const orig = entry.original || entry;
  const nw = orig.img?.naturalWidth, nh = orig.img?.naturalHeight;
  if (nw > 1 && nh > 1 && (orig.w !== nw || orig.h !== nh)) {
    orig.w = nw; orig.h = nh;
    if (!entry.crop) { entry.w = nw; entry.h = nh; }
  }
  return orig;
}

function maxCropRect(slot, orig) {
  const target = slot.recommended.w / slot.recommended.h;
  let w = 1, h = (orig.w / target) / orig.h;
  if (h > 1) { h = 1; w = (orig.h * target) / orig.w; }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}
function clampCropRect(r) {
  r.w = Math.min(r.w, 1); r.h = Math.min(r.h, 1);
  r.x = Math.min(Math.max(r.x, 0), 1 - r.w);
  r.y = Math.min(Math.max(r.y, 0), 1 - r.h);
  return r;
}
function cropOutputSize(slot, orig, r) {
  const cw = r.w * orig.w, ch = r.h * orig.h;
  if (cw >= slot.recommended.w && ch >= slot.recommended.h)
    return { w: slot.recommended.w, h: slot.recommended.h, full: true, cw, ch };
  return { w: Math.max(1, Math.round(cw)), h: Math.max(1, Math.round(ch)), full: false, cw, ch };
}
function openCrop(slot) {
  const entry = app.images[slot.id];
  if (!entry) return;
  const orig = origOf(entry);
  cropState = { slot, rect: entry.crop ? { ...entry.crop } : maxCropRect(slot, orig) };
  $("cropTitle").textContent = `裁剪 · ${slot.label}`;
  const cropImg = $("cropImg");
  cropImg.onload = () => {
    if (!cropState || cropState.slot !== slot) return;
    // cropImg 实际加载尺寸为准再修正一次（entry 记录异常时兜底）
    if (cropImg.naturalWidth > 1 && cropImg.naturalHeight > 1 &&
        (orig.w !== cropImg.naturalWidth || orig.h !== cropImg.naturalHeight)) {
      orig.w = cropImg.naturalWidth; orig.h = cropImg.naturalHeight;
      if (!entry.crop) {
        entry.w = orig.w; entry.h = orig.h;
        cropState.rect = maxCropRect(slot, orig);
      }
    }
    updateCropBox();
  };
  cropImg.src = orig.url;
  if (cropImg.complete && cropImg.naturalWidth > 1) cropImg.onload();
  $("cropOverlay").hidden = false;
  document.body.style.overflow = "hidden";
  requestAnimationFrame(updateCropBox);
}
function closeCrop() {
  $("cropOverlay").hidden = true;
  document.body.style.overflow = "";
  cropState = null;
}
function updateCropBox() {
  if (!cropState) return;
  const { slot, rect } = cropState;
  const entry = app.images[slot.id];
  const orig = origOf(entry);
  clampCropRect(rect);
  const box = $("cropBox");
  box.style.left = `${rect.x * 100}%`;
  box.style.top = `${rect.y * 100}%`;
  box.style.width = `${rect.w * 100}%`;
  box.style.height = `${rect.h * 100}%`;
  const max = maxCropRect(slot, orig);
  const pct = Math.round((rect.w / max.w) * 100);
  $("cropZoom").value = String(Math.min(100, Math.max(15, pct))); paintRange($("cropZoom"));
  $("cropZoomLabel").textContent = `${pct}%`;
  const out = cropOutputSize(slot, orig, rect);
  $("cropInfo").textContent =
    `原图 ${orig.w}×${orig.h} · 裁剪框比例锁定 ${slot.recommended.w}×${slot.recommended.h} · ` +
    `输出 ${out.w}×${out.h}` +
    (out.full ? "" : `（裁剪区域实际约 ${Math.round(out.cw)}×${Math.round(out.ch)}px，小于建议尺寸，导出可能发糊）`);
}
function setCropScale(pct) {
  if (!cropState) return;
  const { slot, rect } = cropState;
  const entry = app.images[slot.id];
  const orig = origOf(entry);
  const max = maxCropRect(slot, orig);
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  rect.w = max.w * pct / 100;
  rect.h = max.h * pct / 100;
  rect.x = cx - rect.w / 2;
  rect.y = cy - rect.h / 2;
  updateCropBox();
}
function restoreOriginal(slot) {
  const entry = app.images[slot.id];
  if (!entry?.original) return;
  origOf(entry);
  if (entry.url !== entry.original.url && entry.url.startsWith("blob:"))
    URL.revokeObjectURL(entry.url);
  entry.img = entry.original.img;
  entry.url = entry.original.url;
  entry.w = entry.original.w;
  entry.h = entry.original.h;
  entry.crop = null;
  renderSlots();
  drawAt(app.position);
}
async function confirmCrop() {
  if (!cropState) return;
  const { slot, rect } = cropState;
  const entry = app.images[slot.id];
  const orig = origOf(entry);
  const out = cropOutputSize(slot, orig, rect);
  const canvas = document.createElement("canvas");
  canvas.width = out.w; canvas.height = out.h;
  canvas.getContext("2d").drawImage(
    orig.img, rect.x * orig.w, rect.y * orig.h, rect.w * orig.w, rect.h * orig.h,
    0, 0, out.w, out.h);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const img = new Image();
  await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
  if (entry.url !== orig.url && entry.url.startsWith("blob:")) URL.revokeObjectURL(entry.url);
  entry.img = img; entry.url = url; entry.w = out.w; entry.h = out.h;
  entry.crop = { ...rect };
  closeCrop();
  renderSlots();
  drawAt(app.position);
}
$("cropCancel").addEventListener("click", closeCrop);
$("cropClose").addEventListener("click", closeCrop);
$("cropOverlay").addEventListener("click", (e) => { if (e.target === $("cropOverlay")) closeCrop(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && cropState) closeCrop(); });
$("cropConfirm").addEventListener("click", confirmCrop);
$("cropRestore").addEventListener("click", () => {
  if (!cropState) return;
  const slot = cropState.slot;
  closeCrop();
  restoreOriginal(slot);
});
$("cropZoom").addEventListener("input", (e) => setCropScale(Number(e.target.value)));
$("cropStage").addEventListener("wheel", (e) => {
  if (!cropState) return;
  e.preventDefault();
  const cur = Number($("cropZoom").value);
  setCropScale(Math.min(100, Math.max(15, cur + (e.deltaY < 0 ? 4 : -4))));
}, { passive: false });
// 拖动裁剪框 / 右下角缩放（鼠标+触摸，Pointer Events）
(() => {
  let drag = null;
  const stage = $("cropStage"), box = $("cropBox"), handle = $("cropHandle");
  const pos = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  box.addEventListener("pointerdown", (e) => {
    if (!cropState) return;
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    drag = { mode: e.target === handle ? "resize" : "move", start: pos(e), rect: { ...cropState.rect } };
  });
  box.addEventListener("pointermove", (e) => {
    if (!drag || !cropState) return;
    const p = pos(e), dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    const r = cropState.rect;
    if (drag.mode === "move") {
      r.x = drag.rect.x + dx; r.y = drag.rect.y + dy;
    } else {
      const { slot } = cropState;
      const entry = app.images[slot.id];
      const orig = origOf(entry);
      const max = maxCropRect(slot, orig);
      const scale = Math.min(1, Math.max(0.15,
        Math.max((drag.rect.w + dx) / max.w, (drag.rect.h + dy) / max.h)));
      r.w = max.w * scale; r.h = max.h * scale;
      r.x = drag.rect.x; r.y = drag.rect.y;
    }
    updateCropBox();
  });
  const end = () => { drag = null; };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
})();

$("bulkInput").addEventListener("change", async (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith("image/"));
  e.target.value = "";
  if (!files.length) return;
  // 先填空槽位；都满了则从第一个槽位起按顺序替换
  let targets = app.template.slots.filter((s) => !app.images[s.id]);
  if (!targets.length) targets = app.template.slots;
  for (let i = 0; i < Math.min(files.length, targets.length); i++) {
    await importImage(targets[i], files[i]);
  }
});

// ---------- 音频 ----------
async function setDefaultAudio() {
  const def = app.template.defaultAudio;
  if (!def?.src) {
    // 无默认音乐：静音预览/导出，用户可上传自己的音频
    if (app.audio.url && !app.audio.isDefault) URL.revokeObjectURL(app.audio.url);
    app.audio = { blob: null, url: null, name: "", isDefault: true, duration: null };
    audioEl.pause();
    audioEl.removeAttribute("src");
    audioEl.load();
    $("audioName").textContent = "无默认音乐";
    $("audioInfo").textContent = "可上传自己的音频，预览与导出将带上它";
    $("audioReset").hidden = true;
    if (app.template.lyrics) onDurationsChanged();
    return;
  }
  const blob = await (await fetch(def.src)).blob();
  setAudio(blob, def.name, true);
}

function setAudio(blob, name, isDefault) {
  if (app.audio.url && !app.audio.isDefault) URL.revokeObjectURL(app.audio.url);
  const url = URL.createObjectURL(blob);
  app.audio = { blob, url, name, isDefault, duration: null };
  audioEl.src = url;
  audioEl.loop = false;
  $("audioName").textContent = name;
  $("audioInfo").textContent = isDefault ? "模板自带，可上传自己的音频替换" : "已替换为你的音频";
  $("audioReset").hidden = isDefault;
  audioEl.addEventListener(
    "loadedmetadata",
    () => {
      app.audio.duration = audioEl.duration;
      if (app.template.lyrics) onDurationsChanged();
      const d = audioEl.duration.toFixed(1);
      const v = totalDuration().toFixed(1);
      $("audioInfo").textContent =
        audioEl.duration < totalDuration()
          ? `时长 ${d}s，短于视频 ${v}s，按下方方式补齐`
          : `时长 ${d}s，导出时截取前 ${v}s`;
    },
    { once: true }
  );
}

$("audioInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) setAudio(file, file.name, false);
});
$("audioReset").addEventListener("click", () => setDefaultAudio());

function syncAudioTo(t) {
  if (!app.audio.duration) return;
  const mode = $("audioMode").value;
  if (t < app.audio.duration) {
    audioEl.currentTime = t;
  } else if (mode === "loop") {
    audioEl.currentTime = t % app.audio.duration;
  } else {
    audioEl.pause();
    return;
  }
  if (app.playing) { const g = ensurePreviewGain(); g.ac.resume(); applyVolume(); audioEl.play().catch(() => {}); }
}

// ---------- 可编辑文字 ----------
function renderTextFields() {
  const wrap = $("textFields");
  wrap.innerHTML = "";
  for (const field of app.template.texts) {
    const label = document.createElement("label");
    label.className = "field";
    label.innerHTML = `<span>${field.label}</span>`;
    if (field.hideable) {
      const toggle = document.createElement("label");
      toggle.className = "hide-toggle";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!app.texts[field.id + "Hidden"];
      cb.addEventListener("change", () => {
        app.texts[field.id + "Hidden"] = cb.checked;
        drawAt(app.position);
      });
      toggle.append(cb, document.createTextNode("隐藏"));
      label.querySelector("span").appendChild(toggle);
    }
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = field.maxLength;
    input.value = app.texts[field.id] ?? field.default;
    input.addEventListener("input", () => {
      app.texts[field.id] = input.value;
      drawAt(app.position);
    });
    label.appendChild(input);
    wrap.appendChild(label);
  }
}

// ---------- 转场时长与开关（每段可自定义时长；禁用即删除该场景） ----------
function renderSegmentFields() {
  refreshSegmentStates();
  updateSegmentTotal();
  renderSegmentOrder();
}

// ---------- 场景顺序拖动排序 ----------
function renderSegmentOrder() {
  const panel = $("segmentOrderPanel");
  const list = $("segmentOrderList");
  if (!panel || !list) return;
  const segs = app.template.segments || [];
  panel.hidden = !segs.length;
  $("segmentOrderReset").hidden = !segs.length;
  list.innerHTML = "";
  app.segmentOrder.forEach((segIndex, pos) => {
    const seg = segs[segIndex];
    if (!seg) return;
    const li = document.createElement("li");
    li.className = "segment-order-row" + (app.segmentDisabled[segIndex] ? " is-disabled" : "");
    li.dataset.seg = String(segIndex);
    li.innerHTML = `
      <button type="button" class="segment-drag-handle" aria-label="拖动调整${seg.label}顺序" title="拖动调整顺序">⠿</button>
      <span class="segment-order-pos">${pos + 1}</span>
      <span class="segment-order-label">${seg.label}</span>
      <span class="segment-order-meta">${(app.segmentDurations[segIndex] ?? seg.defaultDuration).toFixed(1)}s${app.segmentDisabled[segIndex] ? " · 已禁用" : ""}</span>`;
    li.querySelector(".segment-drag-handle").addEventListener("pointerdown", (e) => startSegmentDrag(e, li));
    list.appendChild(li);
  });
}

function startSegmentDrag(e, row) {
  e.preventDefault();
  const list = $("segmentOrderList");
  const rows = [...list.children];
  const fromPos = rows.indexOf(row);
  let targetPos = fromPos;
  row.classList.add("dragging");
  const handle = e.currentTarget;
  handle.setPointerCapture?.(e.pointerId);
  let lastEv = null, finished = false;
  // 清掉上一次拖动可能残留的指示线/拖动态，避免叠加
  rows.forEach((r) => r.classList.remove("drop-before", "drop-after", "dragging"));
  row.classList.add("dragging");
  const autoScroll = createDragAutoScroll(row, () => { if (lastEv) onMove(lastEv, true); }, () => ({ first: rows[0], last: rows[rows.length - 1] }));
  const clearMarks = () => rows.forEach((r) => r.classList.remove("drop-before", "drop-after"));
  const onMove = (ev, fromScroll = false) => {
    if (finished) return;
    lastEv = ev;
    if (!fromScroll) autoScroll.update(ev.clientX, ev.clientY);
    clearMarks();
    let found = rows.length - 1, after = true;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (ev.clientY < r.top + r.height / 2) { found = i; after = false; break; }
    }
    targetPos = after ? found + 1 : found;
    if (targetPos === fromPos || targetPos === fromPos + 1) return;
    const markRow = after ? rows[found] : rows[found];
    markRow.classList.add(after ? "drop-after" : "drop-before");
  };
  const onUp = (ev) => {
    if (finished) return;
    finished = true;
    const cancelled = ev?.type !== "pointerup";
    autoScroll.stop();
    handle.removeEventListener("pointermove", onMove);
    handle.removeEventListener("pointerup", onUp);
    handle.removeEventListener("pointercancel", onUp);
    removeEventListener("pointerup", onUp, true);
    removeEventListener("pointercancel", onUp, true);
    removeEventListener("blur", onUp);
    document.removeEventListener("visibilitychange", onVis);
    removeEventListener("keydown", onKey, true);
    row.classList.remove("dragging");
    clearMarks();
    if (!cancelled && targetPos !== fromPos && targetPos !== fromPos + 1) {
      const [moved] = app.segmentOrder.splice(fromPos, 1);
      app.segmentOrder.splice(targetPos > fromPos ? targetPos - 1 : targetPos, 0, moved);
      renderSegmentOrder();
      onDurationsChanged();
    }
  };
  const onVis = () => { if (document.hidden) onUp({ type: "cancel" }); };
  const onKey = (ev) => { if (ev.key === "Escape") onUp({ type: "cancel" }); };
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
  // 兜底：松手在窗口/iframe 外、失焦、切后台时 handle 可能收不到 pointerup，
  // 橙色插入指示线会残留且无法取消；window 级监听 + blur/visibility/Esc 一并清理
  addEventListener("pointerup", onUp, true);
  addEventListener("pointercancel", onUp, true);
  addEventListener("blur", onUp);
  document.addEventListener("visibilitychange", onVis);
  addEventListener("keydown", onKey, true);
}

// 同步每段开关的启用/已禁用外观；只剩一段启用时锁住它的开关
function refreshSegmentStates() {
  const active = app.segmentDisabled.filter((d) => !d).length;
  for (const field of document.querySelectorAll(".slot-segment")) {
    const i = Number(field.dataset.index);
    const disabled = !!app.segmentDisabled[i];
    field.classList.toggle("is-disabled", disabled);
    const cb = field.querySelector('.segment-toggle input[type="checkbox"]');
    cb.checked = !disabled;
    cb.disabled = !disabled && active <= 1;
    cb.title = cb.disabled ? "至少保留一段场景" : "";
    field.querySelector(".segment-toggle-text").textContent = disabled ? "已禁用" : "启用";
  }
}

function updateSegmentTotal() {
  const el = $("segmentTotal");
  if (!el) return;
  const n = app.segmentDisabled.filter(Boolean).length;
  el.textContent = `总时长 ${totalDuration().toFixed(1)} 秒` +
    (n ? ` · 已禁用 ${n} 段（场景已删除，不计入时长）` : "");
}

function onDurationsChanged() {
  renderSegmentOrder();
  $("seek").max = String(totalDuration()); paintRange($("seek"));
  updateSegmentTotal();
  renderTemplateList();
  if (app.audio.duration) {
    const d = app.audio.duration.toFixed(1);
    const v = totalDuration().toFixed(1);
    $("audioInfo").textContent =
      app.audio.duration < totalDuration()
        ? `时长 ${d}s，短于视频 ${v}s，按下方方式补齐`
        : `时长 ${d}s，导出时截取前 ${v}s`;
  }
  // 播放中改时长/禁用场景：位置钳到新总时长并重定基时钟、同步音频，
  // 否则循环仍按旧起点计时，总时长变短时进度会直接跳到末尾停住
  app.position = Math.min(app.position, totalDuration());
  if (app.playing) {
    app.playT0 = performance.now() - app.position * 1000;
    syncAudioTo(app.position);
  }
  drawAt(app.position);
}

$("segmentOrderReset")?.addEventListener("click", () => {
  app.segmentOrder = (app.template.segments || []).map((_, i) => i);
  renderSegmentOrder();
  onDurationsChanged();
});

$("segmentReset")?.addEventListener("click", () => {
  app.segmentDurations = (app.template.segments || []).map((seg) => seg.defaultDuration);
  app.segmentDisabled = (app.template.segments || []).map(() => false);
  renderSlots();
  renderSegmentFields();
  onDurationsChanged();
});

// ---------- 预览播放 ----------
function stopPlayback() {
  app.playing = false;
  app.cancelTick?.();
  app.cancelTick = null;
  audioEl.pause();
  $("playBtn").textContent = "▶ 预览播放";
}

function playFrom(t) {
  $("poster").hidden = true;
  app.cancelTick?.(); // 防重复启动出两条循环
  app.playing = true;
  app.playT0 = performance.now() - t * 1000;
  $("playBtn").textContent = "⏸ 暂停";
  syncAudioTo(t);
  const tick = () => {
    if (!app.playing) return;
    try {
      const now = (performance.now() - app.playT0) / 1000;
      // 音频长于视频时末尾 0.5s 淡出（截断点），与导出一致
      if (previewGain) {
        const remain = totalDuration() - now;
        const base = Number($("volume").value) / 100;
        previewGain.gain.gain.value = remain < 0.5 ? base * Math.max(0, remain / 0.5) : base;
      }
      if (now >= totalDuration()) {
        drawAt(totalDuration());
        stopPlayback();
        return;
      }
      drawAt(now);
    } catch {
      // 渲染抛错时停下并恢复按钮状态，而不是循环静默死亡、进度条冻结在暂停态
      stopPlayback();
      return;
    }
    // pad 模式下音频播完自然停；loop 模式靠 audioEl.loop 续播。
    // 用帧调度器而非裸 rAF：切后台时 rAF 停摆但音频继续，进度条会冻结。
    app.cancelTick = scheduleFrame(tick);
  };
  tick();
}

$("playBtn").addEventListener("click", () => {
  if (app.exporting) return;
  if (app.playing) {
    stopPlayback();
  } else {
    audioEl.loop = $("audioMode").value === "loop";
    playFrom(app.position >= totalDuration() - 0.05 ? 0 : app.position);
  }
});

$("seek").addEventListener("input", (e) => {
  $("poster").hidden = true;
  const t = Number(e.target.value);
  if (app.playing) {
    app.playT0 = performance.now() - t * 1000;
    syncAudioTo(t);
  }
  drawAt(t);
});
// 拖动期间播放循环不回写滑块（见 drawAt），松手后恢复跟随
$("seek").addEventListener("pointerdown", () => { app.scrubbing = true; });
window.addEventListener("pointerup", () => { app.scrubbing = false; });
window.addEventListener("pointercancel", () => { app.scrubbing = false; });
$("seek").addEventListener("change", () => { app.scrubbing = false; });

// ---------- 导出 ----------
// 透明背景只能 WebM Alpha：选 MP4 时提前提示，导出将自动切黑底（exporter 同步处理）
function updateExportFormatNote() {
  const note = $("exportFormatNote");
  const conflict = !!app.template.lyrics && app.lyrics.background === "transparent" &&
    $("exportFormat").value === "mp4";
  note.hidden = !conflict;
  if (conflict) note.textContent = "⚠ MP4 不支持透明背景，导出将自动切换为黑底；要保留透明请选 WebM 或自动。";
}
$("exportFormat").addEventListener("change", updateExportFormatNote);
$("exportBtn").addEventListener("click", async () => {
  if (app.exporting) return;
  stopPlayback();
  app.exporting = true;
  app.exportAbort = new AbortController();
  const [w, h] = $("exportSize").value.split("x").map(Number);
  $("exportBtn").disabled = true;
  $("exportCancel").hidden = false;
  $("exportProgress").hidden = false;
  $("exportResult").hidden = true;
  // 先重置进度条：不重置的话解码音频期间会停在上次的百分比，看起来像卡住
  $("exportBar").style.width = "0%";
  $("exportLabel").textContent = "正在准备…";
  try {
    const { blob, mime } = await exportVideo({
      canvas,
      template: app.template,
      state: renderState(),
      duration: totalDuration(),
      audioBlob: app.audio.blob,
      audioMode: $("audioMode").value,
      method: document.querySelector('input[name="exportMethod"]:checked')?.value || "offline",
      format: $("exportFormat").value,
      volume: Number($("volume").value) / 100,
      transparent: !!app.template.lyrics && app.lyrics.background === "transparent",
      onNotice: (msg) => { $("exportLabel").textContent = msg; $("lyricsNote").textContent = msg; },
      width: w,
      height: h,
      signal: app.exportAbort.signal,
      onMode: (mode) => {
        app.exportMode = mode;
        if (mode === "realtime")
          $("exportLabel").textContent = "实时导出中，请勿操作浏览器或切换标签页…";
      },
      onProgress: (p) => {
        $("exportBar").style.width = `${Math.round(p * 100)}%`;
        $("exportLabel").textContent = `正在合成 ${Math.round(p * 100)}%` + (app.exportMode === "realtime" ? "（实时导出，请勿操作浏览器）" : "");
        $("seek").value = String(p * totalDuration()); paintRange($("seek"));
      },
    });
    const url = URL.createObjectURL(blob);
    $("resultVideo").src = url;
    const dl = $("resultDownload");
    const filename = `${app.template.id}-${w}x${h}.${extensionFor(mime)}`;
    dl.textContent = `下载成片（${(blob.size / 1024 / 1024).toFixed(1)} MB）`;
    const setDownloadStatus = (msg) => {
      $("downloadStatus").textContent = msg;
      $("exportLabel").textContent = msg;
    };
    $("downloadStatus").textContent = "";
    // 真实链接触发：程序化 click/window.open 在内嵌沙箱会被静默拦截，
    // 用户直接点挂好 href/download 的链接才走浏览器原生下载，也可右键/长按另存。
    dl.href = url;
    $("sandboxNotice").hidden = window.self === window.top;
    if (window.self !== window.top) {
      // 内嵌沙箱无 allow-downloads 时点击会被静默拦截，页面无法监测到拦截；
      // 仍保留真实下载链接（宿主放开后即可直接下载），保存走下方新窗口按钮。
      dl.removeAttribute("target");
      dl.download = filename;
      dl.onclick = null;
      dl.textContent = `下载成片（${(blob.size / 1024 / 1024).toFixed(1)} MB）`;
      setDownloadStatus("手机请点「分享保存到相册/文件」；电脑若下载无反应，用下方「在新窗口打开」右键保存。");
    } else {
      dl.download = filename;
      dl.removeAttribute("target");
      dl.onclick = () => setDownloadStatus(`正在下载：${filename}…`);
    }
    const openLink = $("resultOpen");
    openLink.href = url;
    openLink.onclick = () => setDownloadStatus("已在新窗口打开成片，请在新窗口里右键/长按视频保存。");
    const shareBtn = $("resultShare");
    const shareFile = new File([blob], filename, { type: mime.split(";")[0] });
    // 手机上分享保存是主要保存方式：触屏设备始终显示（内嵌沙箱里 canShare 可能误报 false，
    // 点击时再实际调用 navigator.share，失败把原因显示出来）
    // 明确区分手机/PC：粗指针触屏或移动 UA 为手机。手机只显示分享、PC 只显示下载
    const touch = navigator.userAgentData?.mobile === true || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    shareBtn.hidden = !touch;
    dl.hidden = touch;
    if (touch) {
      shareBtn.textContent = "分享保存到相册/文件";
      shareBtn.className = "btn btn-primary";
      dl.parentNode.insertBefore(shareBtn, dl);
    }
    shareBtn.onclick = async () => {
      try {
        await navigator.share({ files: [shareFile] });
        setDownloadStatus("已分享保存");
      } catch (err) {
        setDownloadStatus(err.name === "AbortError" ? "已取消分享" : `分享失败：${err.message}`);
      }
    };
    $("exportResult").hidden = false;
    $("exportLabel").textContent = "合成完成";
  } catch (err) {
    $("exportLabel").textContent =
      err.name === "AbortError" ? "已取消导出" : `导出失败：${err.message}`;
  } finally {
    app.exporting = false;
    $("exportBtn").disabled = false;
    $("exportCancel").hidden = true;
    drawAt(app.position);
  }
});

$("exportCancel").addEventListener("click", () => app.exportAbort?.abort());

// 滚动条滚动时才显示：滚动容器加 .scrolling，停滚 800ms 后移除
for (const el of [document.documentElement, document.querySelector(".stage"), document.querySelector(".controls")]) {
  if (!el) continue;
  let timer;
  (el === document.documentElement ? window : el).addEventListener("scroll", () => {
    el.classList.add("scrolling");
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove("scrolling"), 800);
  }, { passive: true });
}


// ---------- 歌词面板（仅歌词模板显示） ----------
function updateCheckerboard() {
  canvas.classList.toggle("checkerboard",
    !!app.template.lyrics && app.lyrics.background === "transparent");
}
function applyLyricsText() {
  const { format, lines, errors } = parseLyrics($("lyricsText").value);
  app.lyrics.lines = withEnds(lines);
  $("lyricsStatus").textContent = lines.length
    ? `已解析 ${lines.length} 句（${format.toUpperCase()}）` +
      (errors.length ? `，${errors.length} 行无法解析` : "")
    : ($("lyricsText").value.trim() ? "未解析到歌词，请检查格式" : "未导入歌词，预览为示例句");
  if (app.template.lyrics) onDurationsChanged(); else drawAt(app.position);
}
$("lyricsText").addEventListener("input", applyLyricsText);
$("lyricsInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  $("lyricsText").value = await file.text();
  applyLyricsText();
});
function setLyricsOffset(v) {
  const val = Math.min(10, Math.max(-10, Math.round((Number(v) || 0) * 10) / 10));
  app.lyrics.offset = val;
  $("lyricsOffset").value = String(val); paintRange($("lyricsOffset"));
  $("lyricsOffsetNum").value = String(val);
  $("lyricsOffsetLabel").textContent = `${val.toFixed(1)}s（正数延后）`;
  if (app.template.lyrics) onDurationsChanged(); else drawAt(app.position);
}
$("lyricsOffset").addEventListener("input", (e) => setLyricsOffset(e.target.value));
$("lyricsOffsetNum").addEventListener("change", (e) => setLyricsOffset(e.target.value));
$("lyricsPosition").addEventListener("change", (e) => { app.lyrics.position = e.target.value; drawAt(app.position); });
$("lyricsDirection").addEventListener("change", (e) => { app.lyrics.direction = e.target.value; drawAt(app.position); });
$("lyricsBackground").addEventListener("change", (e) => {
  app.lyrics.background = e.target.value;
  updateCheckerboard();
  updateLyricsColorWarn();
  updateExportFormatNote();
  drawAt(app.position);
});
$("lyricsFont").addEventListener("input", (e) => {
  app.lyrics.fontScale = Number(e.target.value);
  $("lyricsFontLabel").textContent = `${e.target.value}%`;
  drawAt(app.position);
});
function updateLyricsColorWarn() {
  const hex = app.lyrics.color || "#ffffff";
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const greenish = g > 110 && g > r + 25 && g > b + 25;
  $("lyricsColorWarn").hidden = !(app.lyrics.background === "green" && greenish);
}
// 色板：12 色相 × 6 明度 = 72 色 + 12 灰阶，HSL 生成不引外部库
function hslHex(h, sat, light) {
  const c = (1 - Math.abs(2 * light - 1)) * sat, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = light - c / 2;
  const rgb = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
}
const RECENT_KEY = "vts-lyrics-recent-colors";
function recentColors() {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(arr) ? arr.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8) : [];
  } catch { return []; }
}
function paletteSwatch(hex) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lyrics-palette-swatch";
  btn.dataset.color = hex;
  btn.style.setProperty("--sw", hex);
  btn.title = hex;
  btn.setAttribute("aria-label", `颜色 ${hex}`);
  btn.addEventListener("click", () => setLyricsColor(hex));
  return btn;
}
function renderRecentColors() {
  const grid = $("lyricsRecentGrid");
  grid.innerHTML = "";
  const recent = recentColors();
  if (!recent.length) {
    const empty = document.createElement("span");
    empty.className = "lyrics-recent-empty";
    empty.textContent = "暂无，选过的颜色会出现在这里";
    grid.appendChild(empty);
    return;
  }
  recent.forEach((hex) => grid.appendChild(paletteSwatch(hex)));
  markSelectedSwatches(app.lyrics.color);
}
function markSelectedSwatches(hex) {
  document.querySelectorAll(".lyrics-swatch, .lyrics-palette-swatch").forEach((el) =>
    el.classList.toggle("selected", el.dataset.color === hex));
}
(function buildPalette() {
  const grid = $("lyricsPaletteGrid"), gray = $("lyricsGrayGrid");
  for (const light of [0.85, 0.7, 0.55, 0.45, 0.35, 0.22])
    for (let i = 0; i < 12; i++) grid.appendChild(paletteSwatch(hslHex(i * 30, 0.75, light)));
  for (let i = 0; i < 12; i++) gray.appendChild(paletteSwatch(hslHex(0, 0, 1 - i / 11)));
  renderRecentColors();
})();
$("lyricsColorCurrent").addEventListener("click", () => {
  const palette = $("lyricsPalette");
  palette.hidden = !palette.hidden;
  $("lyricsColorCurrent").setAttribute("aria-expanded", String(!palette.hidden));
  $("lyricsColorCurrent").title = palette.hidden ? "展开色板" : "收起色板";
});
function setLyricsColor(v, record = true) {
  const hex = /^#[0-9a-f]{6}$/i.test(v || "") ? v.toLowerCase() : "#ffffff";
  app.lyrics.color = hex;
  $("lyricsColor").value = hex;
  $("lyricsColorLabel").textContent = hex;
  $("lyricsColorCurrent").style.setProperty("--sw", hex);
  markSelectedSwatches(hex);
  if (record) {
    try {
      const next = [hex, ...recentColors().filter((c) => c !== hex)].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch { /* 隐私模式等存不了不影响选色 */ }
    renderRecentColors();
  }
  updateLyricsColorWarn();
  drawAt(app.position);
}
// 自定义颜色拖动中只预览，选定（change）才记入最近使用
$("lyricsColor").addEventListener("input", (e) => setLyricsColor(e.target.value, false));
$("lyricsColor").addEventListener("change", (e) => setLyricsColor(e.target.value));
document.querySelectorAll(".lyrics-swatch").forEach((el) =>
  el.addEventListener("click", () => setLyricsColor(el.dataset.color)));
// 取色器：EyeDropper API 仅 Chrome/Edge 支持；不支持时禁用按钮并提示用颜色选择器
const eyeDropperBtn = $("lyricsEyeDropper");
if (!window.EyeDropper) {
  eyeDropperBtn.disabled = true;
  eyeDropperBtn.title = "当前浏览器不支持取色器，请用左侧颜色选择器（Chrome/Edge 可用取色）";
  $("lyricsColorHint").textContent = "当前浏览器不支持取色器，请用颜色选择器或预设色。";
  $("lyricsColorHint").hidden = false;
} else {
  eyeDropperBtn.addEventListener("click", async () => {
    try {
      const result = await new window.EyeDropper().open();
      if (result?.sRGBHex) setLyricsColor(result.sRGBHex);
    } catch (err) {
      // 用户按 Esc 取消（AbortError）不改变颜色、不报错
      if (err?.name !== "AbortError") {
        $("lyricsColorHint").textContent = "取色失败，请用颜色选择器或预设色。";
        $("lyricsColorHint").hidden = false;
      }
    }
  });
}
$("lyricsFontFamily").addEventListener("change", (e) => { app.lyrics.fontFamily = e.target.value; drawAt(app.position); });
$("lyricsBold").addEventListener("change", (e) => { app.lyrics.bold = e.target.checked; drawAt(app.position); });
$("lyricsItalic").addEventListener("change", (e) => { app.lyrics.italic = e.target.checked; drawAt(app.position); });
$("lyricsLetter").addEventListener("input", (e) => {
  app.lyrics.letterSpacing = Number(e.target.value);
  $("lyricsLetterLabel").textContent = `${e.target.value}px`;
  drawAt(app.position);
});
function setLyricsMargin(axis, v) {
  const val = Math.min(200, Math.max(-200, Math.round((Number(v) || 0) / 5) * 5));
  app.lyrics[axis === "x" ? "marginX" : "marginY"] = val;
  const cap = axis === "x" ? "X" : "Y";
  $(`lyricsMargin${cap}`).value = String(val); paintRange($(`lyricsMargin${cap}`));
  $(`lyricsMargin${cap}Num`).value = String(val);
  $(`lyricsMargin${cap}Label`).textContent = `${val}px`;
  drawAt(app.position);
}
for (const axis of ["x", "y"]) {
  const cap = axis === "x" ? "X" : "Y";
  $(`lyricsMargin${cap}`).addEventListener("input", (e) => setLyricsMargin(axis, e.target.value));
  $(`lyricsMargin${cap}Num`).addEventListener("change", (e) => setLyricsMargin(axis, e.target.value));
}

// ---------- 初始化 ----------
selectTemplate(app.template.id);

// ---------- 检查更新（仅二进制版有 /api/update 接口） ----------
// 启动后自动检查一次：有新版时按钮高亮并弹窗提示，确认后下载替换并重启。
async function checkUpdate(manual) {
  const btn = $("updateBtn");
  if (!btn) return;
  btn.disabled = true;
  btn.textContent = "检查中…";
  try {
    const r = await fetch("/api/update/check", { headers: { "X-Update-Confirm": "1" } });
    if (!r.ok) throw new Error("no-api");
    const d = await r.json();
    if (d.error) {
      if (manual) alert(`检查更新失败：${d.error}`);
      btn.textContent = "检查更新";
      return;
    }
    if (!d.hasUpdate) {
      if (manual) alert(`已是最新版本 ${d.current}`);
      btn.textContent = "检查更新";
      return;
    }
    btn.classList.add("has-update");
    btn.textContent = `有新版本 ${d.latest}，点击升级`;
    if (!confirm(`发现新版本 ${d.latest}（当前 ${d.current}），下载并升级？升级后程序会自动重启。`)) return;
    btn.textContent = "升级中…";
    const r2 = await fetch("/api/update/apply", { method: "POST", headers: { "X-Update-Confirm": "1" } });
    const d2 = await r2.json();
    if (!d2.ok) { alert(`升级失败：${d2.error}`); return; }
    alert(`已升级到 ${d2.latest}，程序重启中，页面即将刷新`);
    setTimeout(() => location.reload(), 2000);
  } catch {
    if (manual) alert("当前不是二进制版（或接口不可用），无法在线升级，请到 GitHub Release 下载新版");
    btn.textContent = "检查更新";
  } finally {
    btn.disabled = false;
  }
}
$("updateBtn")?.addEventListener("click", () => checkUpdate(true));
checkUpdate(false);

// 右侧高度与左侧一致：左侧内容变大时右侧同步调整（仅宽屏双列生效）
const stageEl = document.querySelector(".stage");
if (stageEl && "ResizeObserver" in window) {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--stage-h", `${stageEl.offsetHeight}px`);
  }).observe(stageEl);
}

// 给双列区补足高度，让左右吸顶有行程：页面滚到底时框顶仍停在 16px
const layoutEl = document.querySelector(".layout");
function syncLayoutHeight() {
  if (!layoutEl) return;
  if (innerWidth <= 760) { layoutEl.style.minHeight = ""; return; }
  const offset = layoutEl.getBoundingClientRect().top + scrollY;
  layoutEl.style.minHeight = `${Math.max(0, innerHeight - 16 - offset + (stageEl?.offsetHeight || 0))}px`;
}
if (layoutEl && "ResizeObserver" in window) {
  new ResizeObserver(syncLayoutHeight).observe(document.body);
  addEventListener("resize", syncLayoutHeight);
  syncLayoutHeight();
}
