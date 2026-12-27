> 归属：[开发工具总索引](../../README.md)

# `build-analyzer`：命令分析器跨平台构建包装器

跨平台调度 `tools/shell_command/analyzer/build.cmd`（Windows）与 `tools/shell_command/analyzer/build.sh`（Linux/macOS），将 `command-analyzer` 发布态二进制构建至本地开发运行槽位 `.dev-workspace/.dev-tools-runtime/shell-command-analyzer/`，供 `verify-unit` 与 `shell_command` 单元测试统一复用。

## 用法

```text
go -C .dev-tools run ./cmd/build-analyzer --root ..
```
