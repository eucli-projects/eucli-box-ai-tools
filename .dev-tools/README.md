> 归属：[仓库总入口](../README.md)

# .dev-tools：发布资产叠加层与工具配方

本目录存放 `eucli-box-ai-tools` 的零依赖发布资产准备脚本、外部资产配方清单与配套单元测试，供云端 `.github/workflows/release.yml` 与本地发布共用。

## 文件清单

| 文件 | 职责 |
| --- | --- |
| `prepare-tool-assets.mjs` | 读取 `tools/<id>/toolpack.json` 与 `recipes.json`，下载/校验/解压并离线探活随包 Shell Provider（生成 `THIRD_PARTY_NOTICES.md`），同时以 `cargo build --release --locked` 构建并离线探活 `shell_command` 命令分析器，输出至 `--out-dir` 供发布引擎通过 `--overlay-dir` 合并打包 |
| `recipes.json` | 随包外部资产（`git-bash`、`powershell`、`nushell`）与命令分析器（`command-analyzer-root`）的配方清单，锁死上游地址、精确字节数、SHA-256 与必填文件校验规则 |
| `prepare-tool-assets.test.mjs` | 零依赖 `node:test` 单元测试，覆盖参数解析、资产计划、校验下载、压缩包组装与探活契约 |

## 常用命令

```powershell
# 为声明了随包资产的工具准备并校验 staging overlay（默认缓存于 .dev-workspace/asset-cache）
node .dev-tools/prepare-tool-assets.mjs --id shell_command --out-dir <tmp-overlay>

# 可选参数：--cache-dir <dir>、--repo <dir>、--recipes <path>、--skip-probe

# 运行发布资产准备脚本单元测试
node --test .dev-tools/prepare-tool-assets.test.mjs
```

<!-- edm-dep: .dev-tools/recipes.json @ 355de25f022f -->
