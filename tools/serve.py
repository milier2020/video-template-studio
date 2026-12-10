#!/usr/bin/env python3
"""一键启动本地预览：零依赖静态服务器，自动选空闲端口并打开浏览器。

用法：python3 tools/serve.py [--port 18000] [--no-browser]
Windows/macOS/Linux 通用；start.bat / start.command / start.sh 都调用它。
"""
import argparse
import http.server
import socket
import sys
import threading
import webbrowser
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def free_port(start: int) -> int:
    for port in range(start, start + 100):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise SystemExit("18000 起 100 个端口都被占用，请用 --port 指定其它端口")


def main() -> None:
    ap = argparse.ArgumentParser(description="视频合成工具本地预览服务器")
    ap.add_argument("--port", type=int, default=18000, help="起始端口（被占用时自动顺延）")
    ap.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args()

    port = free_port(args.port)
    handler = partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    url = f"http://localhost:{port}/"
    print(f"视频合成工具已启动：{url}（Ctrl+C 停止）", flush=True)
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    finally:
        server.server_close()


if __name__ == "__main__":
    sys.exit(main())
