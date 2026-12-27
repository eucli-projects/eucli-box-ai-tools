import { randomBytes } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assembleRecipe,
  extractPortableGitBash,
  extractZip,
  renderThirdPartyNotices,
  verifyRequiredFiles,
} from './asset-prep/archive.mjs';
import {
  assertSafeSingleSegment,
  computeFileDigest,
  downloadVerifiedInput,
  fileExists,
  normalizeSafeRelativeTarget,
  resolveSafeSubpath,
  runCommand,
} from './asset-prep/io.mjs';
import {
  DEFAULT_ANALYZER_BINARY,
  buildAnalyzerProbeSpec,
  buildCommandAnalyzer,
  buildProbeSpec,
  probeCommandAnalyzer,
  probeProvider,
} from './asset-prep/probes.mjs';

export {
  assembleRecipe,
  buildAnalyzerProbeSpec,
  buildCommandAnalyzer,
  buildProbeSpec,
  computeFileDigest,
  downloadVerifiedInput,
  extractPortableGitBash,
  extractZip,
  probeCommandAnalyzer,
  probeProvider,
  renderThirdPartyNotices,
  runCommand,
  verifyRequiredFiles,
};

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_DIR = path.resolve(SCRIPT_DIR, '..');
const PROVIDERS_TARGET_PREFIX = 'providers/';
const ANALYZER_TARGET = 'analyzer';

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
