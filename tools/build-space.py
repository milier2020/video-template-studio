#!/usr/bin/env python3
"""Mechanically bundle this repo into the Muse Space single file.

The repo is the single source of truth: edit code/assets here, then run
`python3 tools/build-space.py` to regenerate the Space. Never hand-edit the
Space's index.html.

Only transforms: inline CSS/GSAP, ES modules (incl. vendor muxers) ->
classic IIFE bundle (import/export lines replaced, bodies verbatim), asset paths
templates/<id>/assets/... -> assets/<prefix>-..., drop the 检查更新
button+code (Space cannot self-update).
"""
import re, subprocess, pathlib, shutil

REPO = pathlib.Path(__file__).resolve().parent.parent
SPACE = pathlib.Path.home() / "workspace/ts-spaces/video-template-studio"
commit = subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"], text=True).strip()

# module order = dependency order; var name per file
MODULES = [
    ("src/renderer.js", "__renderer"),
    ("src/frame-scheduler.js", "__frameScheduler"),
    ("vendor/mp4-muxer/mp4-muxer.mjs", "__mp4Muxer"),
    ("vendor/webm-muxer/webm-muxer.mjs", "__webmMuxer"),
    ("src/lyrics.js", "__lyrics"),
    ("src/exporter.js", "__exporter"),
    ("templates/sunset-2026/template.js", "__sunset2026"),
    ("templates/wen-chen-yuan/template.js", "__wenChenYuan"),
    ("templates/travel-diary/template.js", "__travelDiary"),
    ("templates/lyrics-smoke/template.js", "__lyricsSmoke"),
    ("templates/registry.js", "__registry"),
    ("src/app.js", None),  # entry, no exports
]
PATH2VAR = {
    "src/renderer.js": "__renderer",
    "src/frame-scheduler.js": "__frameScheduler",
    "vendor/mp4-muxer/mp4-muxer.mjs": "__mp4Muxer",
    "vendor/webm-muxer/webm-muxer.mjs": "__webmMuxer",
    "src/lyrics.js": "__lyrics",
    "src/exporter.js": "__exporter",
    "templates/sunset-2026/template.js": "__sunset2026",
    "templates/wen-chen-yuan/template.js": "__wenChenYuan",
    "templates/travel-diary/template.js": "__travelDiary",
    "templates/lyrics-smoke/template.js": "__lyricsSmoke",
    "templates/registry.js": "__registry",
}

def resolve_import(from_rel, spec):
    # resolve a relative import specifier to a repo-relative path
    base = pathlib.PurePosixPath(from_rel).parent
    parts = []
    for seg in (base / spec).parts:
        if seg == "..":
            parts.pop()
        elif seg != ".":
            parts.append(seg)
    return "/".join(parts)

def transform(rel):
    src = (REPO / rel).read_text(encoding="utf-8")
    if rel == "src/app.js":
        # Space cannot self-update: drop the trailing 检查更新 section
        # (alert/confirm are dead in the sandboxed iframe).
        src = src.split("// ---------- 检查更新")[0]
    # asset paths -> flat Space assets/
    src = src.replace("templates/sunset-2026/assets/defaults/", "assets/sunset-")
    src = src.replace("templates/sunset-2026/assets/cover.jpg", "assets/sunset-cover.jpg")
    src = src.replace("templates/sunset-2026/assets/poster.jpg", "assets/sunset-cover.jpg")
    src = src.replace("templates/wen-chen-yuan/assets/defaults/", "assets/wen-chen-yuan-")
    src = src.replace("templates/wen-chen-yuan/assets/cover.jpg", "assets/wen-chen-yuan-cover.jpg")
    src = src.replace("templates/travel-diary/assets/defaults/", "assets/travel-diary-")
    src = src.replace("templates/travel-diary/assets/cover.jpg", "assets/travel-diary-cover.jpg")
    src = src.replace("templates/travel-diary/assets/poster.jpg", "assets/travel-diary-cover.jpg")
    src = src.replace("templates/lyrics-smoke/assets/cover.jpg", "assets/lyrics-smoke-cover.jpg")
    imports = []  # (names, var)
    def grab_import(m):
        # `Muxer as Mp4Muxer` -> destructuring alias `Muxer: Mp4Muxer`
        names = [n.strip().replace(" as ", ": ") for n in m.group(1).split(",") if n.strip()]
        imports.append((names, PATH2VAR[resolve_import(rel, m.group(2))]))
        return ""
    src = re.sub(r'import\s*\{([^}]*)\}\s*from\s*"([^"]+)";', grab_import, src)
    exports = re.findall(r'^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)', src, re.M)
    # vendor muxers end with a bare `export { A, B };` block
    def grab_export_block(m):
        exports.extend(n.strip() for n in m.group(1).split(",") if n.strip())
        return ""
    src = re.sub(r'^export\s*\{([^}]*)\};?', grab_export_block, src, flags=re.M)
    src = re.sub(r'^export\s+', '', src, flags=re.M)
    assert not re.search(r'^\s*(import|export)\s', src, re.M), rel
    prelude = "".join(f"const {{ {', '.join(names)} }} = {var};\n" for names, var in imports)
    return prelude + src, exports

parts = []
for rel, var in MODULES:
    body, exports = transform(rel)
    banner = f"/* ===== {rel}（仓库原文，仅 import/export 与资源路径做打包替换） ===== */"
    if var:
        parts.append(f"{banner}\nconst {var} = (() => {{\n{body}\nreturn {{ {', '.join(exports)} }};\n}})();")
    else:
        parts.append(f"{banner}\n(() => {{\n{body}\n}})();")
bundle = '"use strict";\n' + "\n\n".join(parts)

html = (REPO / "index.html").read_text(encoding="utf-8")
css = (REPO / "src/styles/app.css").read_text(encoding="utf-8")
gsap = (REPO / "vendor/gsap/gsap.min.js").read_text(encoding="utf-8")
assert "</script" not in bundle and "</script" not in gsap and "</style" not in css

html = html.replace(
    '<link rel="stylesheet" href="src/styles/app.css" />',
    "<style>\n/* ===== src/styles/app.css（仓库原文） ===== */\n" + css + "\n</style>")
# Space cannot self-update: drop only the button; app.js update code is dropped above.
html, n = re.subn(r'\s*<button id="updateBtn"[^>]*>检查更新</button>', '', html)
assert n == 1
html = html.replace(
    '<script src="vendor/gsap/gsap.min.js"></script>',
    "<script>\n/* ===== vendor/gsap/gsap.min.js（仓库原文） ===== */\n" + gsap + "\n</script>")
html = html.replace(
    '<script type="module" src="src/app.js"></script>',
    "<script>\n" + bundle + "\n</script>")
assert 'type="module"' not in html and 'src="src/' not in html
assert "templates/sunset-2026/assets" not in html and "templates/wen-chen-yuan/assets" not in html and "templates/travel-diary/assets" not in html and "templates/lyrics-smoke/assets" not in html

header = (f"<!-- 由仓库 video-template-studio（commit {commit}）机械打包生成，请勿手改本文件；"
          "改动只改仓库，再运行 tools/build-space.py 重新打包同步空间。打包仅做：内联 CSS/GSAP/muxer、"
          "ES module 转经典脚本、图片路径改 assets/、去掉检查更新按钮及代码（空间版不支持自升级）、"
          "默认打开模板「问尘缘」。 -->\n")
html = html.replace("<!doctype html>\n", "<!doctype html>\n" + header, 1)
(SPACE / "index.html").write_text(html, encoding="utf-8")

# Assets: repo bytes verbatim, flat under assets/ with template prefix.
# Stale files (e.g. a removed default audio) are deleted.
assets = SPACE / "assets"
assets.mkdir(exist_ok=True)
for old in assets.iterdir():
    if old.is_file():
        old.unlink()
shutil.copy(REPO / "templates/sunset-2026/assets/cover.jpg", assets / "sunset-cover.jpg")
for i in range(1, 20):
    shutil.copy(REPO / f"templates/sunset-2026/assets/defaults/img{i:02d}.jpg", assets / f"sunset-img{i:02d}.jpg")
shutil.copy(REPO / "templates/wen-chen-yuan/assets/cover.jpg", assets / "wen-chen-yuan-cover.jpg")
for i in range(1, 11):
    shutil.copy(REPO / f"templates/wen-chen-yuan/assets/defaults/img{i:02d}.jpg", assets / f"wen-chen-yuan-img{i:02d}.jpg")
shutil.copy(REPO / "templates/travel-diary/assets/cover.jpg", assets / "travel-diary-cover.jpg")
for i in range(1, 13):
    shutil.copy(REPO / f"templates/travel-diary/assets/defaults/img{i:02d}.jpg", assets / f"travel-diary-img{i:02d}.jpg")
shutil.copy(REPO / "templates/lyrics-smoke/assets/cover.jpg", assets / "lyrics-smoke-cover.jpg")
print("commit", commit, "index.html bytes", len(html.encode()))
print(sorted(p.name for p in assets.iterdir()))
