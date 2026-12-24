> 归属：[shell_command](../README.md)

# command-analyzer：命令静态分析器

`command-analyzer` 是 `shell_command` 工具随包必需的 Rust 独立可执行组件（打包为 `analyzer/command-analyzer.exe`），用于在执行前对命令行做静态语法解析、安全分类、只读判定与文件影响范围扫描。

## 协议接口

从 `stdin` 读取单条 JSON `AnalyzeRequest`，向 `stdout` 输出单条 JSON `AnalyzeResponse`（协议版本 `1`）：

- **输入字段**：`command`（命令文本）、`shell`（`bash` / `zsh` / `sh` / `powershell` / `cmd` / `nushell` / `unknown`）、`workdir`（可选工作目录）。
- **输出字段**：`version`、`shell`、`classification`（`safe` / `dangerous` / `unknown`）、`classificationReasons`、`commandStructure`、`semantics`、`dangerousMatch`、`readOnly`、`impact`、`reliability`、`reasons`。

## 本地构建与测试

```powershell
# 构建开发态二进制到 .dev-workspace/.dev-tools-runtime/shell-command-analyzer/0.1.0/
eucli-run run eucli-box-ai-tools build-analyzer
# 或直接执行 tools\shell_command\analyzer\build.cmd（Linux 使用 build.sh）

# 运行 Rust 分析器单元测试
eucli-run run eucli-box-ai-tools test-analyzer
```

## 发布态打包

正式发布由 [`.dev-tools`](../../../.dev-tools/README.md) 中的 `prepare-tool-assets.mjs` 自动执行 `cargo build --release --locked` 编译并离线探活后写入 `analyzer/command-analyzer.exe` 叠加层。

<!-- edm-dep: tools/shell_command/analyzer/Cargo.toml @ f38aeb6280a7 -->
