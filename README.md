# eucli-box AI Tools

本仓库承载 `eucli-box` 全部独立 AI 工具的源码、测试与 GitHub Release 发行成品。

## 场景速查

- **改动全量验证**：运行 `eucli-run run eucli-box-ai-tools verify-unit`（构建 `command-analyzer` 并依次执行 Rust 分析器单测、Go `vet`/`test`/`build` 与 `.dev-tools` 脚本单测，对应云端 `.github/workflows/ci.yml`）；文档与目录门禁运行 `eucli-run run eucli-box-ai-tools doc-check`（`edm check --strict .`，对应云端 `.github/workflows/doc-check.yml`）。
- **准备 `shell_command` 随包资产**：用 [发布资产工具](.dev-tools/README.md) 的 `prepare-tool-assets.mjs` 一键组装并探活随包 Provider 与命令分析器，不手拼产物。
- **新建或发布 AI 工具**：新工具复用 [`_tool_template`](tools/_tool_template/README.md) 公共底座；发布统一触发 `.github/workflows/release.yml`（预演加 `-f dry_run=true`）。

## 完整总目录

### 一、自治 AI 工具（[AI 工具区](tools/README.md)）

| 工具 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [ai-image](tools/ai-image/README.md) | 多运营商 AI 绘图工具（支持参考图、声明式适配与结果挂回会话） | 修改或排查 AI 绘图工具与凭据配置时 |
| [context7](tools/context7/README.md) | Context7 公开文档查询工具（`search` 查库 ID + `docs` 拉片段） | 修改或排查第三方库官方文档查询时 |
| [everything](tools/everything/README.md) | 本机文件极速搜索工具（对接 Everything JSON-RPC 接口） | 修改或排查本机文件搜索协议与参数时 |
| [file_editor](tools/file_editor/README.md) | 受限文本文件写入、精确替换与多文件结构化补丁编辑工具 | 修改或排查文件编辑、哈希校验与补丁行为时 |
| [file_reader](tools/file_reader/README.md) | 只读文本文件查看、目录列举、通配与正则搜索工具 | 修改或排查文件读取窗口、编码或搜索截断时 |
| [image_reader](tools/image_reader/README.md) | 本地图片读取与按需压缩工具（加载磁盘图片进入当前会话） | 修改或排查本地读图格式校验或压缩策略时 |
| [session_image](tools/session_image/README.md) | 会话图片引用工具（按附件 ID 将历史图片挂回当前回复） | 修改或排查会话历史图片按 ID 引用时 |
| [shell_command](tools/shell_command/README.md) | 本地一次性非交互命令执行工具（多随包 Shell Provider + 预热 + 安全分析） | 修改或排查命令执行、输出截断或 Provider 调度时 |
| [subagent](tools/subagent/README.md) | 子代理消息派发与角色名册查询工具（`send` / `list` 与审批透传） | 修改或排查子代理调用、会话续接或审批链路时 |
| [web_fetch](tools/web_fetch/README.md) | 单页网页抓取工具（浏览器身份 + TLS 指纹 + 封锁重试 + Markdown 渲染） | 修改或排查网页拉取、代理或反封锁重试策略时 |
| [web_search](tools/web_search/README.md) | 统一网络搜索工具（支持 Tavily、AnySearch 与知乎搜索） | 修改或排查联网搜索 Provider 适配与归一化时 |
| [_tool_template](tools/_tool_template/README.md) | 新 AI 工具公共底座模板（标准入口、控制协议、数据迁移与随包骨架） | 新建 AI 工具或升级工具公共底座时 |

### 二、随包资产、命令分析器与发布工具

| 模块 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [命令分析器 (`shell_command/analyzer`)](tools/shell_command/analyzer/README.md) | `shell_command` 随包 Rust 命令静态安全分析器协议、构建与测试说明 | 修改命令安全分类规则或调试分析器构建时 |
| [命令提供方资产 (`shell_command/providers`)](tools/shell_command/providers/README.md) | `shell_command` 随包 Shell Provider（Git Bash / PowerShell / Nushell）的叠加层组装契约 | 维护随包 Shell 提供方路径或发布资产校验时 |
| [发布资产工具 (`.dev-tools/`)](.dev-tools/README.md) | 零依赖发布资产叠加层脚本 `prepare-tool-assets.mjs`、测试与 `recipes.json` 配方清单 | 更新随包外部资产版本、校验 SHA-256 或调试发布叠加层时 |

## 本地验证

```powershell
# 准备 shell_command 命令分析器并运行全部单元测试、vet、build 与脚本测试（对应云端 CI 门禁）
eucli-run run eucli-box-ai-tools verify-unit

# 执行文档 1-hop 结构与锚点严格体检（对应云端 Doc Check 门禁）
eucli-run run eucli-box-ai-tools doc-check

# 仅运行 Go 工具测试（需先完成 command-analyzer 构建）
go test -count=1 ./tools/...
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

工作流底层调用 `eucli-projects/eucli-box-release-workflows/.github/workflows/release-box-artifact.yml@main`，成品发布至本仓 GitHub Releases 并原子更新 [eucli-projects/eucli-box-series-release](https://github.com/eucli-projects/eucli-box-series-release) 的 `release-catalog/index.json`（组织公开仓自动继承 `INDEX_REPO_TOKEN`）。

### 可选方式（本地发布）

仅在明确要求本地执行时，使用同一套零依赖域发布引擎 `eucli-projects/eucli-box-release-workflows`（配合 Layer-1 核心仓 `eucli-projects/release-workflows`）：

```powershell
# 无外部随包资产的工具（例如 file_reader）
node <eucli-box-release-workflows>/bin/box-release.mjs --core <release-workflows> --repo . --kind tool --id <tool-id> --dry-run

# 声明了随包资产的工具（例如 shell_command）：先准备并校验 staging overlay（providers/* 与 analyzer/command-analyzer.exe），再传入 --overlay-dir
node .dev-tools/prepare-tool-assets.mjs --id shell_command --out-dir <tmp-overlay>
node <eucli-box-release-workflows>/bin/box-release.mjs --core <release-workflows> --repo . --kind tool --id shell_command --overlay-dir <tmp-overlay> --dry-run
```

> 去掉 `--dry-run` 执行真实本地发布时，环境中必须提供 `GITHUB_TOKEN` 与 `INDEX_REPO_TOKEN`。

<!-- edm-dep: eucli-run.json @ 9d836530608a -->
