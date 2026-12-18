// 模板注册表：新增模板 = 在 templates/<id>/ 建目录（template.js + assets/）+ 在这里加一行 import 与数组项。
// 完整规范见 docs/TEMPLATE_GUIDE.md。
import { sunset2026 } from "./sunset-2026/template.js";
import { wenChenYuan } from "./wen-chen-yuan/template.js";
import { travelDiary } from "./travel-diary/template.js";
import { lyricsSmoke } from "./lyrics-smoke/template.js";

export const templates = [sunset2026, wenChenYuan, travelDiary, lyricsSmoke];

export function getTemplate(id) {
  return templates.find((t) => t.id === id) || templates[0];
}
