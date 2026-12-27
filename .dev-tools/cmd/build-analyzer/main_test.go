package main

import (
	"bytes"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildAnalyzerHelpAndMissingScript(t *testing.T) {
	var out, errBuf bytes.Buffer
	if code := run([]string{"--help"}, &out, &errBuf); code != 0 {
		t.Fatalf("expected --help exit 0, got %d (%s)", code, errBuf.String())
	}
	if !strings.Contains(out.String(), "build-analyzer") {
		t.Fatalf("expected usage to mention build-analyzer, got %q", out.String())
	}

	out.Reset()
	errBuf.Reset()
	tmp := t.TempDir()
	if code := run([]string{"--root", tmp}, &out, &errBuf); code == 0 {
		t.Fatalf("expected missing build script to fail, got 0")
	}
	if !strings.Contains(errBuf.String(), "缺少命令分析器构建脚本") {
		t.Fatalf("expected missing-script diagnostic, got %q", errBuf.String())
	}
}

func TestBuildScriptCommandSelection(t *testing.T) {
	root := filepath.Join("repo")
	winCmd, winArgs, winScript := buildScriptCommand(root, "windows")
	if winCmd != "cmd" || len(winArgs) != 3 || !strings.HasSuffix(winScript, "build.cmd") {
		t.Fatalf("unexpected windows command: %s %v (%s)", winCmd, winArgs, winScript)
	}

	nixCmd, nixArgs, nixScript := buildScriptCommand(root, "linux")
	if nixCmd != "bash" || len(nixArgs) != 1 || !strings.HasSuffix(nixScript, "build.sh") {
		t.Fatalf("unexpected linux command: %s %v (%s)", nixCmd, nixArgs, nixScript)
	}
}
