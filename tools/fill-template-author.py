#!/usr/bin/env python3
"""Fill a template's author from merged-PR metadata.

Only placeholders (or a missing author field) are filled; an author the
contributor wrote explicitly is never overwritten.
Usage: fill-template-author.py <github-login> <author-url> <template.js>...
"""
import json
import re
import sys
from pathlib import Path

PLACEHOLDERS = ("你的 GitHub 用户名", "你的用户名")


def fill(path: Path, login: str, url: str) -> bool:
    text = path.read_text(encoding="utf-8")
    author = f'author: {{ name: {json.dumps(login)}, url: {json.dumps(url)} }}'
    match = re.search(r"author:\s*\{[^}]*\}", text)
    if match:
        if not any(p in match.group(0) for p in PLACEHOLDERS):
            return False
        new = text[: match.start()] + author + text[match.end() :]
    else:
        cover = re.search(r"(?m)^(\s*cover:.*\n)", text)
        if not cover:
            return False
        indent = re.match(r"\s*", cover.group(1)).group(0)
        new = text[: cover.end()] + f"{indent}{author},\n" + text[cover.end() :]
    if new == text:
        return False
    path.write_text(new, encoding="utf-8")
    return True


def main() -> int:
    if len(sys.argv) < 4:
        print(__doc__, file=sys.stderr)
        return 2
    login, url, files = sys.argv[1], sys.argv[2], sys.argv[3:]
    for name in files:
        path = Path(name)
        if path.is_file() and fill(path, login, url):
            print(f"filled author in {name}: {login} <{url}>")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
