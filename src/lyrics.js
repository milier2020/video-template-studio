// 歌词解析：LRC（多时间标签、[offset:]）与 SRT（起止时间）。
// 返回 { format, lines: [{start, end|null, text}], errors: [string] }，时间单位秒。

function parseLrcTime(tag) {
  const m = tag.match(/^(\d+):(\d{1,2})(?:[.:](\d{1,3}))?$/);
  if (!m) return null;
  const frac = m[3] ? Number(m[3].padEnd(3, "0")) / 1000 : 0;
  return Number(m[1]) * 60 + Number(m[2]) + frac;
}

function parseSrtTime(s) {
  const m = s.trim().match(/^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) +
    Number(m[4].padEnd(3, "0")) / 1000;
}

export function parseLyrics(raw) {
  const text = String(raw || "").replace(/^\uFEFF/, "");
  if (!text.trim()) return { format: null, lines: [], errors: [] };
  if (/-->\s*\d+:\d{2}:\d{2}/.test(text)) return parseSrt(text);
  return parseLrc(text);
}

function parseLrc(text) {
  const lines = [];
  const errors = [];
  let offsetMs = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const offset = line.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (offset) { offsetMs = Number(offset[1]); continue; }
    if (/^\[(ti|ar|al|by|length|re|ve):/i.test(line)) continue;
    const tags = [...line.matchAll(/\[([^\]]+)\]/g)];
    const content = line.replace(/\[[^\]]+\]/g, "").trim();
    const times = tags.map((t) => parseLrcTime(t[1].trim())).filter((v) => v !== null);
    if (!times.length) {
      if (content) errors.push(`无法解析：${line.slice(0, 40)}`);
      continue;
    }
    if (!content) continue;
    // LRC [offset:+500] 表示歌词提前 500ms 显示
    for (const t of times) lines.push({ start: Math.max(0, t - offsetMs / 1000), end: null, text: content });
  }
  lines.sort((a, b) => a.start - b.start);
  return { format: "lrc", lines, errors };
}

function parseSrt(text) {
  const lines = [];
  const errors = [];
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const rows = block.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
    if (!rows.length) continue;
    const timeRow = rows.findIndex((r) => r.includes("-->"));
    if (timeRow < 0) { errors.push(`无法解析：${rows[0].slice(0, 40)}`); continue; }
    const [a, b] = rows[timeRow].split("-->");
    const start = parseSrtTime(a);
    const end = parseSrtTime(b);
    const content = rows.slice(timeRow + 1).join(" ")
      .replace(/<[^>]+>/g, "").replace(/\{[^}]+\}/g, "").trim();
    if (start === null || end === null || !content) {
      errors.push(`无法解析：${rows[timeRow].slice(0, 40)}`);
      continue;
    }
    lines.push({ start, end: Math.max(end, start + 0.1), text: content });
  }
  lines.sort((a, b) => a.start - b.start);
  return { format: "srt", lines, errors };
}

// 给每句补结束时间：SRT 用自带 end，LRC 用下一句开始（最后一句 +3s）
export function withEnds(lines) {
  return lines.map((line, i) => ({
    ...line,
    end: line.end ?? (lines[i + 1] ? lines[i + 1].start : line.start + 3),
  }));
}
