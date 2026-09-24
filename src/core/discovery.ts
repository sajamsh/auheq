/** Discovery of root-level year-prefixed Markdown documents. */

import fs from 'node:fs';
import path from 'node:path';
import { comparePaths, toPosixRelative } from './paths.ts';
import type { ContentConfig } from './types.ts';

export interface DiscoveredFile {
  readonly originalPath: string;
  readonly newPath: string;
}

/** True when the filename belongs to the configured year/extension baseline. */
export function matchesBaseline(filename: string, config: ContentConfig): boolean {
  const { yearPrefix, extension } = config.content;
  return filename.startsWith(yearPrefix) && filename.endsWith(extension) && filename.length > yearPrefix.length + extension.length;
}

/** List candidate files in sourceRoot sorted by deterministic POSIX path. */
export function discoverContent(
  rootDir: string,
  sourceRoot: string,
  targetDir: string,
  config: ContentConfig,
): DiscoveredFile[] {
  if (!fs.existsSync(sourceRoot) || !fs.statSync(sourceRoot).isDirectory()) {
    throw new Error(`Source root does not exist or is not a directory: ${sourceRoot}`);
  }
  const results: DiscoveredFile[] = [];
  const entries = fs.readdirSync(sourceRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && matchesBaseline(entry.name, config)) {
      const originalPath = toPosixRelative(rootDir, path.join(sourceRoot, entry.name));
      const newPath = toPosixRelative(rootDir, path.join(targetDir, entry.name));
      results.push({ originalPath, newPath });
    }
    // Only root-level files belong to this baseline; subdirectories are intentionally skipped.
  }
  return results.sort((a, b) => comparePaths(a.originalPath, b.originalPath));
}
