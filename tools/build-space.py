#!/usr/bin/env python3
"""Mechanically bundle repo (video-template-studio-clean) into the Space single file.
Only transforms: inline CSS/GSAP, ES modules -> classic IIFE bundle (import/export
lines replaced, bodies verbatim), asset paths templates/.../assets/ -> assets/,
and drop the 检查更新 button (Space cannot self-update; app.js guards on its absence).
"""
import re, subprocess, pathlib, shutil

REPO = pathlib.Path.home() / "workspace/video-template-studio-clean"
SPACE = pathlib.Path.home() / "workspace/ts-spaces/shi-pin-he-cheng-gong-ju"
commit = subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"], text=True).strip()

# module order = dependency order; var name per file
MODULES = [
    ("src/renderer.js", "__renderer"),
    ("src/frame-scheduler.js", "__frameScheduler"),
    ("src/exporter.js", "__exporter"),
    ("templates/sunset-2026/template.js", "__sunset2026"),
    ("templates/registry.js", "__registry"),
    ("src/app.js", None),  # entry, no exports
]
PATH2VAR = {
    "renderer.js": "__renderer",
    "frame-scheduler.js": "__frameScheduler",
    "exporter.js": "__exporter",
    "template.js": "__sunset2026",
    "registry.js": "__registry",
}

def transform(rel):
    src = (REPO / rel).read_text(encoding="utf-8")
    if rel == "src/app.js":
        # Space cannot self-update: drop the trailing 检查更新 section (alert/confirm
        # are dead in the sandboxed iframe); everything before it is verbatim.
        src = src.split("// ---------- 检查更新")[0] + "// （空间版：检查更新段已在打包时去掉）\n"
    if rel == "templates/sunset-2026/template.js":
        src = src.replace("templates/sunset-2026/assets/defaults/", "assets/")
        src = src.replace("templates/sunset-2026/assets/", "assets/")
    imports = []  # (names, var)
    def grab_import(m):
        names = [n.strip() for n in m.group(1).split(",") if n.strip()]
        base = m.group(2).rsplit("/", 1)[-1]
        imports.append((names, PATH2VAR[base]))
        return ""
    src = re.sub(r'import\s*\{([^}]*)\}\s*from\s*"([^"]+)";', grab_import, src)
    exports = re.findall(r'^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)', src, re.M)
    src = re.sub(r'^export\s+', '', src, flags=re.M)
    assert not re.search(r'^\s*(import|export)\s', src, re.M), rel
    prelude = "".join(f"const {{ {', '.join(names)} }} = {var};\n" for names, var in imports)
    return prelude + src, exports

parts = []
for rel, var in MODULES:
    body, exports = transform(rel)
    banner = f"/* ===== {rel}（仓库原文，仅 import/export 行做打包替换） ===== */"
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
# Space cannot self-update: drop only the button; app.js checkUpdate() returns early without it.
html, n = re.subn(r'\s*<button id="updateBtn"[^>]*>检查更新</button>', '', html)
assert n == 1
html = html.replace(
    '<script src="vendor/gsap/gsap.min.js"></script>',
    "<script>\n/* ===== vendor/gsap/gsap.min.js（仓库原文） ===== */\n" + gsap + "\n</script>")
html = html.replace(
    '<script type="module" src="src/app.js"></script>',
    "<script>\n" + bundle + "\n</script>")
assert 'type="module"' not in html and 'src="src/' not in html and "templates/sunset-2026/assets" not in html

header = (f"<!-- 由仓库 milier2020/video-template-studio（commit {commit}）机械打包生成，请勿手改本文件；"
          "改动只改仓库，再重新打包同步空间。打包仅做：内联 CSS/GSAP、ES module 转经典脚本、"
          "图片路径改 assets/、去掉检查更新按钮及代码（空间版不支持自升级）。 -->\n")
html = html.replace("<!doctype html>\n", "<!doctype html>\n" + header, 1)
(SPACE / "index.html").write_text(html, encoding="utf-8")

# Assets: repo bytes verbatim, flat under assets/
assets = SPACE / "assets"
for old in assets.iterdir():
    old.unlink()
shutil.copy(REPO / "templates/sunset-2026/assets/cover.jpg", assets / "cover.jpg")
shutil.copy(REPO / "templates/sunset-2026/assets/poster.jpg", assets / "poster.jpg")
for i in range(1, 20):
    shutil.copy(REPO / f"templates/sunset-2026/assets/defaults/img{i:02d}.jpg", assets / f"img{i:02d}.jpg")
print("commit", commit, "index.html bytes", len(html.encode()))
print(sorted(p.name for p in assets.iterdir()))
