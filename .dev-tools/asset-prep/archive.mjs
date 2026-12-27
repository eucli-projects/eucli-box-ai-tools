import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  computeFileDigest,
  copyFileEnsuringParent,
  fileExists,
  resolveSafeSubpath,
  runCommand,
} from './io.mjs';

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
