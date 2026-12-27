import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export const SHA256_RE = /^[0-9a-f]{64}$/;
export const PROBE_TIMEOUT_MS = 60_000;
export const EXTRACT_TIMEOUT_MS = 5 * 60_000;
export const BUILD_TIMEOUT_MS = 10 * 60_000;

export function assertSafeSingleSegment(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid ${label}: must be a non-empty string`);
  }
  if (value === '.' || value === '..' || value.includes('/') || value.includes('\\') || value.includes('\0')) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
}

export function normalizeSafeRelativeTarget(rawTarget, label) {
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

export function resolveSafeSubpath(rootDir, relativePath, label) {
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

export async function copyFileEnsuringParent(srcPath, destPath) {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.copyFile(srcPath, destPath);
}

export async function fileExists(filePath) {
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
