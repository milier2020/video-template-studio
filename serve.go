// 一键启动本地预览：页面资源全部嵌入二进制，单个文件双击即可运行。
// 用法：serve [--port 18000] [--no-browser]
// 预编译版随 Release 分发（Windows/macOS/Linux），无需安装 Python 或 Go。
package main

import (
	"archive/zip"
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// version 由 Release 工作流用 -ldflags "-X main.version=<tag>" 注入；本地构建为 dev。
var version = "dev"

const updateRepo = "milier2020/video-template-studio"

// serverListener 供自升级重启时先释放端口，避免新进程顺延到下一个端口。
var serverListener, serverListener6 net.Listener

// startupExe 是进程启动时的自身路径。自升级会把运行中的 exe 改名为 .old，
// Windows 下此后 os.Executable() 返回 .old 路径，重启会误启旧版，故启动时先记下。
var startupExe string

func init() {
	if exe, err := os.Executable(); err == nil {
		if resolved, err := filepath.EvalSymlinks(exe); err == nil {
			exe = resolved
		}
		startupExe = strings.TrimSuffix(exe, ".old")
	}
}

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

const appID = "video-template-studio"

// pingInstance 判断某端口上是否已在运行本工具（含无 /api/ping 的旧版本，靠页面标题识别）。
func pingInstance(port int) bool {
	client := &http.Client{Timeout: 400 * time.Millisecond}
	for _, path := range []string{"/api/ping", "/"} {
		resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d%s", port, path))
		if err != nil {
			continue
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		resp.Body.Close()
		if strings.Contains(string(body), appID) || strings.Contains(string(body), "<title>视频合成工具") {
			return true
		}
	}
	return false
}

func lockPath() string {
	return filepath.Join(os.TempDir(), "video-template-studio.lock")
}

// acquireSingleInstance 单实例：双击两次只开一个服务。
// 已有实例在跑时打开它的页面并返回 handled=true，调用方直接退出；
// 否则抢占锁文件（防同时双击的竞态），返回 release 在退出时清理。
// 锁文件内容为实例端口，绑定成功后由 writeLockPort 写入。
func acquireSingleInstance(noBrowser bool) (release func(), handled bool) {
	lock := lockPath()
	deadline := time.Now().Add(5 * time.Second)
	for {
		f, err := os.OpenFile(lock, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err == nil {
			fmt.Fprintf(f, "0")
			f.Close()
			return func() { _ = os.Remove(lock) }, false
		}
		// 锁已存在：读端口探活，在跑就打开页面退出
		if data, e := os.ReadFile(lock); e == nil {
			if p, e2 := strconv.Atoi(strings.TrimSpace(string(data))); e2 == nil && p > 0 && pingInstance(p) {
				url := fmt.Sprintf("http://localhost:%d/", p)
				fmt.Printf("视频合成工具已在运行：%s，不再启动第二个服务\n", url)
				if !noBrowser {
					openBrowser(url)
				}
				return nil, true
			}
		}
		// 探活失败：可能是对方刚抢锁还没绑端口，稍等；锁太旧则视为残留清理重试
		if info, e := os.Stat(lock); e == nil && time.Since(info.ModTime()) > 2*time.Second {
			// 再确认一次端口确实没在跑，且锁文件没被别人换新，避免误删刚启动实例的锁
			data, _ := os.ReadFile(lock)
			p, _ := strconv.Atoi(strings.TrimSpace(string(data)))
			if p <= 0 || !pingInstance(p) {
				if info2, e2 := os.Stat(lock); e2 == nil && info2.ModTime().Equal(info.ModTime()) {
					_ = os.Remove(lock)
					continue
				}
			}
		}
		if time.Now().After(deadline) {
			// 等不到也清不掉就放行启动，避免用户被锁死打不开
			return func() {}, false
		}
		time.Sleep(150 * time.Millisecond)
	}
}

func writeLockPort(port int) {
	_ = os.WriteFile(lockPath(), []byte(strconv.Itoa(port)), 0o644)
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
	port := flag.Int("port", 18000, "起始端口（被占用时自动顺延）")
	noBrowser := flag.Bool("no-browser", false, "不自动打开浏览器")
	doUpdate := flag.Bool("update", false, "检查 GitHub 最新版本，有新版则下载替换自身后退出")
	showVersion := flag.Bool("version", false, "显示版本号")
	flag.Parse()
	if *showVersion {
		fmt.Println(version)
		return
	}
	if *doUpdate {
		if err := selfUpdate(); err != nil {
			fmt.Fprintln(os.Stderr, "升级失败：", err)
			os.Exit(1)
		}
		return
	}

	// 单实例：默认端口双击两次只开一个服务，已有实例则打开其页面退出。
	// 显式 --port（开发多开）与自升级重启（旧进程即将退出）不走单实例。
	explicitPort := false
	flag.Visit(func(f *flag.Flag) {
		if f.Name == "port" {
			explicitPort = true
		}
	})
	if !explicitPort && os.Getenv("VTS_RESTARTED") == "" {
		release, handled := acquireSingleInstance(*noBrowser)
		if handled {
			return
		}
		defer release()
	}

	// 127.0.0.1 与 ::1 都要空闲才用该端口：只查 IPv4 时，
	// 本机已有服务占 ::1:8000（如部分开发服务器），浏览器访问 localhost
	// 可能先走 IPv6 落到那个服务上，看起来像端口没顺延。
	var ln, ln6 net.Listener
	var err error
	for p := *port; p < *port+100; p++ {
		// 先拨号探活：macOS 上已有服务绑 0.0.0.0:8000 时，
		// Go 带 SO_REUSEADDR 仍能再绑 127.0.0.1:8000，Listen 查不出占用。
		occupied := false
		for _, host := range []string{"127.0.0.1", "::1"} {
			if c, e := net.DialTimeout("tcp", net.JoinHostPort(host, fmt.Sprint(p)), 200*time.Millisecond); e == nil {
				_ = c.Close()
				occupied = true
				break
			}
		}
		if occupied {
			continue
		}
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p))
		if err != nil {
			continue
		}
		ln6, err = net.Listen("tcp", fmt.Sprintf("[::1]:%d", p))
		if err != nil && errors.Is(err, syscall.EADDRINUSE) {
			_ = ln.Close()
			ln = nil
			continue
		}
		*port = p
		break
	}
	if ln == nil {
		fmt.Fprintf(os.Stderr, "%d 起 100 个端口都被占用，请用 --port 指定其它端口\n", *port)
		os.Exit(1)
	}
	serverListener, serverListener6 = ln, ln6
	if !explicitPort {
		writeLockPort(*port)
	}
	url := fmt.Sprintf("http://localhost:%d/", *port)
	fmt.Printf("视频合成工具 %s 已启动：%s（Ctrl+C 停止）\n", version, url)
	go func() { // 后台检查新版本，只提示不自动替换
		if latest, _, err := latestRelease(); err == nil && newerVersion(latest, version) {
			fmt.Printf("发现新版本 %s（当前 %s），可在页面点「检查更新」或运行 --update 升级\n", latest, version)
		}
	}()
	if !*noBrowser && os.Getenv("VTS_RESTARTED") == "" {
		go func() { time.Sleep(500 * time.Millisecond); openBrowser(url) }()
	}
	// 优先用磁盘上的页面文件（开发时改完即生效），找不到则用嵌入资源
	var handler http.Handler
	if _, err := os.Stat(filepath.Join(rootDir(), "index.html")); err == nil {
		handler = http.FileServer(http.Dir(rootDir()))
	} else {
		handler = http.FileServer(http.FS(assets))
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/ping", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		fmt.Fprint(w, appID+" "+version)
	})
	mux.HandleFunc("/api/update/check", handleUpdateCheck)
	mux.HandleFunc("/api/update/apply", handleUpdateApply)
	mux.Handle("/", handler)
	if ln6 != nil {
		go func() { _ = http.Serve(ln6, mux) }()
	}
	_ = http.Serve(ln, mux)
}

// ---------- 自升级：检查 GitHub Release，下载对应平台 zip 替换自身 ----------

func parseVersion(v string) []int {
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	parts := strings.Split(v, ".")
	nums := make([]int, len(parts))
	for i, p := range parts {
		n, _ := strconv.Atoi(p)
		nums[i] = n
	}
	return nums
}

func newerVersion(latest, current string) bool {
	if current == "dev" {
		return false
	}
	a, b := parseVersion(latest), parseVersion(current)
	for i := 0; i < len(a) || i < len(b); i++ {
		var x, y int
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		if x != y {
			return x > y
		}
	}
	return false
}

// latestRelease 返回最新 tag 与本平台 zip 的下载地址。
// 不用 api.github.com（未登录限流 60 次/小时/IP，共享出口易 403），
// 改走 github.com 的 releases/latest 跳转取 tag，附件名按发版规则拼。
func latestRelease() (tag, assetURL string, err error) {
	client := &http.Client{
		Timeout: 15 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	req, _ := http.NewRequest("GET", "https://github.com/"+updateRepo+"/releases/latest", nil)
	req.Header.Set("User-Agent", "video-template-studio/"+version)
	resp, err := client.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	loc := resp.Header.Get("Location")
	idx := strings.LastIndex(loc, "/tag/")
	if idx < 0 {
		return "", "", fmt.Errorf("GitHub 返回 %s，无法取得最新版本", resp.Status)
	}
	tag = loc[idx+len("/tag/"):]
	asset := fmt.Sprintf("video-template-studio-%s-%s-%s.zip", tag, runtime.GOOS, runtime.GOARCH)
	return tag, "https://github.com/" + updateRepo + "/releases/download/" + tag + "/" + asset, nil
}

func selfUpdate() error {
	latest, url, err := latestRelease()
	if err != nil {
		return err
	}
	if !newerVersion(latest, version) {
		fmt.Printf("已是最新版本 %s\n", version)
		return nil
	}
	fmt.Printf("发现新版本 %s（当前 %s），正在下载…\n", latest, version)
	if err := downloadAndReplace(url); err != nil {
		return err
	}
	fmt.Printf("已升级到 %s，重新启动即可使用新版\n", latest)
	return nil
}

func downloadAndReplace(url string) error {
	client := &http.Client{Timeout: 5 * time.Minute}
	resp, err := client.Get(url)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("下载失败：%s", resp.Status)
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return err
	}
	var binData []byte
	for _, f := range zr.File {
		if strings.HasPrefix(filepath.Base(f.Name), "video-template-studio") {
			rc, err := f.Open()
			if err != nil {
				return err
			}
			binData, err = io.ReadAll(rc)
			rc.Close()
			if err != nil {
				return err
			}
			break
		}
	}
	if len(binData) == 0 {
		return fmt.Errorf("升级包里没找到程序文件")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return err
	}
	tmp := exe + ".new"
	if err := os.WriteFile(tmp, binData, 0o755); err != nil {
		return err
	}
	old := exe + ".old"
	_ = os.Remove(old)
	if err := os.Rename(exe, old); err != nil { // Windows 下运行中的 exe 可以改名
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, exe); err != nil {
		_ = os.Rename(old, exe)
		return err
	}
	_ = os.Remove(old) // Windows 下旧文件可能删不掉，下次启动无碍
	return nil
}

// 只接受本页面发出的更新请求：跨站页面无法带自定义头（会触发预检且无 CORS 放行），
// 防止用户浏览其它网站时被偷偷触发下载替换与重启。
func updateRequestAllowed(r *http.Request) bool {
	if r.Header.Get("X-Update-Confirm") != "1" {
		return false
	}
	if origin := r.Header.Get("Origin"); origin != "" && origin != "http://"+r.Host {
		return false
	}
	return true
}

func handleUpdateCheck(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if !updateRequestAllowed(r) {
		w.WriteHeader(http.StatusForbidden)
		json.NewEncoder(w).Encode(map[string]any{"error": "请求来源不合法"})
		return
	}
	latest, _, err := latestRelease()
	if err != nil {
		json.NewEncoder(w).Encode(map[string]any{"current": version, "error": err.Error()})
		return
	}
	json.NewEncoder(w).Encode(map[string]any{
		"current": version, "latest": latest, "hasUpdate": newerVersion(latest, version),
	})
}

func handleUpdateApply(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	if !updateRequestAllowed(r) {
		w.WriteHeader(http.StatusForbidden)
		json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "请求来源不合法"})
		return
	}
	latest, url, err := latestRelease()
	if err == nil && !newerVersion(latest, version) {
		err = fmt.Errorf("已是最新版本")
	}
	if err == nil {
		err = downloadAndReplace(url)
	}
	if err != nil {
		json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": err.Error()})
		return
	}
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "latest": latest})
	if f, ok := w.(http.Flusher); ok {
		f.Flush()
	}
	// 用新版重启自身（参数不变），旧进程退出
	go func() {
		time.Sleep(300 * time.Millisecond)
		// 先释放端口，新进程才能回到原端口，页面刷新不会落空；
		// VTS_RESTARTED 让新进程不再重复打开浏览器标签页。
		if serverListener != nil {
			_ = serverListener.Close()
		}
		if serverListener6 != nil {
			_ = serverListener6.Close()
		}
		time.Sleep(300 * time.Millisecond)
		if startupExe != "" {
			cmd := exec.Command(startupExe, os.Args[1:]...)
			cmd.Env = append(os.Environ(), "VTS_RESTARTED=1")
			cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
			_ = cmd.Start()
		}
		os.Exit(0)
	}()
}
