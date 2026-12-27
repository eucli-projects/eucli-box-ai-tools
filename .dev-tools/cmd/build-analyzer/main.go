package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"

	"eucli-box-ai-tools-devtools/common/toolutil"
)

const analyzerBuildTimeout = 10 * time.Minute

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("build-analyzer", flag.ContinueOnError)
	fs.SetOutput(stderr)
	root := fs.String("root", ".", "目标仓库根目录")
	fs.Usage = func() {
		_, _ = fmt.Fprintf(stdout, "用法: build-analyzer [--root <DIR>]\n\n跨平台调用 shell_command 命令分析器构建脚本（Windows: build.cmd，Unix: build.sh）。\n")
		fs.SetOutput(stdout)
		fs.PrintDefaults()
	}
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	absRoot, err := toolutil.CanonicalPath(*root)
	if err != nil {
		_, _ = fmt.Fprintf(stderr, "[build-analyzer] %v\n", err)
		return 2
	}

	name, cmdArgs, scriptPath := buildScriptCommand(absRoot, runtime.GOOS)
	if !toolutil.PathFileExists(scriptPath) {
		_, _ = fmt.Fprintf(stderr, "[build-analyzer] 缺少命令分析器构建脚本: %s\n", scriptPath)
		return 1
	}

	ctx, cancel := context.WithTimeout(context.Background(), analyzerBuildTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, name, cmdArgs...)
	cmd.Dir = absRoot
	cmd.Stdout = stdout
	cmd.Stderr = stderr
	if err := cmd.Run(); err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return exitErr.ExitCode()
		}
		_, _ = fmt.Fprintf(stderr, "[build-analyzer] 构建执行失败: %v\n", err)
		return 1
	}
	return 0
}

func buildScriptCommand(absRoot, goos string) (string, []string, string) {
	analyzerDir := filepath.Join(absRoot, "tools", "shell_command", "analyzer")
	if goos == "windows" {
		script := filepath.Join(analyzerDir, "build.cmd")
		return "cmd", []string{"/d", "/c", script}, script
	}
	script := filepath.Join(analyzerDir, "build.sh")
	return "bash", []string{script}, script
}
