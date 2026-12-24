#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const RELEASE_REPO = 'eucli-projects/eucli-box-ai-tools';
const RELEASE_REPO_URL = `https://github.com/${RELEASE_REPO}`;
const INDEX_REPO = 'eucli-projects/eucli-box-series-release';
const INDEX_REPO_URL = `https://github.com/${INDEX_REPO}`;
const INDEX_BRANCH = 'main';
const INDEX_FILE = 'release-catalog/index.json';
const PLATFORM = 'windows-x64';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

const SEMVER_STRICT_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SEMVER_DEV_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const TOOL_ID_RE = /^[A-Za-z0-9_-]+$/;

function printUsage() {
  console.log(`Usage:
  node .dev-tools/release-tool.mjs --id <tool-id> [options]

Options:
  --id <tool-id>        Required tool identifier under tools/<tool-id>
  --version <ver>       Override version (strict x.y.z for formal release)
  --offline-only        Build, assemble, and verify ZIP + SHA256 without publishing
  --dry-run             Run full publish validation via eucli-release without mutating GitHub
  --force               Overwrite existing release assets on the same tag
  --local-shelf <dir>   Write built ZIP into <dir>/<id>/<version>/ and exit
  -h, --help            Show this help message`);
}

function parseArgs(argv) {
  const opts = {
    id: '',
    version: '',
    offlineOnly: false,
    dryRun: false,
    force: false,
    localShelf: '',
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--id':
        opts.id = requireFlagValue(argv, ++i, '--id');
        break;
      case '--version':
        opts.version = requireFlagValue(argv, ++i, '--version');
        break;
      case '--local-shelf':
        opts.localShelf = requireFlagValue(argv, ++i, '--local-shelf');
        break;
      case '--offline-only':
        opts.offlineOnly = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--force':
        opts.force = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.help) {
    return opts;
  }
  if (!opts.id) {
    throw new Error('Missing required --id <tool-id>');
  }
  if (!TOOL_ID_RE.test(opts.id) || opts.id.startsWith('_')) {
    throw new Error(`Invalid tool id: ${opts.id}`);
  }
  if (opts.offlineOnly && opts.localShelf) {
    throw new Error('--offline-only and --local-shelf are mutually exclusive');
  }
  return opts;
}

function requireFlagValue(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value.trim();
}

function readJsonFile(filePath, label) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new Error(`Failed to read ${label} (${filePath}): ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${label} (${filePath}): ${err.message}`);
  }
}

function formatReleaseNotes(changelogPath, version, allowMissingForDev) {
  const doc = readJsonFile(changelogPath, 'changelog.json');
  if (doc.schemaVersion !== 1 || !Array.isArray(doc.entries) || doc.entries.length === 0) {
    throw new Error(`Invalid changelog.json schema at ${changelogPath}`);
  }
  const entry = doc.entries.find((item) => String(item.version ?? '').trim() === version);
  if (!entry) {
    if (allowMissingForDev) {
      return `开发构建 ${version}：无独立发行说明。`;
    }
    throw new Error(`changelog.json does not contain an entry for version ${version}`);
  }
  if (!Array.isArray(entry.changes) || entry.changes.length === 0) {
    throw new Error(`changelog.json entry for version ${version} has no changes`);
  }
  const header = entry.date && String(entry.date).trim()
    ? `## ${entry.version} - ${String(entry.date).trim()}`
    : `## ${entry.version}`;
  const bullets = entry.changes.map((line) => {
    const trimmed = String(line ?? '').trim();
    if (!trimmed) {
      throw new Error(`changelog.json entry for version ${version} contains an empty change item`);
    }
    return `- ${trimmed}`;
  });
  return `${header}\n\n${bullets.join('\n')}`;
}

function loadToolContext(repoRoot, opts) {
  const toolDir = path.join(repoRoot, 'tools', opts.id);
  const toolJsonPath = path.join(toolDir, 'tool.json');
  const readmePath = path.join(toolDir, 'README.md');
  const changelogPath = path.join(toolDir, 'changelog.json');

  for (const [label, filePath] of [
    ['tool.json', toolJsonPath],
    ['README.md', readmePath],
    ['changelog.json', changelogPath],
  ]) {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`Tool ${opts.id} is missing required file: ${label}`);
    }
  }

  const toolDef = readJsonFile(toolJsonPath, `tools/${opts.id}/tool.json`);
  if (toolDef.id !== opts.id) {
    throw new Error(`tool.json id (${toolDef.id}) does not match --id (${opts.id})`);
  }

  const version = opts.version || String(toolDef.version ?? '').trim();
  const isFormalRelease = !opts.offlineOnly && !opts.localShelf;
  const isStrictSemVer = SEMVER_STRICT_RE.test(version);
  const isDevSemVer = SEMVER_DEV_RE.test(version);

  if (isFormalRelease && !isStrictSemVer) {
    throw new Error(`Formal release requires strict SemVer (x.y.z), got: ${version}`);
  }
  if (!isFormalRelease && !isStrictSemVer && !isDevSemVer) {
    throw new Error(`Invalid version format (expected x.y.z or x.y.z.n), got: ${version}`);
  }

  const releaseNotes = formatReleaseNotes(changelogPath, version, !isFormalRelease && isDevSemVer);

  return {
    id: opts.id,
    version,
    isFormalRelease,
    toolDir,
    toolJsonPath,
    readmePath,
    changelogPath,
    toolDef,
    releaseNotes,
  };
}

function runCommand(command, args, { cwd, env, capture = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: env ?? process.env,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.error) {
    throw new Error(`Failed to spawn ${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = capture
      ? [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
      : '';
    throw new Error(
      `Command failed (exit ${result.status}): ${command} ${args.join(' ')}${detail ? `\n${detail}` : ''}`,
    );
  }
  return result.stdout ?? '';
}

function readGitSourceState(repoRoot) {
  const commit = runCommand('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, capture: true }).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`Invalid git HEAD commit hash: ${commit}`);
  }
  const commitTime = runCommand('git', ['show', '-s', '--format=%cI', commit], {
    cwd: repoRoot,
    capture: true,
  }).trim();
  const status = runCommand('git', ['status', '--porcelain', '--untracked-files=normal'], {
    cwd: repoRoot,
    capture: true,
  }).trim();

  return {
    commit,
    commitTime: new Date(commitTime).toISOString(),
    recorded: status.length === 0,
  };
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden inside release packages: ${srcPath}`);
    }
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function buildToolBinaries(repoRoot, id, stagingDir, tempDir) {
  const binaryRelPath = `binary/windows-amd64/${id}.exe`;
  const binaryAbsPath = path.join(stagingDir, ...binaryRelPath.split('/'));
  fs.mkdirSync(path.dirname(binaryAbsPath), { recursive: true });

  const goEnv = {
    ...process.env,
    CGO_ENABLED: '0',
    GOOS: 'windows',
    GOARCH: 'amd64',
  };
  runCommand('go', ['build', '-trimpath', '-o', binaryAbsPath, `./tools/${id}/cmd/${id}`], {
    cwd: repoRoot,
    env: goEnv,
  });

  if (id === 'shell_command') {
    const cargoTargetDir = path.join(tempDir, 'cargo-target');
    const manifestPath = path.join(repoRoot, 'tools', 'shell_command', 'analyzer', 'Cargo.toml');
    runCommand(
      'cargo',
      ['build', '--release', '--manifest-path', manifestPath, '--target-dir', cargoTargetDir],
      { cwd: repoRoot },
    );
    const builtAnalyzer = path.join(cargoTargetDir, 'release', 'command-analyzer.exe');
    if (!fs.existsSync(builtAnalyzer)) {
      throw new Error(`Expected command-analyzer binary missing at ${builtAnalyzer}`);
    }
    const stagedAnalyzer = path.join(stagingDir, 'analyzer', 'command-analyzer.exe');
    fs.mkdirSync(path.dirname(stagedAnalyzer), { recursive: true });
    fs.copyFileSync(builtAnalyzer, stagedAnalyzer);
  }

  return binaryRelPath;
}

function buildDefinitionDocument(toolDef, version, binaryRelPath, commitTime) {
  const definition = structuredClone(toolDef);
  definition.version = version;
  definition.bodyDirectory = '.';
  delete definition.dataDirectory;
  delete definition.userConfig;
  delete definition.capabilityGrants;
  delete definition.promptDescriptionOverride;
  delete definition.compatibility;
  delete definition.status;
  delete definition.statusMessage;
  definition.binaries = [
    {
      goos: 'windows',
      goarch: 'amd64',
      path: binaryRelPath,
    },
  ];
  if (!definition.createdAt) {
    definition.createdAt = commitTime;
  }
  definition.updatedAt = commitTime;
  return definition;
}

function buildProductRecord(ctx, gitState) {
  const record = {
    schemaVersion: 1,
    artifact: {
      kind: 'tool',
      id: ctx.id,
    },
    version: ctx.version,
    platform: PLATFORM,
    officialSource: INDEX_REPO_URL,
  };
  if (ctx.toolDef.eucliBoxCompatibility) {
    record.eucliBoxCompatibility = ctx.toolDef.eucliBoxCompatibility;
  }
  record.source = {
    repository: RELEASE_REPO_URL,
    commit: gitState.commit,
    recorded: gitState.recorded,
  };
  if (ctx.toolDef.dataVersion) {
    record.dataVersion = ctx.toolDef.dataVersion;
  }
  return record;
}

function stageToolPackage(repoRoot, tempDir, ctx, gitState) {
  const stagingDir = path.join(tempDir, 'staging');
  fs.mkdirSync(stagingDir, { recursive: true });

  const binaryRelPath = buildToolBinaries(repoRoot, ctx.id, stagingDir, tempDir);

  fs.copyFileSync(ctx.toolJsonPath, path.join(stagingDir, 'tool.json'));
  fs.copyFileSync(ctx.readmePath, path.join(stagingDir, 'README.md'));
  fs.copyFileSync(ctx.changelogPath, path.join(stagingDir, 'changelog.json'));

  const configPath = path.join(ctx.toolDir, 'config.json');
  if (fs.existsSync(configPath) && fs.statSync(configPath).isFile()) {
    fs.copyFileSync(configPath, path.join(stagingDir, 'config.json'));
  }

  const providersDir = path.join(ctx.toolDir, 'providers');
  if (fs.existsSync(providersDir) && fs.statSync(providersDir).isDirectory()) {
    copyDirRecursive(providersDir, path.join(stagingDir, 'providers'));
  }

  const definition = buildDefinitionDocument(ctx.toolDef, ctx.version, binaryRelPath, gitState.commitTime);
  fs.writeFileSync(
    path.join(stagingDir, 'definition.json'),
    `${JSON.stringify(definition, null, 2)}\n`,
    'utf8',
  );

  const productRecord = buildProductRecord(ctx, gitState);
  fs.writeFileSync(
    path.join(stagingDir, 'release-product.json'),
    `${JSON.stringify(productRecord, null, 2)}\n`,
    'utf8',
  );

  return { stagingDir, binaryRelPath, productRecord };
}

// --- Pure Node.js deterministic ZIP writer + verifier (RFC / PKWARE ZIP 2.0) ---

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC32_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFilesSorted(rootDir) {
  const results = [];
  function walk(currentDir) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`Symlink forbidden in package: ${fullPath}`);
      }
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
        results.push({ rel, fullPath });
      }
    }
  }
  walk(rootDir);
  results.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return results;
}

function createDeterministicZip(sourceDir, zipPath) {
  const files = collectFilesSorted(sourceDir);
  if (files.length === 0) {
    throw new Error('Cannot create empty ZIP archive');
  }

  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  // Deterministic DOS timestamp: 1980-01-01 00:00:00 (0x0000 / 0x0021)
  const dosTime = 0x0000;
  const dosDate = 0x0021;

  for (const file of files) {
    const raw = fs.readFileSync(file.fullPath);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const checksum = crc32(raw);
    const nameBuf = Buffer.from(file.rel, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4);         // Version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6);     // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8);          // Compression method: Deflate
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);         // Extra field length

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // Version made by: Unix / 2.0
    centralHeader.writeUInt16LE(20, 6);         // Version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8 filename flag
    centralHeader.writeUInt16LE(8, 10);         // Deflate
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);         // Extra length
    centralHeader.writeUInt16LE(0, 32);         // Comment length
    centralHeader.writeUInt16LE(0, 34);         // Disk number
    centralHeader.writeUInt16LE(0, 36);         // Internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // External attrs
    centralHeader.writeUInt32LE(offset, 42);    // Local header offset

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(zipPath, Buffer.concat([...localChunks, centralDir, eocd]));
}

function verifyZipArchive(zipPath, requiredEntries) {
  const buf = fs.readFileSync(zipPath);
  if (buf.length < 22) {
    throw new Error('ZIP archive is truncated');
  }
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ZIP End-of-Central-Directory record not found');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('ZIP Central Directory bounds are invalid');
  }

  const entries = [];
  let cursor = cdOffset;
  for (let idx = 0; idx < totalEntries; idx++) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory signature at entry ${idx}`);
    }
    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

    if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').some((p) => p === '..' || p === '.')) {
      throw new Error(`Unsafe ZIP entry path: ${name}`);
    }
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local header signature for ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compSlice = buf.subarray(dataStart, dataStart + compSize);
    const uncompressed = method === 0 ? compSlice : method === 8 ? zlib.inflateRawSync(compSlice) : null;
    if (uncompressed === null) {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
    if (uncompressed.length !== uncompSize) {
      throw new Error(`Uncompressed size mismatch for ${name}`);
    }
    if (crc32(uncompressed) !== expectedCrc) {
      throw new Error(`CRC32 mismatch for ${name}`);
    }

    entries.push({ name, size: uncompSize });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  const entrySet = new Set(entries.map((e) => e.name));
  for (const req of requiredEntries) {
    if (!entrySet.has(req)) {
      throw new Error(`ZIP archive is missing required entry: ${req}`);
    }
  }

  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return {
    sizeBytes: buf.length,
    sha256,
    entries,
  };
}

function normalizeIndexCapabilities(rawCapabilities) {
  if (!Array.isArray(rawCapabilities)) {
    return [];
  }
  return rawCapabilities.map((item) => {
    const cap = {
      id: String(item?.id ?? '').trim(),
      access: String(item?.access ?? '').trim(),
      name: String(item?.name ?? '').trim(),
    };
    const description = String(item?.description ?? '').trim();
    if (description) {
      cap.description = description;
    }
    return cap;
  });
}

export function buildVersionEntryTemplate(ctx, gitState) {
  const entry = {
    version: '{{version}}',
    publishedAt: '{{generatedAt}}',
    sourceRevision: gitState.commit,
  };
  if (ctx.toolDef.dataVersion) {
    entry.dataVersion = ctx.toolDef.dataVersion;
  }
  if (ctx.toolDef.eucliBoxCompatibility) {
    entry.compatibility = ctx.toolDef.eucliBoxCompatibility;
  }
  entry.capabilities = normalizeIndexCapabilities(ctx.toolDef.capabilities);
  entry.releaseNotes = ctx.releaseNotes;
  entry.releaseUrl = '{{releaseUrl}}';
  entry.packages = [
    {
      platform: PLATFORM,
      releaseTag: '{{tag}}',
      fileName: '{{fileName}}',
      sizeBytes: '{{sizeBytes}}',
      sha256: '{{sha256}}',
      url: '{{downloadUrl}}',
    },
  ];
  return entry;
}

function publishViaEucliRelease(ctx, gitState, zipPath, tempDir, opts) {
  const entryTemplatePath = path.join(tempDir, 'version-entry.json');
  const entryTemplate = buildVersionEntryTemplate(ctx, gitState);
  fs.writeFileSync(entryTemplatePath, `${JSON.stringify(entryTemplate, null, 2)}\n`, 'utf8');

  const itemMetaJson = JSON.stringify({
    kind: 'tool',
    id: '{{id}}',
    sourceRepository: '{{releaseRepoUrl}}',
  });

  const args = [
    'publish',
    '--release-repo', RELEASE_REPO,
    '--tag-template', '{id}/v{version}',
    '--id', ctx.id,
    '--version', ctx.version,
    '--name', `${ctx.id} v${ctx.version}`,
    '--description', ctx.releaseNotes,
    '--asset', zipPath,
    '--index-repo', INDEX_REPO,
    '--index-branch', INDEX_BRANCH,
    '--index-mode', 'aggregate-history',
    '--index-file', INDEX_FILE,
    '--array-field', 'artifacts',
    '--scope-field', 'kind=tool',
    '--id-field', 'id',
    '--versions-field', 'versions',
    '--version-field', 'version',
    '--timestamp-field', 'updatedAt',
    '--require-existing-index',
    '--item-meta-json', itemMetaJson,
    '--entry', entryTemplatePath,
  ];
  if (opts.dryRun) {
    args.push('--dry-run');
  }
  if (opts.force) {
    args.push('--force');
  }
  args.push('--json');

  runCommand('eucli-release', args, { cwd: REPO_ROOT });
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const ctx = loadToolContext(REPO_ROOT, opts);
  const gitState = readGitSourceState(REPO_ROOT);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `eucli-tool-release-${ctx.id}-`));
  try {
    const { stagingDir, binaryRelPath, productRecord } = stageToolPackage(REPO_ROOT, tempDir, ctx, gitState);
    const archiveName = `tool-${ctx.id}_${ctx.version}_${PLATFORM}.zip`;
    const zipPath = path.join(tempDir, archiveName);

    createDeterministicZip(stagingDir, zipPath);

    const requiredEntries = [
      'tool.json',
      'definition.json',
      'README.md',
      'changelog.json',
      'release-product.json',
      binaryRelPath,
    ];
    if (ctx.id === 'shell_command') {
      requiredEntries.push('analyzer/command-analyzer.exe');
    }

    const verified = verifyZipArchive(zipPath, requiredEntries);

    if (opts.localShelf) {
      const shelfDir = path.resolve(opts.localShelf, ctx.id, ctx.version);
      fs.mkdirSync(shelfDir, { recursive: true });
      const targetZip = path.join(shelfDir, archiveName);
      fs.copyFileSync(zipPath, targetZip);
      console.log(JSON.stringify({
        mode: 'local-shelf',
        id: ctx.id,
        version: ctx.version,
        archivePath: targetZip,
        archiveName,
        sizeBytes: verified.sizeBytes,
        sha256: verified.sha256,
        entryCount: verified.entries.length,
        product: productRecord,
      }, null, 2));
      return;
    }

    if (opts.offlineOnly) {
      console.log(JSON.stringify({
        mode: 'offline-only',
        id: ctx.id,
        version: ctx.version,
        archiveName,
        sizeBytes: verified.sizeBytes,
        sha256: verified.sha256,
        entryCount: verified.entries.length,
        entries: verified.entries.map((e) => e.name),
        product: productRecord,
      }, null, 2));
      return;
    }

    publishViaEucliRelease(ctx, gitState, zipPath, tempDir, opts);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}
