@echo off
rem 一键启动（Windows）：双击本文件，自动选端口并打开浏览器预览。
setlocal
cd /d "%~dp0"
chcp 65001 >nul

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 tools\serve.py %*
  goto :eof
)
where python >nul 2>nul
if %errorlevel%==0 (
  python tools\serve.py %*
  goto :eof
)
where python3 >nul 2>nul
if %errorlevel%==0 (
  python3 tools\serve.py %*
  goto :eof
)

echo 未找到 Python。请先安装 Python 3（https://www.python.org/downloads/，安装时勾选 Add to PATH），
echo 或用 Node 备选：npx --yes serve .  然后打开它输出的地址。
pause
