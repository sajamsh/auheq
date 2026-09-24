#!/usr/bin/env node
/** CLI for generating, migrating and verifying the content baseline. */

import path from 'node:path';
import { parseArgs, usageText, type CliOptions } from './args.ts';
import {
  buildManifest,
  executeMigration,
  loadConfig,
  readManifest,
  resolveConfigPaths,
  verifyManifest,
  writeManifest,
} from '../core/index.ts';

export interface CommandOutput {
  readonly code: number;
  readonly lines: readonly string[];
}

export function runCli(argv: readonly string[], stderr?: (message: string) => void): CommandOutput {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return { code: 2, lines: [(error as Error).message, '', usageText()] };
  }
  if (options.command === 'help') {
    return { code: 0, lines: [usageText()] };
  }
  try {
    const rootDir = path.resolve(options.rootDir);
    const config = loadConfig(rootDir, options.configPath);
    const paths = resolveConfigPaths(rootDir, config);
    const manifestPath = options.manifestPath
      ? path.resolve(rootDir, options.manifestPath)
      : paths.manifestPath;

    if (options.command === 'plan') {
      const manifest = buildManifest(rootDir, paths.sourceRoot, paths.targetDir, config);
      writeManifest(manifestPath, manifest);
      return {
        code: 0,
        lines: [
          `Planned ${manifest.count} files (${manifest.totalBytes} bytes) -> ${config.content.targetDir}`,
          `Manifest written: ${path.relative(rootDir, manifestPath).split(path.sep).join('/')}`,
        ],
      };
    }

    if (options.command === 'migrate') {
      const manifest = buildManifest(rootDir, paths.sourceRoot, paths.targetDir, config);
      const items = manifest.entries.map((entry) => ({ ...entry, action: 'planned' as const }));
      const result = executeMigration({
        rootDir,
        sourceRoot: paths.sourceRoot,
        targetDir: paths.targetDir,
        config,
        entries: items,
        dryRun: options.dryRun,
      });
      if (!options.dryRun) {
        writeManifest(manifestPath, manifest);
      }
      return {
        code: 0,
        lines: [
          `${options.dryRun ? 'Dry run: would move' : 'Moved'} ${result.moved} files, already migrated ${result.alreadyMigrated}`,
          `Target: ${config.content.targetDir}`,
        ],
      };
    }

    const manifest = readManifest(manifestPath);
    const result = verifyManifest(rootDir, manifest);
    const lines = [`Verified ${result.checked} files: ${result.ok ? 'OK' : `${result.issues.length} issue(s)`}`];
    for (const issue of result.issues) {
      lines.push(`  [${issue.kind}] ${issue.originalPath} -> ${issue.newPath}: ${issue.detail}`);
    }
    return { code: result.ok ? 0 : 1, lines };
  } catch (error) {
    const message = `Error: ${(error as Error).message}`;
    if (stderr) stderr(message);
    return { code: 1, lines: [message] };
  }
}

const isDirectRun = process.argv[1] && import.meta.url === `file:///${path.resolve(process.argv[1]).replace(/\\/g, '/')}`;
if (isDirectRun) {
  const output = runCli(process.argv.slice(2), (message) => console.error(message));
  for (const line of output.lines) console.log(line);
  process.exitCode = output.code;
}
