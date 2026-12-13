// BOILER ROOM STUDIO serves the packaged files over loopback for persistent browser storage.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const appURL = "http://localhost:8765/"
const appTitle = "BOILER ROOM STUDIO 3.3.1"

func appDirectory() string {
	name, err := os.Executable()
	if err != nil {
		return "dist"
	}
	base := filepath.Dir(name)
	for _, dir := range []string{filepath.Join(base, "dist"), filepath.Join(base, "../Resources/dist"), filepath.Join(base, "../dist")} {
		if st, err := os.Stat(filepath.Join(dir, "index.html")); err == nil && !st.IsDir() {
			return dir
		}
	}
	return filepath.Join(base, "dist")
}

func openApp(url string) {
	var command string
	switch runtime.GOOS {
	case "darwin":
		command = "/usr/bin/open"
	case "linux":
		command = "xdg-open"
	default:
		return
	}
	if err := exec.Command(command, url).Start(); err != nil {
		fmt.Fprintln(os.Stderr, "Откройте в браузере", url)
	}
}

func run() error {
	dir := flag.String("dir", appDirectory(), "папка с готовой сборкой")
	selfTest := flag.Bool("check", false, "проверить комплект файлов")
	noOpen := flag.Bool("no-open", false, "показать адрес без запуска браузера")
	flag.Parse()
	for _, file := range []string{"index.html", "sw.js", "manifest.webmanifest"} {
		if _, err := os.Stat(filepath.Join(*dir, file)); err != nil {
			return fmt.Errorf("не найден файл %s: %w", file, err)
		}
	}
	if *selfTest {
		fmt.Println("Комплект локальных ресурсов найден.")
		return nil
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:8765")
	if err != nil {
		client := http.Client{Timeout: 1300 * time.Millisecond}
		res, other := client.Get(appURL + "__boiler_room_studio")
		if other == nil {
			defer res.Body.Close()
			body, _ := io.ReadAll(io.LimitReader(res.Body, 64))
			if strings.TrimSpace(string(body)) == appTitle {
				if !*noOpen {
					openApp(appURL)
				}
				return nil
			}
		}
		return fmt.Errorf("адрес localhost:8765 занят. Закройте предыдущий запущенный лаунчер: %w", err)
	}
	defer ln.Close()
	files := http.FileServer(http.Dir(*dir))
	mux := http.NewServeMux()
	mux.HandleFunc("/__boiler_room_studio", func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprintln(w, appTitle)
	})
	mux.Handle("/", files)
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "localhost:8765" && r.Host != "127.0.0.1:8765" {
			http.Error(w, "Localhost only", http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.URL.Path == "/" || r.URL.Path == "/sw.js" || r.URL.Path == "/index.html" {
			w.Header().Set("Cache-Control", "no-cache")
		}
		mux.ServeHTTP(w, r)
	})}
	fmt.Println("BOILER ROOM STUDIO ·", appURL)
	if !*noOpen {
		openApp(appURL)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	go func() {
		<-ctx.Done()
		_ = server.Close()
	}()
	if err := server.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "BOILER ROOM STUDIO:", err)
		os.Exit(1)
	}
}
