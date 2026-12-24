# eucli-box AI Tools

本仓库承载 `eucli-box` 全部独立 AI 工具的源码、测试与 GitHub Release 发行成品。

## 仓库结构

- [`tools/`](tools/README.md)：各自治 AI 工具源码（Go）及 `shell_command` 命令分析器（Rust）。
- `.dev-tools/recipes.json`：`shell_command` 外部资产配方清单。
- `.dev-tools/prepare-tool-assets.mjs`：零依赖外部 Provider 资产准备与校验脚本（供云端与本地发布共用）。
- `.github/workflows/release.yml`：AI 工具云端发布工作流（调用统一零依赖引擎 `eucli-projects/release-workflows`）。
- `eucli-run.json`：`eucli-run` 仓库动作清单。

## 本地验证

```powershell
# 准备 shell_command 命令分析器并运行全部单元测试
eucli-run run eucli-box-ai-tools verify-unit

# 仅运行 Go 工具测试（需先完成 command-analyzer 构建）
go test ./tools/...
```

## 正式发布

### 默认方式（云端发布）

通过 GitHub Actions 手动触发 `.github/workflows/release.yml`：

```powershell
# 预演发布（运行单测、构建产物并校验远端索引，不写入 GitHub）
gh workflow run release.yml -f artifact_id=<tool-id> -f dry_run=true

# 正式发布至本仓 GitHub Releases 并原子更新统一索引
gh workflow run release.yml -f artifact_id=<tool-id>
```

工作流底层调用 `eucli-projects/release-workflows/.github/workflows/release-box-artifact.yml@main`，成品发布至本仓 GitHub Releases 并原子更新 [eucli-projects/eucli-box-series-release](https://github.com/eucli-projects/eucli-box-series-release) 的 `release-catalog/index.json`（组织公开仓自动继承 `INDEX_REPO_TOKEN`）。

### 可选方式（本地发布）

仅在明确要求本地执行时，使用同一套零依赖引擎 `eucli-projects/release-workflows`（不使用已退役的旧版外部发布 CLI）：

```powershell
# 无外部随包 Provider 的工具（例如 file_reader）
node <release-workflows>/bin/release.mjs box-artifact --repo . --kind tool --id <tool-id> --dry-run

# 声明了随包 Provider 的工具（例如 shell_command）：先准备并校验外部 Provider，再传入 --providers-dir
node .dev-tools/prepare-tool-assets.mjs --id shell_command --out-dir <tmp-providers>
node <release-workflows>/bin/release.mjs box-artifact --repo . --kind tool --id shell_command --providers-dir <tmp-providers> --dry-run
```

> 去掉 `--dry-run` 执行真实本地发布时，环境中必须提供 `GITHUB_TOKEN` 与 `INDEX_REPO_TOKEN`。
