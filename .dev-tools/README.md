> 归属：[仓库总入口](../README.md)

# `.dev-tools`：开发工具、验证治理与发布资产隔离区

本目录承载两类与产品业务源码物理隔离的仓库级工具：
1. **纯标准库 Go 测试与治理底座**（对齐 `eucli-test-base@0.8.0`）：独立 `go.mod`、零第三方依赖，产品代码禁止导入本目录；同级 `cmd/*` 禁止互引，公共能力沉淀在 [common/](common/README.md)。
2. **零依赖 Node.js 发布资产叠加层工具**：`prepare-tool-assets.mjs`、模块化辅助目录 `asset-prep/`、`recipes.json` 配方清单与 `prepare-tool-assets.test.mjs` 单元测试，供 `.github/workflows/release.yml` 与本地发布共用。

## 一、发布资产叠加层文件清单

| 文件 / 目录 | 职责 |
| --- | --- |
| `prepare-tool-assets.mjs` | 发布资产准备入口与编排：读取 `tools/<id>/toolpack.json` 与 `recipes.json`，组装随包 Shell Provider（生成 `THIRD_PARTY_NOTICES.md`）并构建/探活 `shell_command` 命令分析器，输出至 `--out-dir` 供发布引擎通过 `--overlay-dir` 合并打包 |
| `asset-prep/` | `prepare-tool-assets.mjs` 的内部模块化拆分（`io.mjs` 路径安全与下载校验、`archive.mjs` 压缩包与配方组装、`probes.mjs` Provider 与命令分析器构建/探活） |
| `recipes.json` | 随包外部资产（`git-bash`、`powershell`、`nushell`）与命令分析器（`command-analyzer-root`）的配方清单，锁死上游地址、精确字节数、SHA-256 与必填文件校验规则 |
| `prepare-tool-assets.test.mjs` | 零依赖 `node:test` 单元测试，覆盖参数解析、资产计划、校验下载、压缩包组装与探活契约 |

## 二、测试与治理底座目录导航

| 模块 / 命令 | 干嘛的 | 什么时候用 |
| --- | --- | --- |
| [common/](common/README.md) | 零依赖公共底座（自隔离、进程树、造数引擎、CI 路由、动作调度与预览原语） | 新增或扩展验证原子与业务造数主题时 |
| [cmd/run-actions/](cmd/run-actions/README.md) | 跨平台读取 `eucli-run.json` 顺序编排薄封装动作 | 本地或云端 CI 触发组合验证入口时 |
| [cmd/ci-route/](cmd/ci-route/README.md) | 将重型验证默认路由到云端 CI（结束后自动归档日志）并保留离线本地兜底 | 触发 `verify-all` / `verify-instances` 时 |
| [cmd/ci-logs/](cmd/ci-logs/README.md) | 云端测试与发版运行日志本机 100 次滚动归档工具（`ci-logs-sync`） | 增量补拉最近 100 次云端日志与汇总索引用于定期复盘时 |
| [cmd/build-analyzer/](cmd/build-analyzer/README.md) | 跨平台调度 `shell_command` 命令分析器构建脚本（Windows `build.cmd` / Unix `build.sh`） | 本地或 CI 准备开发态命令分析器二进制时 |
| [cmd/eucli-testdata/](cmd/eucli-testdata/README.md) | **推荐日常开发与排障使用**：测试数据即代码命令行工具（`list` / `generate` / `clean`） | 日常开发、联调、压测与复现缺陷外部目录注入隔离数据时 |
| [cmd/verify-doc-check/](cmd/verify-doc-check/README.md) | `edm` 严格一跳文档体检原子与双项负向反证 | 验证文档树零死链与一跳直达时 |
| [cmd/verify-secret-scan/](cmd/verify-secret-scan/README.md) | `gitleaks` 三模式脱敏密钥扫描原子与陷阱反证 | 验证工作区、暂存区与全历史零凭据泄露时 |
| [cmd/verify-static-lint/](cmd/verify-static-lint/README.md) | `gofmt` + `go build` + `go vet` + `golangci-lint` 静态代码检查原子 | 验证根模块与 `.dev-tools` 编译、类型与 Lint 基线时 |
| [cmd/verify-ssot/](cmd/verify-ssot/README.md) | 跨清单版本一致性通用基线与单一事实源按仓定制引导原子 | 校验多清单版本单一事实源并核查跨边界一致性时 |
| [cmd/verify-lint-baseline/](cmd/verify-lint-baseline/README.md) | 递归多栈（Rust/TS/Python）严格 Lint 配置基线（`LINT-09/10/11`）与定制引导原子 | 核对 `command-analyzer` Cargo Clippy 严格基线与扩展覆盖时 |
| [cmd/verify-timeout-baseline/](cmd/verify-timeout-baseline/README.md) | 全仓 Go 与 JS/TS 一刀切硬编码超时基线（`AP-01`）与定制引导原子 | 拦截裸写硬编码超时字面量并核查跨语言超时与活性管理时 |
| [cmd/verify-test-system/](cmd/verify-test-system/README.md) | 测试与治理体系合规元自检原子（含 `SIZE-01`、`ISO-02` 与 `CI-01`/`CI-02`） | 校验仓库测试体系自身是否遵守全部硬规范时 |
| [cmd/verify-isolation/](cmd/verify-isolation/README.md) | 自隔离会话、并发、锁/端口冲突与进程树清零验收原子 | 校验隔离底座与零污染承诺时 |
| [cmd/verify-testdata/](cmd/verify-testdata/README.md) | 造数目录与确定性/增量/守卫/回收验收及模板基线定制引导原子（含 `--static` 快检与 `--json`） | 校验测试数据生成器契约并在快检/全检中提醒接入真实业务造数主题时 |
| [cmd/verify-repro-build/](cmd/verify-repro-build/README.md) | 双目录独立缓存逐字节 SHA-256 可复现构建验收原子 | 校验工具二进制构建可复现性与工作区零污染时 |
| [cmd/verify-benchmark/](cmd/verify-benchmark/README.md) | 预热多轮中位数/P95 与基线回归性能验收原子 | 验证绝对耗时上限或防止性能静默退化时 |

## 三、按仓定制占位入口

以下 6 颗适用于本仓场景的按仓定制入口通过 `verify-placeholders` 接入 `verify-instances-local`；运行即打印适用条件、补全方向与丢弃说明（均支持 `--json`）：

| 占位入口 | 对应场景 |
| --- | --- |
| [cmd/verify-functional/](cmd/verify-functional/README.md) | 工具业务契约与功能正确性验证 |
| [cmd/verify-data-migration/](cmd/verify-data-migration/README.md) | 工具本地数据迁移与故障恢复安全 |
| [cmd/verify-subprocess-safety/](cmd/verify-subprocess-safety/README.md) | `shell_command` 子进程限流与进程树安全终止 |
| [cmd/verify-security-policy/](cmd/verify-security-policy/README.md) | 命令安全分析与路径穿越策略判定验证 |
| [cmd/verify-build-cache/](cmd/verify-build-cache/README.md) | 日常 CI 与发版流 Rust/Go 构建缓存互通 |
| [cmd/verify-path-centralization/](cmd/verify-path-centralization/README.md) | 工具配置、数据、缓存路径与文件名函数化归口 |

## 常用命令

```powershell
# 为声明了随包资产的工具准备并校验 staging overlay（默认缓存于 .dev-workspace/asset-cache）
node .dev-tools/prepare-tool-assets.mjs --id shell_command --out-dir <tmp-overlay>

# 可选参数：--cache-dir <dir>、--repo <dir>、--recipes <path>、--skip-probe

# 运行发布资产准备脚本单元测试
node --test .dev-tools/prepare-tool-assets.test.mjs

# 运行纯 Go 测试底座自测
go -C .dev-tools test -count=1 ./...
```

<!-- edm-dep: .dev-tools/recipes.json @ 355de25f022f -->
