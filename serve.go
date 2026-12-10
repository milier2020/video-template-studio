// 一键启动本地预览：页面资源全部嵌入二进制，单个文件双击即可运行。
// 用法：serve [--port 8000] [--no-browser]
// 预编译版随 Release 分发（Windows/macOS/Linux），无需安装 Python 或 Go。
package main

import (
	"embed"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

//go:embed index.html src templates vendor
var assets embed.FS

func rootDir() string {
	// 优先可执行文件所在目录的上级（bin/serve-*），其次当前目录
	if exe, err := os.Executable(); err == nil {
		for _, cand := range []string{filepath.Dir(filepath.Dir(exe)), filepath.Dir(exe)} {
			if _, err := os.Stat(filepath.Join(cand, "index.html")); err == nil {
				return cand
			}
		}
	}
	wd, _ := os.Getwd()
	return wd
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

func main() {
	port := flag.Int("port", 8000, "起始端口（被占用时自动顺延）")
	noBrowser := flag.Bool("no-browser", false, "不自动打开浏览器")
	flag.Parse()

	var ln net.Listener
	var err error
	for p := *port; p < *port+100; p++ {
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p))
		if err == nil {
			*port = p
			break
		}
	}
	if ln == nil {
		fmt.Fprintf(os.Stderr, "%d 起 100 个端口都被占用，请用 --port 指定其它端口\n", *port)
		os.Exit(1)
	}
	url := fmt.Sprintf("http://localhost:%d/", *port)
	fmt.Printf("视频合成工具已启动：%s（Ctrl+C 停止）\n", url)
	if !*noBrowser {
		go func() { time.Sleep(500 * time.Millisecond); openBrowser(url) }()
	}
	// 优先用磁盘上的页面文件（开发时改完即生效），找不到则用嵌入资源
	var handler http.Handler
	if _, err := os.Stat(filepath.Join(rootDir(), "index.html")); err == nil {
		handler = http.FileServer(http.Dir(rootDir()))
	} else {
		handler = http.FileServer(http.FS(assets))
	}
	_ = http.Serve(ln, handler)
}
