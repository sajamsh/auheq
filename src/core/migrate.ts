/** Safe, idempotent migration of baseline files into content/2026. */

import fs from 'node:fs';
import path from 'node:path';
import { hashFile } from './checksum.ts';
import type { ContentConfig, MigrationItem, MigrationResult } from './types.ts';

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export interface MigrateOptions {
  readonly rootDir: string;
  readonly sourceRoot: string;
  readonly targetDir: string;
  readonly config: ContentConfig;
  readonly entries: readonly MigrationItem[];
  readonly dryRun?: boolean;
}

/** Move files only when the source checksum matches the manifest exactly. */
export function executeMigration(options: MigrateOptions): MigrationResult {
  const { rootDir, sourceRoot, targetDir, config, entries, dryRun = false } = options;
  const results: MigrationItem[] = [];
  let moved = 0;
  let alreadyMigrated = 0;

  if (!dryRun) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  for (const item of entries) {
    const sourceAbs = path.resolve(rootDir, item.originalPath);
    const targetAbs = path.resolve(rootDir, item.newPath);
    const algorithm = config.manifest.algorithm;

    if (!fs.existsSync(sourceAbs)) {
      if (fs.existsSync(targetAbs)) {
        const targetHash = hashFile(targetAbs, algorithm);
        if (targetHash !== item.checksum) {
          throw new MigrationError(`Already-migrated file checksum differs: ${item.newPath}`);
        }
        alreadyMigrated++;
        results.push({ ...item, action: 'already-migrated' });
        continue;
      }
      throw new MigrationError(`Source file missing: ${item.originalPath}`);
    }
    if (fs.existsSync(targetAbs)) {
      throw new MigrationError(`Target file already exists, refusing to overwrite: ${item.newPath}`);
    }
    const sourceHash = hashFile(sourceAbs, algorithm);
    if (sourceHash !== item.checksum) {
      throw new MigrationError(`Source file changed since manifest generation: ${item.originalPath}`);
    }
    if (!dryRun) {
      fs.renameSync(sourceAbs, targetAbs);
    }
    moved++;
    results.push({ ...item, action: dryRun ? 'planned' : 'moved' });
  }

  return { items: results, dryRun, moved, alreadyMigrated };
}
