package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"eucli-box-ai-tools-devtools/common/toolutil"
)

func TestVerifyStaticLintHelp(t *testing.T) {
	var out, errBuf bytes.Buffer
	if code := run([]string{"--help"}, &out, &errBuf); code != 0 {
		t.Fatalf("expected --help exit 0, got %d", code)
	}
}

func TestSkipsDevWorkspaceInDiscoverAndGofmt(t *testing.T) {
	tmp := t.TempDir()
	if err := os.WriteFile(filepath.Join(tmp, "go.mod"), []byte("module rootmod\n\ngo 1.24\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmp, "main.go"), []byte("package main\n\nfunc main() {}\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	fakeModDir := filepath.Join(tmp, ".dev-workspace", "ca-target", "fake-mod")
	if err := os.MkdirAll(fakeModDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fakeModDir, "go.mod"), []byte("module fakemod\n\ngo 1.24\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmp, ".dev-workspace", "unformatted.go"), []byte("package bad\nfunc   x( ){}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fakeModDir, "bad.go"), []byte("package bad\nfunc   y( ){}\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	modules := discoverGoModules(tmp)
	if len(modules) != 1 || modules[0].dir != tmp {
		t.Fatalf("expected only root module %q, got %+v", tmp, modules)
	}

	if err := checkGofmt(tmp); err != nil {
		t.Fatalf("expected checkGofmt to skip .dev-workspace, got error: %v", err)
	}
}

// TestNegativeProofForbidigoAndDepguard verifies our real .golangci.yml v2
// catches BOTH bare sleep (forbidigo) AND forbidden sibling imports (depguard).
func TestNegativeProofForbidigoAndDepguard(t *testing.T) {
	if _, _, err := toolutil.ResolveBinary("", lintBinEnvVar, "golangci-lint"); err != nil {
		if strings.EqualFold(os.Getenv("CI"), "true") {
			t.Fatalf("golangci-lint MUST be installed in CI: %v", err)
		}
		t.Skip("golangci-lint not found via GOLANGCI_LINT_BIN or PATH")
	}
	repoCfg, err := filepath.Abs(filepath.Join("..", "..", ".golangci.yml"))
	if err != nil {
		t.Fatal(err)
	}
	cfgBytes, err := os.ReadFile(repoCfg)
	if err != nil {
		t.Fatal(err)
	}

	t.Run("forbidigo-sleep", func(t *testing.T) {
		tmp := t.TempDir()
		_ = os.WriteFile(filepath.Join(tmp, "go.mod"), []byte("module badlint\n\ngo 1.24\n"), 0o644)
		_ = os.WriteFile(filepath.Join(tmp, ".golangci.yml"), cfgBytes, 0o644)
		badSrc := "package main\n\nimport \"time\"\n\nfunc main() {\n\ttime." + "Sleep(time.Millisecond)\n}\n"
		_ = os.WriteFile(filepath.Join(tmp, "main.go"), []byte(badSrc), 0o644)

		var out, errBuf bytes.Buffer
		if code := run([]string{"--root", tmp}, &out, &errBuf); code == 0 {
			t.Fatal("expected forbidigo rule to reject bare sleep call")
		}
		if !strings.Contains(out.String()+errBuf.String(), "forbidigo") {
			t.Fatalf("expected forbidigo diagnostic, got:\n%s\n%s", out.String(), errBuf.String())
		}
	})

	t.Run("depguard-sibling-cmd", func(t *testing.T) {
		tmp := t.TempDir()
		_ = os.MkdirAll(filepath.Join(tmp, "cmd", "a"), 0o755)
		_ = os.MkdirAll(filepath.Join(tmp, "cmd", "b"), 0o755)
		_ = os.WriteFile(filepath.Join(tmp, "go.mod"), []byte("module eucli-box-ai-tools-devtools\n\ngo 1.24\n"), 0o644)
		_ = os.WriteFile(filepath.Join(tmp, ".golangci.yml"), cfgBytes, 0o644)
		_ = os.WriteFile(filepath.Join(tmp, "cmd", "b", "b.go"), []byte("package b\n\nfunc Ping() {}\n"), 0o644)
		_ = os.WriteFile(filepath.Join(tmp, "cmd", "a", "main.go"), []byte("package main\n\nimport \"eucli-box-ai-tools-devtools/cmd/b\"\n\nfunc main() { b.Ping() }\n"), 0o644)

		var out, errBuf bytes.Buffer
		if code := run([]string{"--root", tmp}, &out, &errBuf); code == 0 {
			t.Fatal("expected depguard rule to reject sibling cmd import")
		}
		if !strings.Contains(out.String()+errBuf.String(), "depguard") {
			t.Fatalf("expected depguard diagnostic, got:\n%s\n%s", out.String(), errBuf.String())
		}
	})
}
