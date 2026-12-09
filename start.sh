#!/bin/sh
# 一键启动（macOS / Linux）：双击或 ./start.sh，自动选端口并打开浏览器预览。
set -e
cd "$(dirname "$0")"

for py in python3 python; do
  if command -v "$py" >/dev/null 2>&1; then
    exec "$py" tools/serve.py "$@"
  fi
done

echo "未找到 Python。请先安装 Python 3（https://www.python.org/downloads/），" >&2
echo "或用 Node 备选：npx --yes serve .  然后打开它输出的地址。" >&2
exit 1
