import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  BUILD_TIMEOUT_MS,
  PROBE_TIMEOUT_MS,
  copyFileEnsuringParent,
  fileExists,
  resolveSafeSubpath,
  runCommand,
} from './io.mjs';

export const DEFAULT_ANALYZER_BINARY = 'command-analyzer.exe';
const VALID_ANALYZER_CLASSIFICATIONS = new Set(['safe', 'dangerous', 'unknown']);

export function buildProbeSpec(stagingDir, recipe, isolatedHome) {
  const baseEnv = {
    PATH: 'C:\\Windows\\System32',
    SystemRoot: process.env.SystemRoot || 'C:\\Windows',
  };
  const expectations = Array.isArray(recipe.expectations) ? recipe.expectations : [];

  switch (recipe.kind) {
    case 'git-bash':
      return {
        command: path.join(stagingDir, 'bin', 'bash.exe'),
        args: [
          '--noprofile',
          '--norc',
          '-lc',
          'test "$(command -v grep)" = /usr/bin/grep && test -n "$(command -v git)" && printf "release-root\\n" | grep -qx release-root && git --version',
        ],
        env: { ...baseEnv, HOME: isolatedHome },
        expectations,
      };
    case 'powershell':
      return {
        command: path.join(stagingDir, 'pwsh.exe'),
        args: ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'],
        env: baseEnv,
        expectations,
      };
    case 'nushell':
      return {
        command: path.join(stagingDir, 'nu.exe'),
        args: ['--version'],
        env: baseEnv,
        expectations,
      };
    default:
      throw new Error(`Unsupported probe kind "${recipe.kind}" for "${recipe.name}"`);
  }
}

export async function probeProvider(stagingDir, recipe, {
  platform = process.platform,
  runCommandImpl = runCommand,
  logger = console.log,
} = {}) {
  if (platform !== 'win32') {
    logger(`[prepare-tool-assets] skipping Windows runtime probe on ${platform}: ${recipe.name}`);
    return { skipped: true, stdout: '', stderr: '' };
  }

  const isolatedHome = recipe.kind === 'git-bash'
    ? await fs.mkdtemp(path.join(os.tmpdir(), 'prepare-git-bash-home-'))
    : undefined;

  try {
    const spec = buildProbeSpec(stagingDir, recipe, isolatedHome);
    const result = await runCommandImpl(spec.command, spec.args, {
      cwd: stagingDir,
      env: spec.env,
      timeoutMs: PROBE_TIMEOUT_MS,
    });

    if (result.timedOut) {
      throw new Error(`Runtime probe timed out for "${recipe.name}"`);
    }
    if (result.code !== 0) {
      throw new Error(
        `Runtime probe failed for "${recipe.name}" (exit ${result.code}): stdout=${JSON.stringify(result.stdout)} stderr=${JSON.stringify(result.stderr)}`,
      );
    }

    const combined = `${result.stdout}\n${result.stderr}`;
    for (const expected of spec.expectations) {
      if (!combined.includes(expected)) {
        throw new Error(
          `Runtime probe output mismatch for "${recipe.name}": expected to include ${JSON.stringify(expected)}, got stdout=${JSON.stringify(result.stdout)} stderr=${JSON.stringify(result.stderr)}`,
        );
      }
    }

    logger(`[prepare-tool-assets] probe passed: ${recipe.name}`);
    return { skipped: false, stdout: result.stdout, stderr: result.stderr };
  } finally {
    if (isolatedHome) {
      await fs.rm(isolatedHome, { recursive: true, force: true });
    }
  }
}

export function buildAnalyzerProbeSpec(stagingDir, requiredFile = DEFAULT_ANALYZER_BINARY) {
  return {
    command: resolveSafeSubpath(stagingDir, requiredFile, 'analyzer probe binary'),
    args: [],
    input: `${JSON.stringify({ command: 'git status', shell: 'bash', workdir: '.' })}\n`,
  };
}

export async function buildCommandAnalyzer({
  repoDir,
  manifestRelPath,
  requiredFile = DEFAULT_ANALYZER_BINARY,
  stagingDir,
  runCommandImpl = runCommand,
  logger = console.log,
}) {
  const cargoToml = resolveSafeSubpath(repoDir, manifestRelPath, 'analyzer Cargo.toml');
  if (!(await fileExists(cargoToml))) {
    throw new Error(`Missing analyzer Cargo.toml at "${cargoToml}"`);
  }

  const tempTargetDir = await fs.mkdtemp(path.join(os.tmpdir(), 'prepare-analyzer-target-'));
  try {
    logger(`[prepare-tool-assets] building command-analyzer from ${manifestRelPath}`);
    const buildResult = await runCommandImpl(
      'cargo',
      ['build', '--release', '--locked', '--manifest-path', cargoToml, '--target-dir', tempTargetDir],
      { cwd: repoDir, timeoutMs: BUILD_TIMEOUT_MS },
    );

    if (buildResult.timedOut) {
      throw new Error(`cargo build timed out for "${manifestRelPath}"`);
    }
    if (buildResult.code !== 0) {
      throw new Error(
        `cargo build failed for "${manifestRelPath}" (exit ${buildResult.code}): ${buildResult.stderr || buildResult.stdout}`,
      );
    }

    const builtBinary = resolveSafeSubpath(
      path.join(tempTargetDir, 'release'),
      requiredFile,
      'compiled analyzer binary',
    );
    let stat;
    try {
      stat = await fs.stat(builtBinary);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        throw new Error(`Compiled analyzer binary not found at "${builtBinary}"`);
      }
      throw err;
    }
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error(`Compiled analyzer binary is invalid or empty: "${builtBinary}"`);
    }

    const stagedBinary = resolveSafeSubpath(stagingDir, requiredFile, 'staged analyzer binary');
    await copyFileEnsuringParent(builtBinary, stagedBinary);
    return { stagedBinary, size: stat.size };
  } finally {
    await fs.rm(tempTargetDir, { recursive: true, force: true });
  }
}

export async function probeCommandAnalyzer(stagingDir, recipe, {
  requiredFile = DEFAULT_ANALYZER_BINARY,
  platform = process.platform,
  runCommandImpl = runCommand,
  logger = console.log,
} = {}) {
  if (platform !== 'win32') {
    logger(`[prepare-tool-assets] skipping Windows analyzer probe on ${platform}: ${recipe.name}`);
    return { skipped: true, stdout: '', stderr: '', response: null };
  }

  const spec = buildAnalyzerProbeSpec(stagingDir, requiredFile);
  const result = await runCommandImpl(spec.command, spec.args, {
    cwd: stagingDir,
    input: spec.input,
    timeoutMs: PROBE_TIMEOUT_MS,
  });

  if (result.timedOut) {
    throw new Error(`Analyzer probe timed out for "${recipe.name}"`);
  }
  if (result.code !== 0) {
    throw new Error(
      `Analyzer probe failed for "${recipe.name}" (exit ${result.code}): stdout=${JSON.stringify(result.stdout)} stderr=${JSON.stringify(result.stderr)}`,
    );
  }

  const trimmed = (result.stdout || '').trim();
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(
      `Analyzer probe returned invalid JSON for "${recipe.name}": ${err.message}; stdout=${JSON.stringify(result.stdout)}`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Analyzer probe returned non-object JSON for "${recipe.name}"`);
  }
  if (parsed.version !== 1) {
    throw new Error(`Analyzer probe unexpected protocol version for "${recipe.name}": ${JSON.stringify(parsed.version)}`);
  }
  if (parsed.shell !== 'bash') {
    throw new Error(`Analyzer probe unexpected shell for "${recipe.name}": ${JSON.stringify(parsed.shell)}`);
  }
  if (!VALID_ANALYZER_CLASSIFICATIONS.has(parsed.classification)) {
    throw new Error(
      `Analyzer probe unexpected classification for "${recipe.name}": ${JSON.stringify(parsed.classification)}`,
    );
  }

  logger(`[prepare-tool-assets] probe passed: ${recipe.name} (classification=${parsed.classification})`);
  return { skipped: false, stdout: result.stdout, stderr: result.stderr, response: parsed };
}
