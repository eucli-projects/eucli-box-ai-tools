# eucli-box AI Tools

本仓库承载 `eucli-box` 全部独立 AI 工具的源码、测试与 GitHub Release 发行成品。

## 场景速查

- **快速本地自检**：运行 `eucli-run run eucli-box-ai-tools verify-fast`（依次执行 `verify-static` 全量静态门禁/元自检/Rust Clippy 与 `verify-unit` 全部单测；离线全量验收运行 `verify-all-local`，或由 `verify-all` 经 `ci-route` 路由云端 CI）；单独文档门禁运行 `eucli-run run eucli-box-ai-tools doc-check`（对应云端 `.github/workflows/doc-check.yml`）。
- **准备 `shell_command` 随包资产**：用 [开发与发布资产工具](.dev-tools/README.md) 的 `prepare-tool-assets.mjs` 一键组装并探活随包 Provider 与命令分析器，不手拼产物。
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

### 二、随包资产、命令分析器与开发治理底座（[开发工具总索引](.dev-tools/README.md)）

| 模块 / 工具 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [命令分析器 (`shell_command/analyzer`)](tools/shell_command/analyzer/README.md) | `shell_command` 随包 Rust 命令静态安全分析器协议、构建与测试说明 | 修改命令安全分类规则或调试分析器构建时 |
| [命令提供方资产 (`shell_command/providers`)](tools/shell_command/providers/README.md) | `shell_command` 随包 Shell Provider（Git Bash / PowerShell / Nushell）的叠加层组装契约 | 维护随包 Shell 提供方路径或发布资产校验时 |
| [开发与发布资产工具 (`.dev-tools/`)](.dev-tools/README.md) | 仓库级纯 Go 验证治理底座与零依赖发布资产叠加层脚本 `prepare-tool-assets.mjs`、`recipes.json` 配方清单 | 更新随包外部资产版本、校验 SHA-256 或维护测试治理底座时 |
| [共享支撑底座 (`common/`)](.dev-tools/common/README.md) | 零依赖公共支撑：自隔离会话、进程树回收、哨兵目录、零污染守卫、造数引擎与 CI 路由 | 维护或扩展仓库级验证原子与造数主题时 |
| [跨平台动作执行器 (`run-actions`)](.dev-tools/cmd/run-actions/README.md) | 按 `eucli-run.json` 顺序编排薄封装动作并带循环调用栈保护 | 维护分层验证入口时 |
| [云端 CI 路由器 (`ci-route`)](.dev-tools/cmd/ci-route/README.md) | 将 `verify-all` / `verify-instances` 默认路由云端 CI（跑完自动归档日志）并保留 `*-local` 兜底 | 排查云端验证路由或离线兜底时 |
| [云端日志滚动档案 (`ci-logs`)](.dev-tools/cmd/ci-logs/README.md) | 增量拉取最近 100 次云端测试与发版完整日志、作业耗时与汇总索引，自适应单仓/多分支空间落点并自带局部忽略 | 定期复盘云端耗时瓶颈、偶发抖动与历史失败根因时 |
| [命令分析器构建包装器 (`build-analyzer`)](.dev-tools/cmd/build-analyzer/README.md) | 跨平台调用 `build.cmd` / `build.sh` 构建开发态 `command-analyzer` 二进制 | 本地或双平台 CI 构建 `shell_command` 命令分析器时 |
| [测试数据生成器 (`eucli-testdata`)](.dev-tools/cmd/eucli-testdata/README.md) | **推荐日常开发与排障首选**：确定性外部目录测试数据生成器（`list` / `generate` / `clean`） | 日常开发、联调、压测与复现缺陷准备隔离数据时 |

### 三、独立验证原子（均可独立直调且自带负向反证）

| 验证原子 | 干嘛的 | 覆盖边界 |
| --- | --- | --- |
| [静态文档体检 (`verify-doc-check`)](.dev-tools/cmd/verify-doc-check/README.md) | `edm` 严格一跳文档门禁与双项负向反证 | 死链、野文档、一跳深度与依赖锚点 |
| [静态密钥扫描 (`verify-secret-scan`)](.dev-tools/cmd/verify-secret-scan/README.md) | `gitleaks` 三模式脱敏扫描与陷阱负向反证 | 工作区、暂存区、全历史与官方规则继承 |
| [静态代码检查 (`verify-static-lint`)](.dev-tools/cmd/verify-static-lint/README.md) | `gofmt`、`go build`、`go vet` 与 `golangci-lint` | 根模块与 `.dev-tools` 双模块 Go 基线门禁 |
| [单一事实源基线 (`verify-ssot`)](.dev-tools/cmd/verify-ssot/README.md) | 通用基线 + 模板提示：核对受管清单版本一致性并输出五类单一事实源核查方向 | 跨清单版本漂移/畸形清单拦截及 `template_baseline` 定制引导 |
| [多栈 Lint 配置基线 (`verify-lint-baseline`)](.dev-tools/cmd/verify-lint-baseline/README.md) | 通用基线 + 模板提示：递归扫描核对 Rust/TS/Python 严格 Lint 基线（`LINT-09/10/11`） | 守护 `tools/shell_command/analyzer/Cargo.toml` Clippy 严格基线及定制引导 |
| [硬编码超时反模式基线 (`verify-timeout-baseline`)](.dev-tools/cmd/verify-timeout-baseline/README.md) | 通用基线 + 模板提示：全仓扫描非测试 Go 与 JS/TS 裸写硬编码超时（`AP-01`） | Go `http.Client.Timeout` / `context.WithTimeout` 与 JS/TS `AbortSignal.timeout` 拦截 |
| [测试体系元自检 (`verify-test-system`)](.dev-tools/cmd/verify-test-system/README.md) | 校验测试治理体系自身全部技术栈无关硬规范 | 隔离（含 `tools/` 同级隔离 `ISO-02`）、原子、配置、CI 防互杀与防重触发 (`CI-01`/`CI-02`)、单文件行数 (`SIZE-01`) 与文档洁净度 |
| [隔离与进程树自检 (`verify-isolation`)](.dev-tools/cmd/verify-isolation/README.md) | 真实探针黑盒验证五项隔离与进程树不变量 | 并发、锁/端口冲突、优先级、孙进程清零与零污染 |
| [测试数据基线与端到端验收 (`verify-testdata`)](.dev-tools/cmd/verify-testdata/README.md) | 通用基线 + 模板提示：校验 `eucli-testdata` 目录与全生命周期确定性契约，并提醒日常推荐用法及按仓接入业务主题 | `--static` 快速目录核验与模板提示接入 `verify-static`，全套确定性/防重追加/路径守卫/安全回收与零污染黑盒验收接入 `verify-instances-local` |
| [可复现构建验收 (`verify-repro-build`)](.dev-tools/cmd/verify-repro-build/README.md) | 双目录独立缓存验证工具二进制 SHA-256 逐字节一致 | 校验 `./tools/file_reader/cmd/file_reader` 可复现构建与零污染 |
| [性能基准验收 (`verify-benchmark`)](.dev-tools/cmd/verify-benchmark/README.md) | 预热加多轮采样的中位数/P95 性能门禁原子 | 绝对耗时阈值与基线 JSON 回归退化双重门禁 |

### 四、按仓定制占位入口（运行即提示补全或删除）

| 占位入口 | 对应场景 | 处理方式 |
| --- | --- | --- |
| [功能正确性 (`verify-functional`)](.dev-tools/cmd/verify-functional/README.md) | 工具业务逻辑契约、异常分支、历史回归与属性/模糊测试 | 运行查看指引；适用时就地替换，不适用直接删除 |
| [数据迁移与恢复 (`verify-data-migration`)](.dev-tools/cmd/verify-data-migration/README.md) | 工具本地持久化跨版本升级、旧版兼容、回滚与局部损坏防护 | 运行查看指引；适用时就地替换，不适用直接删除 |
| [子进程安全与进程树 (`verify-subprocess-safety`)](.dev-tools/cmd/verify-subprocess-safety/README.md) | `shell_command` 派生外部子进程的限流、防洪与整棵进程树清理 | 运行查看指引；适用时就地替换，不适用直接删除 |
| [安全策略判定 (`verify-security-policy`)](.dev-tools/cmd/verify-security-policy/README.md) | 命令安全分析、路径穿越守卫、输入清洗与权限过滤 | 运行查看指引；适用时就地替换，不适用直接删除 |
| [云端构建缓存互通 (`verify-build-cache`)](.dev-tools/cmd/verify-build-cache/README.md) | 核对日常 CI 与发版流的 Rust/Go 依赖与编译缓存互通 | 运行查看指引；适用时就地落实，不适用直接删除 |
| [路径与文件名函数化归口 (`verify-path-centralization`)](.dev-tools/cmd/verify-path-centralization/README.md) | 工具配置、数据、缓存、日志等路径与文件名收敛到入口函数派生 | 运行查看指引；适用时就地替换，不适用直接删除 |

## 本地验证

```powershell
# 快速本地自检：静态检查、Rust Clippy、密钥/文档体检、元自检与全部单元测试
eucli-run run eucli-box-ai-tools verify-fast

# 离线全量验收（对应云端 CI verify-all-local；verify-all 默认经 ci-route 路由云端）
eucli-run run eucli-box-ai-tools verify-all-local

# 执行文档 1-hop 结构与锚点严格体检（对应云端 Doc Check 门禁）
eucli-run run eucli-box-ai-tools doc-check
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

<!-- edm-dep: eucli-run.json @ f398944913d9 -->
