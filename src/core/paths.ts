/** Path normalization and safe workspace-relative helpers. */

import path from 'node:path';

/** Convert a native path to a stable POSIX-style relative path. */
export function toPosixRelative(root: string, target: string): string {
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Path is outside of root: ${target}`);
  }
  return relative.split(path.sep).join('/');
}

/** Resolve a workspace-relative POSIX path and reject attempts to escape root. */
export function resolveWithin(root: string, relativePath: string): string {
  if (typeof relativePath !== 'string' || relativePath.length === 0) {
    throw new Error('Relative path must be a non-empty string');
  }
  if (path.isAbsolute(relativePath) || relativePath.includes('\0')) {
    throw new Error(`Unsafe relative path: ${relativePath}`);
  }
  const resolved = path.resolve(root, ...relativePath.split('/'));
  const normalizedRoot = path.resolve(root);
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) {
    throw new Error(`Path escapes workspace root: ${relativePath}`);
  }
  return resolved;
}

/** Codepoint-stable comparison for deterministic manifest ordering. */
export function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
