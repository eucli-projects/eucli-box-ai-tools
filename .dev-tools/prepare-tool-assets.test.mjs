import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  assembleRecipe,
  buildProbeSpec,
  downloadVerifiedInput,
  loadProviderAssetPlan,
  parseArgs,
  prepareToolAssets,
  probeProvider,
  renderThirdPartyNotices,
  verifyRequiredFiles,
} from './prepare-tool-assets.mjs';

const execFileAsync = promisify(execFile);
const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..');
const SCRIPT_PATH = path.join(THIS_DIR, 'prepare-tool-assets.mjs');

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// Minimal CRC-32 + Store (method 0) ZIP archive builder for zero-dependency tests.
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC32_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');
    const dataBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4);         // version needed to extract
    localHeader.writeUInt16LE(0x0800, 6);     // UTF-8 flag
    localHeader.writeUInt16LE(0, 8);          // compression method: store
    localHeader.writeUInt16LE(0, 10);         // mod time
    localHeader.writeUInt16LE(0, 12);         // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);         // extra field length

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central file header signature
    centralHeader.writeUInt16LE(20, 4);         // version made by
    centralHeader.writeUInt16LE(20, 6);         // version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10);         // compression method: store
    centralHeader.writeUInt16LE(0, 12);         // mod time
    centralHeader.writeUInt16LE(0, 14);         // mod date
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);         // extra length
    centralHeader.writeUInt16LE(0, 32);         // comment length
    centralHeader.writeUInt16LE(0, 34);         // disk number
    centralHeader.writeUInt16LE(0, 36);         // internal attrs
    centralHeader.writeUInt32LE(0, 38);         // external attrs
    centralHeader.writeUInt32LE(offset, 42);    // relative offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);       // end of central dir signature
  eocd.writeUInt16LE(0, 4);                // disk number
  eocd.writeUInt16LE(0, 6);                // disk with central dir
  eocd.writeUInt16LE(entries.length, 8);   // entries on this disk
  eocd.writeUInt16LE(entries.length, 10);  // total entries
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);               // comment length

  return Buffer.concat([...localParts, centralDir, eocd]);
}

async function withMockServer(routes, fn) {
  const hits = new Map();
  const server = http.createServer((req, res) => {
    const key = req.url ?? '/';
    hits.set(key, (hits.get(key) ?? 0) + 1);
    const handler = routes[key];
    if (!handler) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    if (typeof handler === 'function') {
      handler(req, res);
      return;
    }
    res.writeHead(handler.status ?? 200, { 'content-type': 'application/octet-stream' });
    res.end(handler.body);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn({ baseUrl, hits });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function withTempDir(prefix, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('parseArgs validates required flags and parses optional flags', () => {
  const parsed = parseArgs([
    '--id', 'shell_command',
    '--out-dir', 'dist/providers',
    '--cache-dir', 'tmp/cache',
    '--skip-probe',
  ]);
  assert.equal(parsed.id, 'shell_command');
  assert.equal(parsed.outDir, path.resolve('dist/providers'));
  assert.equal(parsed.cacheDir, path.resolve('tmp/cache'));
  assert.equal(parsed.skipProbe, true);

  assert.throws(() => parseArgs(['--out-dir', 'dist']), /--id/);
  assert.throws(() => parseArgs(['--id', 'shell_command']), /--out-dir/);
  assert.throws(() => parseArgs(['--id', '../evil', '--out-dir', 'dist']), /invalid tool id/i);
});

test('no-op exit 0 for tools without external provider recipes (file_reader and ai-image)', async () => {
  await withTempDir('prepare-assets-noop-', async (tmpDir) => {
    const outDir = path.join(tmpDir, 'providers');

    // file_reader has no toolpack.json at all
    const fileReaderRun = await execFileAsync(process.execPath, [
      SCRIPT_PATH,
      '--id', 'file_reader',
      '--out-dir', outDir,
    ]);
    assert.match(fileReaderRun.stdout, /file_reader/);
    assert.match(fileReaderRun.stdout, /no-op|skipping/i);

    // ai-image has toolpack.json with empty assetRoots
    const aiImagePlan = await loadProviderAssetPlan({
      repoDir: REPO_ROOT,
      toolId: 'ai-image',
    });
    assert.equal(aiImagePlan.noOp, true);
    assert.deepEqual(aiImagePlan.items, []);

    // Output dir should not have been populated
    await assert.rejects(() => fs.stat(outDir), { code: 'ENOENT' });
  });
});

test('downloadVerifiedInput verifies exact size and sha256, reuses valid cache, and fails fast on tampered/wrong-size/non-200', async () => {
  const payload = Buffer.from('deterministic-provider-archive-bytes-v1');
  const expectedSize = payload.length;
  const expectedSha = sha256Hex(payload);
  const tamperedSameSize = Buffer.from('deterministic-provider-archive-bytes-v2');
  assert.equal(tamperedSameSize.length, expectedSize);
  const wrongSize = Buffer.from('too-short');

  await withMockServer(
    {
      '/valid.zip': { status: 200, body: payload },
      '/tampered.zip': { status: 200, body: tamperedSameSize },
      '/wrong-size.zip': { status: 200, body: wrongSize },
      '/missing.zip': { status: 404, body: Buffer.from('nope') },
    },
    async ({ baseUrl, hits }) => {
      await withTempDir('prepare-assets-dl-', async (cacheDir) => {
        // 1. Valid download succeeds and writes final file without leaving .partial
        const first = await downloadVerifiedInput({
          input: {
            name: 'valid.zip',
            url: `${baseUrl}/valid.zip`,
            size: expectedSize,
            sha256: expectedSha,
          },
          cacheDir,
          logger: () => {},
        });
        assert.equal(first.cached, false);
        assert.equal(first.size, expectedSize);
        assert.equal(first.sha256, expectedSha);
        assert.equal(hits.get('/valid.zip'), 1);
        assert.deepEqual(await fs.readFile(first.path), payload);
        await assert.rejects(() => fs.stat(`${first.path}.partial`), { code: 'ENOENT' });

        // 2. Second call hits cache and does NOT hit HTTP again
        const second = await downloadVerifiedInput({
          input: {
            name: 'valid.zip',
            url: `${baseUrl}/valid.zip`,
            size: expectedSize,
            sha256: expectedSha,
          },
          cacheDir,
          logger: () => {},
        });
        assert.equal(second.cached, true);
        assert.equal(hits.get('/valid.zip'), 1);

        // 2b. Corrupted cached file is invalidated, re-downloaded, and atomically replaced
        await fs.writeFile(first.path, tamperedSameSize);
        const recovered = await downloadVerifiedInput({
          input: {
            name: 'valid.zip',
            url: `${baseUrl}/valid.zip`,
            size: expectedSize,
            sha256: expectedSha,
          },
          cacheDir,
          logger: () => {},
        });
        assert.equal(recovered.cached, false);
        assert.equal(hits.get('/valid.zip'), 2);
        assert.deepEqual(await fs.readFile(recovered.path), payload);

        // 3. Tampered bytes (same size, wrong SHA-256) fail fast and remove .partial
        await assert.rejects(
          () => downloadVerifiedInput({
            input: {
              name: 'tampered.zip',
              url: `${baseUrl}/tampered.zip`,
              size: expectedSize,
              sha256: expectedSha,
            },
            cacheDir,
            logger: () => {},
          }),
          /sha-?256 mismatch/i,
        );
        await assert.rejects(() => fs.stat(path.join(cacheDir, 'tampered.zip')), { code: 'ENOENT' });
        await assert.rejects(() => fs.stat(path.join(cacheDir, 'tampered.zip.partial')), { code: 'ENOENT' });

        // 4. Wrong size fails fast and removes .partial
        await assert.rejects(
          () => downloadVerifiedInput({
            input: {
              name: 'wrong-size.zip',
              url: `${baseUrl}/wrong-size.zip`,
              size: expectedSize,
              sha256: expectedSha,
            },
            cacheDir,
            logger: () => {},
          }),
          /size mismatch/i,
        );
        await assert.rejects(() => fs.stat(path.join(cacheDir, 'wrong-size.zip')), { code: 'ENOENT' });

        // 5. Non-200 HTTP response fails fast
        await assert.rejects(
          () => downloadVerifiedInput({
            input: {
              name: 'missing.zip',
              url: `${baseUrl}/missing.zip`,
              size: expectedSize,
              sha256: expectedSha,
            },
            cacheDir,
            logger: () => {},
          }),
          /HTTP 404/i,
        );
      });
    },
  );
});

test('single-zip assembly + requiredFiles SHA-256 verification + THIRD_PARTY_NOTICES.md via local mock HTTP server (--skip-probe)', async () => {
  const nuExeBytes = Buffer.from('FAKE-NUSHELL-BINARY-PAYLOAD-0.115.0');
  const nuZip = createZipBuffer([
    { name: 'nu.exe', content: nuExeBytes },
    { name: 'README.txt', content: 'nushell test fixture\n' },
  ]);

  await withMockServer(
    {
      '/nu-fixture.zip': { status: 200, body: nuZip },
    },
    async ({ baseUrl }) => {
      await withTempDir('prepare-assets-e2e-', async (tmpDir) => {
        const fakeRepo = path.join(tmpDir, 'repo');
        const outDir = path.join(tmpDir, 'out-providers');
        const cacheDir = path.join(tmpDir, 'cache');

        await fs.mkdir(path.join(fakeRepo, 'tools', 'demo_shell'), { recursive: true });
        await fs.mkdir(path.join(fakeRepo, '.dev-tools'), { recursive: true });

        await fs.writeFile(
          path.join(fakeRepo, 'tools', 'demo_shell', 'toolpack.json'),
          JSON.stringify({
            assetRoots: [
              {
                name: 'nushell-root',
                target: 'providers/nushell',
                requiredFile: 'nu.exe',
              },
              {
                name: 'analyzer-root',
                target: 'analyzer',
                requiredFile: 'command-analyzer.exe',
              },
            ],
          }, null, 2),
        );

        const recipe = {
          name: 'nushell-root',
          kind: 'nushell',
          version: 'Nushell 0.115.0',
          source: 'https://github.com/nushell/nushell/releases/tag/0.115.0',
          sources: [`${baseUrl}/nu-fixture.zip`],
          expectations: ['0.115.0'],
          inputs: [
            {
              name: 'nu-fixture.zip',
              url: `${baseUrl}/nu-fixture.zip`,
              size: nuZip.length,
              sha256: sha256Hex(nuZip),
            },
          ],
          requiredFiles: [
            {
              path: 'nu.exe',
              size: nuExeBytes.length,
              sha256: sha256Hex(nuExeBytes),
            },
          ],
        };

        await fs.writeFile(
          path.join(fakeRepo, '.dev-tools', 'recipes.json'),
          JSON.stringify({ schemaVersion: 1, platform: 'windows-x64', recipes: [recipe] }, null, 2),
        );

        // Pre-seed a stale file in outDir/nushell to ensure stale subdir is replaced cleanly.
        await fs.mkdir(path.join(outDir, 'nushell'), { recursive: true });
        await fs.writeFile(path.join(outDir, 'nushell', 'stale.txt'), 'old');

        // Run via CLI subprocess with --skip-probe
        const result = await execFileAsync(process.execPath, [
          SCRIPT_PATH,
          '--repo', fakeRepo,
          '--id', 'demo_shell',
          '--out-dir', outDir,
          '--cache-dir', cacheDir,
          '--skip-probe',
        ]);
        assert.match(result.stdout, /nushell-root/);

        const assembledDir = path.join(outDir, 'nushell');
        assert.deepEqual(await fs.readFile(path.join(assembledDir, 'nu.exe')), nuExeBytes);
        await assert.rejects(() => fs.stat(path.join(assembledDir, 'stale.txt')), { code: 'ENOENT' });

        const notices = await fs.readFile(path.join(assembledDir, 'THIRD_PARTY_NOTICES.md'), 'utf8');
        assert.equal(notices, renderThirdPartyNotices(recipe));
        assert.match(notices, /nushell-root/);
        assert.match(notices, /Nushell 0\.115\.0/);
        assert.match(notices, /https:\/\/github\.com\/nushell\/nushell\/releases\/tag\/0\.115\.0/);
        assert.match(notices, new RegExp(`${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/nu-fixture\\.zip`));

        // Tamper with requiredFiles expectation -> must fail fast and not publish target dir
        const brokenRecipesPath = path.join(fakeRepo, '.dev-tools', 'recipes-bad.json');
        const badRecipe = {
          ...recipe,
          requiredFiles: [
            {
              path: 'nu.exe',
              size: nuExeBytes.length,
              sha256: '0'.repeat(64),
            },
          ],
        };
        await fs.writeFile(
          brokenRecipesPath,
          JSON.stringify({ schemaVersion: 1, platform: 'windows-x64', recipes: [badRecipe] }, null, 2),
        );

        const outDirBad = path.join(tmpDir, 'out-bad');
        await assert.rejects(
          () => prepareToolAssets({
            repoDir: fakeRepo,
            toolId: 'demo_shell',
            outDir: outDirBad,
            cacheDir,
            recipesPath: brokenRecipesPath,
            skipProbe: true,
            logger: () => {},
          }),
          /sha-?256 mismatch/i,
        );
        await assert.rejects(() => fs.stat(path.join(outDirBad, 'nushell')), { code: 'ENOENT' });
      });
    },
  );
});

test('verifyRequiredFiles and buildProbeSpec enforce exact specifications', async () => {
  await withTempDir('prepare-assets-verify-', async (dir) => {
    const binPath = path.join(dir, 'bin', 'bash.exe');
    await fs.mkdir(path.dirname(binPath), { recursive: true });
    const bytes = Buffer.from('bash-binary');
    await fs.writeFile(binPath, bytes);

    await verifyRequiredFiles(dir, {
      name: 'git-bash-root',
      requiredFiles: [{ path: 'bin/bash.exe', size: bytes.length, sha256: sha256Hex(bytes) }],
    });

    await assert.rejects(
      () => verifyRequiredFiles(dir, {
        name: 'git-bash-root',
        requiredFiles: [{ path: 'usr/bin/bash.exe', size: 10 }],
      }),
      /missing required file/i,
    );

    const gitProbe = buildProbeSpec(dir, { kind: 'git-bash', expectations: ['git version'] }, 'C:\\tmp\\home');
    assert.equal(gitProbe.command, path.join(dir, 'bin', 'bash.exe'));
    assert.equal(gitProbe.env.PATH, 'C:\\Windows\\System32');
    assert.equal(gitProbe.env.HOME, 'C:\\tmp\\home');
    assert.ok(gitProbe.args.includes('--noprofile'));
    assert.ok(gitProbe.args.includes('--norc'));

    const pwshProbe = buildProbeSpec(dir, { kind: 'powershell', expectations: ['7.6.5'] });
    assert.equal(pwshProbe.command, path.join(dir, 'pwsh.exe'));
    assert.deepEqual(pwshProbe.args, ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()']);

    const nuProbe = buildProbeSpec(dir, { kind: 'nushell', expectations: ['0.115.0'] });
    assert.equal(nuProbe.command, path.join(dir, 'nu.exe'));
    assert.deepEqual(nuProbe.args, ['--version']);
  });
});

test('loadProviderAssetPlan resolves real shell_command providers and ignores non-provider analyzer root', async () => {
  const plan = await loadProviderAssetPlan({
    repoDir: REPO_ROOT,
    toolId: 'shell_command',
  });
  assert.equal(plan.noOp, false);
  assert.deepEqual(
    plan.items.map((item) => ({ name: item.recipe.name, subdir: item.subdir, kind: item.recipe.kind })),
    [
      { name: 'git-bash-root', subdir: 'git-bash', kind: 'git-bash' },
      { name: 'powershell-root', subdir: 'powershell', kind: 'powershell' },
      { name: 'nushell-root', subdir: 'nushell', kind: 'nushell' },
    ],
  );
});

test('assembleRecipe dispatches git-bash roles and probeProvider cleans up isolated HOME', async () => {
  const calls = [];
  await assembleRecipe({
    recipe: { name: 'git-bash-root', kind: 'git-bash' },
    downloadedInputs: [
      { input: { role: 'portable-git', name: 'pg.7z.exe' }, path: '/cache/pg.7z.exe' },
      { input: { role: 'mingit', name: 'mg.zip' }, path: '/cache/mg.zip' },
    ],
    stagingDir: '/stage',
    extractZipImpl: async (zipPath, dest) => calls.push(['zip', zipPath, dest]),
    extractPortableGitBashImpl: async (archivePath, dest) => calls.push(['pg', archivePath, dest]),
  });
  assert.deepEqual(calls, [
    ['zip', '/cache/mg.zip', '/stage'],
    ['pg', '/cache/pg.7z.exe', '/stage'],
  ]);

  let observedHome = null;
  await probeProvider(
    '/stage',
    { name: 'git-bash-root', kind: 'git-bash', expectations: ['git version 2.56.1'] },
    {
      platform: 'win32',
      logger: () => {},
      runCommandImpl: async (cmd, args, opts) => {
        observedHome = opts.env.HOME;
        assert.ok(observedHome);
        assert.equal((await fs.stat(observedHome)).isDirectory(), true);
        return { code: 0, signal: null, stdout: 'git version 2.56.1.windows.1\n', stderr: '', timedOut: false };
      },
    },
  );
  await assert.rejects(() => fs.stat(observedHome), { code: 'ENOENT' });

  await assert.rejects(
    () => probeProvider(
      '/stage',
      { name: 'nushell-root', kind: 'nushell', expectations: ['0.115.0'] },
      {
        platform: 'win32',
        logger: () => {},
        runCommandImpl: async () => ({ code: 0, signal: null, stdout: '0.99.0\n', stderr: '', timedOut: false }),
      },
    ),
    /output mismatch/i,
  );
});
