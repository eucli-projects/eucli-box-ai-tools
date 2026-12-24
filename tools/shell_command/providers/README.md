> 归属：[shell_command](../README.md)

# shell_command Provider Assets

Provider binaries are not committed to Git. Bundled providers are assembled from verified upstream archives declared in `.dev-tools/recipes.json` and referenced by `tools/shell_command/toolpack.json`.

Expected Windows paths inside the assembled release package:

- `providers/git-bash/bin/bash.exe`
- `providers/powershell/pwsh.exe`
- `providers/nushell/nu.exe`

The tool does not fall back to host-installed shells when a bundled provider is missing.

## Cloud Release (Default)

`.github/workflows/release.yml` invokes `eucli-projects/eucli-box-release-workflows/.github/workflows/release-box-artifact.yml@main` with `prepare_assets_script: '.dev-tools/prepare-tool-assets.mjs'` and `setup_rust: true`, which automatically downloads, verifies (size + SHA-256), extracts, probes, and bundles all declared `providers/*` roots along with `analyzer/command-analyzer.exe` as a staging overlay (`--overlay-dir`).

## Local Asset Preparation

To assemble and verify all bundled providers and the command analyzer locally into a staging overlay directory:

```powershell
node .dev-tools/prepare-tool-assets.mjs --id shell_command --out-dir <tmp-overlay>
```

The script reads `tools/shell_command/toolpack.json` and `.dev-tools/recipes.json`, writes `THIRD_PARTY_NOTICES.md` into each provider directory, verifies `requiredFiles`, compiles and probes `analyzer/command-analyzer.exe`, and runs isolated runtime probes before publishing `<tmp-overlay>/providers/git-bash`, `<tmp-overlay>/providers/powershell`, `<tmp-overlay>/providers/nushell`, and `<tmp-overlay>/analyzer/command-analyzer.exe`.
