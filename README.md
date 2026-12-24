# eucli-box AI Tools

本仓库承载 `eucli-box` 全部独立 AI 工具的源码、测试与 GitHub Release 发行成品。

## 仓库结构

- `tools/`：各自治 AI 工具源码（Go）及 `shell_command` 命令分析器（Rust）。
- `.dev-tools/release-tool.mjs`：无污染工具构建、离线打包校验与无状态发布脚本（调用 `eucli-release` 发布到本仓库 Release，并更新统一索引 `eucli-projects/eucli-box-series-release`）。
- `.dev-tools/recipes.json`：`shell_command` 外部资产配方清单。
- `eucli-run.json`：`eucli-run` 仓库动作清单。

## 本地验证

```powershell
# 准备 shell_command 命令分析器并运行全部单元测试
eucli-run run eucli-box-ai-tools verify-unit

# 仅运行 Go 工具测试（需先完成 command-analyzer 构建）
go test ./tools/...

# 离线构建与 ZIP / SHA256 校验（不污染工作区）
node .dev-tools/release-tool.mjs --id file_reader --offline-only
```

## 正式发布

```powershell
# 预演发布（校验版本、构建产物与远端索引，不写入 GitHub）
node .dev-tools/release-tool.mjs --id <tool-id> --dry-run

# 正式发布至 eucli-projects/eucli-box-ai-tools Release 并同步统一索引
node .dev-tools/release-tool.mjs --id <tool-id>
```

统一版本索引统一维护于 https://github.com/eucli-projects/eucli-box-series-release 。
