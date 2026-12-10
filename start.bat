@echo off
rem 一键启动（Windows）：双击本文件，自动选端口并打开浏览器预览。
setlocal
cd /d "%~dp0"
chcp 65001 >nul

if exist bin\serve-windows-amd64.exe (
  bin\serve-windows-amd64.exe %*
  goto :eof
)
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

echo 未找到预编译服务 bin\serve-windows-amd64.exe，也未找到 Python。
echo 或用 Node 备选：npx --yes serve .  然后打开它输出的地址。
pause
