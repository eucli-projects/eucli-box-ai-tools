import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_DIR = path.resolve(SCRIPT_DIR, '..');
const PROVIDERS_TARGET_PREFIX = 'providers/';
const ANALYZER_TARGET = 'analyzer';
const DEFAULT_ANALYZER_BINARY = 'command-analyzer.exe';
const SHA256_RE = /^[0-9a-f]{64}$/;
const PROBE_TIMEOUT_MS = 60_000;
const EXTRACT_TIMEOUT_MS = 5 * 60_000;
const BUILD_TIMEOUT_MS = 10 * 60_000;
const VALID_ANALYZER_CLASSIFICATIONS = new Set(['safe', 'dangerous', 'unknown']);

function assertSafeSingleSegment(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid ${label}: must be a non-empty string`);
  }
  if (value === '.' || value === '..' || value.includes('/') || value.includes('\\') || value.includes('\0')) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
}

function normalizeSafeRelativeTarget(rawTarget, label) {
  if (typeof rawTarget !== 'string' || rawTarget.trim().length === 0) {
    throw new Error(`Invalid ${label}: must be a non-empty relative path`);
  }
  const trimmed = rawTarget.trim();
  if (trimmed.includes('\\') || trimmed.includes('\0') || /^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('/')) {
    throw new Error(`Invalid ${label}: "${rawTarget}"`);
  }
  const normalized = trimmed.replace(/\/+$/, '');
  const segments = normalized.split('/');
  for (const segment of segments) {
    assertSafeSingleSegment(segment, `${label} segment`);
  }
  return segments.join('/');
}

function resolveSafeSubpath(rootDir, relativePath, label) {
  if (typeof relativePath !== 'string' || relativePath.length === 0 || path.isAbsolute(relativePath)) {
    throw new Error(`Invalid ${label}: "${relativePath}"`);
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolved = path.resolve(resolvedRoot, relativePath);
  const rel = path.relative(resolvedRoot, resolved);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path escapes root for ${label}: "${relativePath}"`);
  }
  return resolved;
}

export function parseArgs(argv) {
  const options = {
    id: null,
    outDir: null,
    cacheDir: null,
    repoDir: DEFAULT_REPO_DIR,
    recipesPath: null,
    skipProbe: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (!raw.startsWith('--')) {
      throw new Error(`Unexpected positional argument: "${raw}"`);
    }

    const eqIndex = raw.indexOf('=');
    const flag = eqIndex === -1 ? raw : raw.slice(0, eqIndex);
    const readValue = () => {
      if (eqIndex !== -1) {
        return raw.slice(eqIndex + 1);
      }
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for flag ${flag}`);
      }
      i += 1;
      return argv[i];
    };

    switch (flag) {
      case '--id':
        options.id = readValue();
        break;
      case '--out-dir':
        options.outDir = path.resolve(readValue());
        break;
      case '--cache-dir':
        options.cacheDir = path.resolve(readValue());
        break;
      case '--repo':
        options.repoDir = path.resolve(readValue());
        break;
      case '--recipes':
        options.recipesPath = path.resolve(readValue());
        break;
      case '--skip-probe':
        if (eqIndex !== -1) {
          throw new Error(`Flag ${flag} does not accept a value`);
        }
        options.skipProbe = true;
        break;
      default:
        throw new Error(`Unknown flag: ${flag}`);
    }
  }

  if (!options.id) {
    throw new Error('Missing required flag --id <tool-id>');
  }
  assertSafeSingleSegment(options.id, 'tool id');

  if (!options.outDir) {
    throw new Error('Missing required flag --out-dir <dir>');
  }

  if (!options.cacheDir) {
    options.cacheDir = path.join(options.repoDir, '.dev-workspace', 'asset-cache');
  }
  if (!options.recipesPath) {
    options.recipesPath = path.join(options.repoDir, '.dev-tools', 'recipes.json');
  }

  return options;
}

export async function loadToolAssetPlan({
  repoDir = DEFAULT_REPO_DIR,
  toolId,
  recipesPath = path.join(repoDir, '.dev-tools', 'recipes.json'),
}) {
  assertSafeSingleSegment(toolId, 'tool id');

  const toolpackPath = path.join(repoDir, 'tools', toolId, 'toolpack.json');
  let toolpackRaw;
  try {
    toolpackRaw = await fs.readFile(toolpackPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { noOp: true, reason: 'toolpack.json not found', items: [] };
    }
    throw err;
  }

  const toolpack = JSON.parse(toolpackRaw);
  const assetRoots = Array.isArray(toolpack.assetRoots) ? toolpack.assetRoots : [];
  if (assetRoots.length === 0) {
    return { noOp: true, reason: 'no assetRoots declared', items: [] };
  }

  let recipesByName = new Map();
  try {
    const recipesRaw = await fs.readFile(recipesPath, 'utf8');
    const recipesDoc = JSON.parse(recipesRaw);
    const recipesList = Array.isArray(recipesDoc.recipes) ? recipesDoc.recipes : [];
    recipesByName = new Map(recipesList.map((recipe) => [recipe.name, recipe]));
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }

  const items = [];
  for (const assetRoot of assetRoots) {
    const targetRelPath = normalizeSafeRelativeTarget(
      assetRoot?.target,
      `assetRoot target for "${assetRoot?.name ?? 'unknown'}"`,
    );

    if (targetRelPath.startsWith(PROVIDERS_TARGET_PREFIX)) {
      const subdir = targetRelPath.slice(PROVIDERS_TARGET_PREFIX.length);
      assertSafeSingleSegment(subdir, `provider subdir for "${assetRoot.name}"`);

      const recipe = recipesByName.get(assetRoot.name);
      if (!recipe) {
        throw new Error(`Missing recipe "${assetRoot.name}" in ${recipesPath}`);
      }
      items.push({
        type: 'provider',
        assetRoot,
        targetRelPath,
        subdir,
        recipe,
      });
      continue;
    }

    const recipe = recipesByName.get(assetRoot.name);
    const isAnalyzerRoot = (
      targetRelPath === ANALYZER_TARGET
      || recipe?.kind === 'command-analyzer'
    );
    if (isAnalyzerRoot) {
      const requiredFile = assetRoot.requiredFile || DEFAULT_ANALYZER_BINARY;
      assertSafeSingleSegment(requiredFile, `analyzer requiredFile for "${assetRoot.name}"`);
      const repoRelDir = typeof recipe?.repositoryPath === 'string' && recipe.repositoryPath.trim().length > 0
        ? normalizeSafeRelativeTarget(recipe.repositoryPath, `repositoryPath for "${assetRoot.name}"`)
        : `tools/${toolId}/analyzer`;
      const manifestRelPath = `${repoRelDir}/Cargo.toml`;
      const resolvedRecipe = recipe || {
        name: assetRoot.name || 'command-analyzer-root',
        kind: 'command-analyzer',
        repositoryPath: repoRelDir,
        requiredFiles: [{ path: requiredFile }],
      };
      items.push({
        type: 'command-analyzer',
        assetRoot,
        targetRelPath,
        requiredFile,
        manifestRelPath,
        recipe: resolvedRecipe,
      });
      continue;
    }

    throw new Error(`Unsupported assetRoot target "${assetRoot.target}" for "${assetRoot.name}"`);
  }

  return { noOp: false, items };
}

export function computeFileDigest(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    let size = 0;
    const stream = fsSync.createReadStream(filePath);
    stream.on('data', (chunk) => {
      size += chunk.length;
      hash.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => {
      resolve({ size, sha256: hash.digest('hex') });
    });
  });
}

async function writeChunk(stream, chunk) {
  if (stream.write(chunk)) {
    return;
  }
  await new Promise((resolve, reject) => {
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      stream.off('drain', onDrain);
      stream.off('error', onError);
    };
    stream.on('drain', onDrain);
    stream.on('error', onError);
  });
}

async function finishStream(stream) {
  await new Promise((resolve, reject) => {
    stream.on('finish', resolve);
    stream.on('error', reject);
    stream.end();
  });
}

export async function downloadVerifiedInput({
  input,
  cacheDir,
  fetchImpl = fetch,
  logger = console.log,
}) {
  assertSafeSingleSegment(input?.name, 'input name');
  if (typeof input.url !== 'string' || input.url.length === 0) {
    throw new Error(`Invalid input url for "${input.name}"`);
  }
  if (!Number.isInteger(input.size) || input.size < 0) {
    throw new Error(`Invalid expected size for "${input.name}"`);
  }
  const expectedSha256 = typeof input.sha256 === 'string' ? input.sha256.toLowerCase() : '';
  if (!SHA256_RE.test(expectedSha256)) {
    throw new Error(`Invalid expected sha256 for "${input.name}"`);
  }

  await fs.mkdir(cacheDir, { recursive: true });
  const destPath = path.join(cacheDir, input.name);

  try {
    const existing = await computeFileDigest(destPath);
    if (existing.size === input.size && existing.sha256 === expectedSha256) {
      logger(`[prepare-tool-assets] cache hit: ${input.name} (${existing.size} bytes)`);
      return { path: destPath, cached: true, size: existing.size, sha256: existing.sha256 };
    }
    logger(`[prepare-tool-assets] cache invalidated (digest mismatch): ${input.name}`);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }

  logger(`[prepare-tool-assets] downloading: ${input.name}`);
  const response = await fetchImpl(input.url, { redirect: 'follow' });
  if (response.status !== 200) {
    try {
      await response.body?.cancel?.();
    } catch {
      // Ignore cancellation error; primary failure is the HTTP status.
    }
    throw new Error(`Download failed for "${input.name}": HTTP ${response.status} (${input.url})`);
  }
  if (!response.body) {
    throw new Error(`Download failed for "${input.name}": empty response body (${input.url})`);
  }

  const partialPath = `${destPath}.partial`;
  const writer = fsSync.createWriteStream(partialPath);
  const hash = createHash('sha256');
  let actualSize = 0;

  try {
    for await (const rawChunk of response.body) {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      actualSize += chunk.length;
      hash.update(chunk);
      await writeChunk(writer, chunk);
    }
    await finishStream(writer);

    const actualSha256 = hash.digest('hex');
    if (actualSize !== input.size) {
      throw new Error(
        `Size mismatch for "${input.name}": expected ${input.size} bytes, got ${actualSize} bytes`,
      );
    }
    if (actualSha256 !== expectedSha256) {
      throw new Error(
        `SHA-256 mismatch for "${input.name}": expected ${expectedSha256}, got ${actualSha256}`,
      );
    }

    await fs.rename(partialPath, destPath);
    return { path: destPath, cached: false, size: actualSize, sha256: actualSha256 };
  } catch (err) {
    writer.destroy();
    await fs.rm(partialPath, { force: true }).catch(() => {});
    throw err;
  }
}

export function runCommand(command, args, { cwd, env, input, timeoutMs = EXTRACT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const hasInput = input !== undefined;
    const child = spawn(command, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: [hasInput ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          child.kill();
        }, timeoutMs)
      : null;

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    if (hasInput && child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE when the child exits before consuming all stdin bytes.
      });
      child.stdin.end(input);
    }

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, timedOut });
    });
  });
}

async function resolveBsdtarCommand() {
  const candidates = process.platform === 'win32'
    ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), 'tar']
    : ['bsdtar', 'tar'];

  for (const candidate of candidates) {
    try {
      const result = await runCommand(candidate, ['--version'], { timeoutMs: 10_000 });
      if (result.code === 0 && /bsdtar/i.test(`${result.stdout}\n${result.stderr}`)) {
        return candidate;
      }
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) {
        continue;
      }
      throw err;
    }
  }
  return null;
}

export async function extractZip(zipPath, destDir) {
  await fs.mkdir(destDir, { recursive: true });

  const bsdtar = await resolveBsdtarCommand();
  if (bsdtar) {
    const result = await runCommand(bsdtar, ['-xf', zipPath, '-C', destDir]);
    if (result.code !== 0) {
      throw new Error(
        `tar extraction failed for "${zipPath}" (exit ${result.code}): ${result.stderr || result.stdout}`,
      );
    }
    return;
  }

  if (process.platform === 'win32') {
    const env = {
      ...process.env,
      PREPARE_ASSETS_ZIP: zipPath,
      PREPARE_ASSETS_DEST: destDir,
    };
    const psArgs = [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Expand-Archive -LiteralPath $env:PREPARE_ASSETS_ZIP -DestinationPath $env:PREPARE_ASSETS_DEST -Force',
    ];

    for (const shell of ['pwsh', 'powershell']) {
      try {
        const result = await runCommand(shell, psArgs, { env });
        if (result.code !== 0) {
          throw new Error(
            `${shell} Expand-Archive failed for "${zipPath}" (exit ${result.code}): ${result.stderr || result.stdout}`,
          );
        }
        return;
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Unable to extract "${zipPath}": neither bsdtar nor pwsh/powershell was found on PATH`);
  }

  const result = await runCommand('unzip', ['-q', '-o', zipPath, '-d', destDir]);
  if (result.code !== 0) {
    throw new Error(
      `unzip failed for "${zipPath}" (exit ${result.code}): ${result.stderr || result.stdout}`,
    );
  }
}

async function copyFileEnsuringParent(srcPath, destPath) {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.copyFile(srcPath, destPath);
}

async function fileExists(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile();
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

export async function extractPortableGitBash(archivePath, stagingDir) {
  const requiredRelPaths = ['bin/bash.exe', 'usr/bin/bash.exe'];
  const extractDir = await fs.mkdtemp(path.join(os.tmpdir(), 'prepare-portable-git-'));

  try {
    let used7z = false;
    try {
      const result = await runCommand(
        '7z',
        ['x', archivePath, `-o${extractDir}`, '-y', ...requiredRelPaths],
      );
      if (result.code !== 0) {
        throw new Error(
          `7z extraction failed for "${archivePath}" (exit ${result.code}): ${result.stderr || result.stdout}`,
        );
      }
      used7z = true;
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        throw err;
      }
    }

    if (used7z) {
      for (const rel of requiredRelPaths) {
        await copyFileEnsuringParent(
          path.join(extractDir, rel),
          resolveSafeSubpath(stagingDir, rel, 'portable-git target'),
        );
      }
      return;
    }

    // Fallback when 7z is not on PATH: run the self-extracting PortableGit archive headlessly.
    const copiedExe = path.join(extractDir, path.basename(archivePath));
    const isolatedTemp = path.join(extractDir, '.sfx-temp');
    await fs.mkdir(isolatedTemp, { recursive: true });
    await fs.copyFile(archivePath, copiedExe);

    const sfxResult = await runCommand(copiedExe, ['-y', '-gm2'], {
      cwd: extractDir,
      env: { ...process.env, TEMP: isolatedTemp, TMP: isolatedTemp },
    });
    if (sfxResult.code !== 0) {
      throw new Error(
        `PortableGit self-extraction failed for "${archivePath}" (exit ${sfxResult.code}): ${sfxResult.stderr || sfxResult.stdout}`,
      );
    }

    const portableRoot = (await fileExists(path.join(extractDir, 'PortableGit', 'bin', 'bash.exe')))
      ? path.join(extractDir, 'PortableGit')
      : extractDir;

    for (const rel of requiredRelPaths) {
      await copyFileEnsuringParent(
        path.join(portableRoot, rel),
        resolveSafeSubpath(stagingDir, rel, 'portable-git target'),
      );
    }
  } finally {
    await fs.rm(extractDir, { recursive: true, force: true });
  }
}

export async function assembleRecipe({
  recipe,
  downloadedInputs,
  stagingDir,
  extractZipImpl = extractZip,
  extractPortableGitBashImpl = extractPortableGitBash,
}) {
  if (recipe.kind === 'git-bash') {
    const mingit = downloadedInputs.find((entry) => entry.input.role === 'mingit');
    const portableGit = downloadedInputs.find((entry) => entry.input.role === 'portable-git');
    if (!mingit || !portableGit) {
      throw new Error(
        `Recipe "${recipe.name}" (git-bash) requires inputs with roles "mingit" and "portable-git"`,
      );
    }
    await extractZipImpl(mingit.path, stagingDir);
    await extractPortableGitBashImpl(portableGit.path, stagingDir);
    return;
  }

  if (recipe.kind === 'powershell' || recipe.kind === 'nushell') {
    if (downloadedInputs.length !== 1) {
      throw new Error(
        `Recipe "${recipe.name}" (${recipe.kind}) requires exactly 1 zip input, got ${downloadedInputs.length}`,
      );
    }
    await extractZipImpl(downloadedInputs[0].path, stagingDir);
    return;
  }

  throw new Error(`Unsupported recipe kind "${recipe.kind}" for "${recipe.name}"`);
}

export function renderThirdPartyNotices(recipe) {
  const sources = Array.isArray(recipe.sources) ? recipe.sources : [];
  const lines = [
    '# Third-Party Notices',
    '',
    `- Component: \`${recipe.name}\``,
    `- Version: ${recipe.version}`,
    `- Source: ${recipe.source}`,
  ];

  if (sources.length > 0) {
    lines.push('', '## Upstream Sources', '');
    for (const url of sources) {
      lines.push(`- ${url}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

export async function verifyRequiredFiles(stagingDir, recipe) {
  const requiredFiles = Array.isArray(recipe.requiredFiles) ? recipe.requiredFiles : [];
  for (const spec of requiredFiles) {
    const filePath = resolveSafeSubpath(stagingDir, spec.path, `requiredFile "${spec.path}"`);
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        throw new Error(`Missing required file "${spec.path}" for recipe "${recipe.name}"`);
      }
      throw err;
    }
    if (!stat.isFile()) {
      throw new Error(`Required path "${spec.path}" is not a file for recipe "${recipe.name}"`);
    }

    const needSha = typeof spec.sha256 === 'string' && spec.sha256.length > 0;
    const needSize = typeof spec.size === 'number';
    if (!needSha && !needSize) {
      if (stat.size <= 0) {
        throw new Error(`Required file "${spec.path}" is empty for recipe "${recipe.name}"`);
      }
      continue;
    }

    const digest = needSha
      ? await computeFileDigest(filePath)
      : { size: stat.size, sha256: null };

    if (needSize && digest.size !== spec.size) {
      throw new Error(
        `Size mismatch for "${spec.path}" in "${recipe.name}": expected ${spec.size} bytes, got ${digest.size} bytes`,
      );
    }
    if (needSha) {
      const expectedSha = spec.sha256.toLowerCase();
      if (digest.sha256 !== expectedSha) {
        throw new Error(
          `SHA-256 mismatch for "${spec.path}" in "${recipe.name}": expected ${expectedSha}, got ${digest.sha256}`,
        );
      }
    }
  }
}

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

async function prepareProviderAsset({
  item,
  cacheDir,
  stagingDir,
  skipProbe,
  fetchImpl,
  extractZipImpl,
  extractPortableGitBashImpl,
  probeProviderImpl,
  runCommandImpl,
  platform,
  logger,
}) {
  const { assetRoot, recipe } = item;
  const inputs = Array.isArray(recipe.inputs) ? recipe.inputs : [];
  if (inputs.length === 0) {
    throw new Error(`Recipe "${recipe.name}" declares no downloadable inputs`);
  }

  const downloadedInputs = [];
  for (const input of inputs) {
    const downloaded = await downloadVerifiedInput({ input, cacheDir, fetchImpl, logger });
    downloadedInputs.push({ input, ...downloaded });
  }

  await assembleRecipe({
    recipe,
    downloadedInputs,
    stagingDir,
    extractZipImpl,
    extractPortableGitBashImpl,
  });

  await fs.writeFile(
    path.join(stagingDir, 'THIRD_PARTY_NOTICES.md'),
    renderThirdPartyNotices(recipe),
    'utf8',
  );

  await verifyRequiredFiles(stagingDir, recipe);

  if (assetRoot.requiredFile) {
    const expectedPath = resolveSafeSubpath(stagingDir, assetRoot.requiredFile, 'toolpack requiredFile');
    if (!(await fileExists(expectedPath))) {
      throw new Error(
        `Missing toolpack requiredFile "${assetRoot.requiredFile}" for "${recipe.name}"`,
      );
    }
  }

  if (!skipProbe) {
    await probeProviderImpl(stagingDir, recipe, { platform, runCommandImpl, logger });
  } else {
    logger(`[prepare-tool-assets] probe skipped (--skip-probe): ${recipe.name}`);
  }
}

async function prepareAnalyzerAsset({
  item,
  repoDir,
  stagingDir,
  skipProbe,
  buildCommandAnalyzerImpl,
  probeCommandAnalyzerImpl,
  runCommandImpl,
  platform,
  logger,
}) {
  const { assetRoot, recipe, manifestRelPath, requiredFile } = item;

  await buildCommandAnalyzerImpl({
    repoDir,
    manifestRelPath,
    requiredFile,
    stagingDir,
    runCommandImpl,
    logger,
  });

  await verifyRequiredFiles(stagingDir, recipe);

  if (assetRoot.requiredFile) {
    const expectedPath = resolveSafeSubpath(stagingDir, assetRoot.requiredFile, 'toolpack requiredFile');
    if (!(await fileExists(expectedPath))) {
      throw new Error(
        `Missing toolpack requiredFile "${assetRoot.requiredFile}" for "${recipe.name}"`,
      );
    }
  }

  if (!skipProbe) {
    await probeCommandAnalyzerImpl(stagingDir, recipe, {
      requiredFile,
      platform,
      runCommandImpl,
      logger,
    });
  } else {
    logger(`[prepare-tool-assets] probe skipped (--skip-probe): ${recipe.name}`);
  }
}

export async function prepareToolAssets({
  repoDir = DEFAULT_REPO_DIR,
  toolId,
  outDir,
  cacheDir = path.join(repoDir, '.dev-workspace', 'asset-cache'),
  recipesPath = path.join(repoDir, '.dev-tools', 'recipes.json'),
  skipProbe = false,
  fetchImpl = fetch,
  extractZipImpl = extractZip,
  extractPortableGitBashImpl = extractPortableGitBash,
  probeProviderImpl = probeProvider,
  buildCommandAnalyzerImpl = buildCommandAnalyzer,
  probeCommandAnalyzerImpl = probeCommandAnalyzer,
  runCommandImpl = runCommand,
  platform = process.platform,
  logger = console.log,
}) {
  const plan = await loadToolAssetPlan({ repoDir, toolId, recipesPath });
  if (plan.noOp) {
    logger(`[prepare-tool-assets] no-op for tool "${toolId}" (${plan.reason}); skipping.`);
    return { noOp: true, reason: plan.reason, prepared: [] };
  }

  await fs.mkdir(outDir, { recursive: true });
  await fs.mkdir(cacheDir, { recursive: true });

  const prepared = [];
  for (const item of plan.items) {
    const targetDir = resolveSafeSubpath(outDir, item.targetRelPath, `overlay target "${item.targetRelPath}"`);
    const targetParentDir = path.dirname(targetDir);
    await fs.mkdir(targetParentDir, { recursive: true });

    const safeLabel = item.targetRelPath.replace(/[^a-zA-Z0-9_-]/g, '-');
    const stagingName = `.staging-${safeLabel}-${process.pid}-${randomBytes(4).toString('hex')}`;
    const stagingDir = path.join(targetParentDir, stagingName);
    await fs.mkdir(stagingDir, { recursive: true });

    try {
      if (item.type === 'provider') {
        await prepareProviderAsset({
          item,
          cacheDir,
          stagingDir,
          skipProbe,
          fetchImpl,
          extractZipImpl,
          extractPortableGitBashImpl,
          probeProviderImpl,
          runCommandImpl,
          platform,
          logger,
        });
      } else if (item.type === 'command-analyzer') {
        await prepareAnalyzerAsset({
          item,
          repoDir,
          stagingDir,
          skipProbe,
          buildCommandAnalyzerImpl,
          probeCommandAnalyzerImpl,
          runCommandImpl,
          platform,
          logger,
        });
      } else {
        throw new Error(`Unsupported asset plan item type "${item.type}"`);
      }

      await fs.rm(targetDir, { recursive: true, force: true });
      await fs.rename(stagingDir, targetDir);
      logger(`[prepare-tool-assets] prepared ${item.recipe.name} -> ${targetDir}`);
      prepared.push({
        name: item.recipe.name,
        type: item.type,
        targetRelPath: item.targetRelPath,
        targetDir,
      });
    } finally {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return { noOp: false, prepared };
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  await prepareToolAssets({
    repoDir: args.repoDir,
    toolId: args.id,
    outDir: args.outDir,
    cacheDir: args.cacheDir,
    recipesPath: args.recipesPath,
    skipProbe: args.skipProbe,
  });
}

function isDirectExecution() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    const entryPath = fsSync.realpathSync(process.argv[1]);
    const selfPath = fsSync.realpathSync(fileURLToPath(import.meta.url));
    return process.platform === 'win32'
      ? entryPath.toLowerCase() === selfPath.toLowerCase()
      : entryPath === selfPath;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  main().catch((err) => {
    console.error(`[prepare-tool-assets] ERROR: ${err?.message || err}`);
    process.exitCode = 1;
  });
}
