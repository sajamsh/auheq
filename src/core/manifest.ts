/** Content manifest generation, persistence and verification. */

import fs from 'node:fs';
import path from 'node:path';
import { hashFile, verifyFile } from './checksum.ts';
import { discoverContent } from './discovery.ts';
import { comparePaths, resolveWithin } from './paths.ts';
import type { ContentConfig, ContentManifest, ManifestEntry, VerificationIssue, VerificationResult } from './types.ts';

export const MANIFEST_VERSION = 1;

export function buildManifest(
  rootDir: string,
  sourceRoot: string,
  targetDir: string,
  config: ContentConfig,
  now: Date = new Date(),
): ContentManifest {
  const discovered = discoverContent(rootDir, sourceRoot, targetDir, config);
  const entries: ManifestEntry[] = [];
  for (const item of discovered) {
    const absoluteSource = resolveWithin(rootDir, item.originalPath);
    const stat = fs.statSync(absoluteSource);
    if (!stat.isFile()) {
      throw new Error(`Not a regular file: ${item.originalPath}`);
    }
    entries.push({
      originalPath: item.originalPath,
      newPath: item.newPath,
      checksum: hashFile(absoluteSource, config.manifest.algorithm),
      size: stat.size,
    });
  }
  entries.sort((a, b) => comparePaths(a.originalPath, b.originalPath));
  return {
    version: config.manifest.version,
    generatedAt: now.toISOString(),
    algorithm: config.manifest.algorithm,
    sourceRoot: config.content.sourceRoot,
    targetDir: config.content.targetDir,
    count: entries.length,
    totalBytes: entries.reduce((sum, e) => sum + e.size, 0),
    entries,
  };
}

export function writeManifest(manifestPath: string, manifest: ContentManifest): void {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tempPath = `${manifestPath}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, manifestPath);
}

export function readManifest(manifestPath: string): ContentManifest {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest not found: ${manifestPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid manifest JSON: ${(error as Error).message}`);
  }
  return validateManifest(parsed);
}

export function validateManifest(input: unknown): ContentManifest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Manifest must be a JSON object');
  }
  const raw = input as Record<string, unknown>;
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    throw new Error('Manifest "version" must be a positive integer');
  }
  if (typeof raw.generatedAt !== 'string' || Number.isNaN(Date.parse(raw.generatedAt))) {
    throw new Error('Manifest "generatedAt" must be an ISO timestamp');
  }
  if (raw.algorithm !== 'sha256') {
    throw new Error(`Unsupported manifest algorithm: ${String(raw.algorithm)}`);
  }
  if (typeof raw.sourceRoot !== 'string' || typeof raw.targetDir !== 'string') {
    throw new Error('Manifest must define "sourceRoot" and "targetDir" strings');
  }
  if (!Array.isArray(raw.entries)) {
    throw new Error('Manifest "entries" must be an array');
  }
  const entries: ManifestEntry[] = raw.entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Manifest entry #${index} must be an object`);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.originalPath !== 'string' || typeof e.newPath !== 'string' || typeof e.checksum !== 'string') {
      throw new Error(`Manifest entry #${index} is missing path or checksum fields`);
    }
    if (!/^[a-f0-9]{64}$/.test(e.checksum)) {
      throw new Error(`Manifest entry #${index} has an invalid sha256 checksum`);
    }
    if (typeof e.size !== 'number' || !Number.isInteger(e.size) || e.size < 0) {
      throw new Error(`Manifest entry #${index} has an invalid size`);
    }
    return {
      originalPath: e.originalPath,
      newPath: e.newPath,
      checksum: e.checksum,
      size: e.size,
    };
  });
  return {
    version: raw.version,
    generatedAt: raw.generatedAt,
    algorithm: raw.algorithm,
    sourceRoot: raw.sourceRoot,
    targetDir: raw.targetDir,
    count: typeof raw.count === 'number' ? raw.count : entries.length,
    totalBytes: typeof raw.totalBytes === 'number' ? raw.totalBytes : entries.reduce((s, e) => s + e.size, 0),
    entries,
  };
}

/** Verify that every migrated file exists at its new path with identical bytes. */
export function verifyManifest(rootDir: string, manifest: ContentManifest): VerificationResult {
  const issues: VerificationIssue[] = [];
  const seenTargets = new Map<string, string>();
  let checked = 0;

  for (const entry of manifest.entries) {
    try {
      const originalAbs = resolveWithin(rootDir, entry.originalPath);
      const newAbs = resolveWithin(rootDir, entry.newPath);
      if (seenTargets.has(entry.newPath)) {
        issues.push({
          kind: 'duplicate-target',
          originalPath: entry.originalPath,
          newPath: entry.newPath,
          detail: `Target already claimed by ${seenTargets.get(entry.newPath)}`,
        });
      } else {
        seenTargets.set(entry.newPath, entry.originalPath);
      }
      if (!fs.existsSync(newAbs)) {
        // Fall back to the original path so verification can run before migration too.
        if (fs.existsSync(originalAbs)) {
          const result = verifyFile(originalAbs, entry.checksum, entry.size, manifest.algorithm);
          if (!result.ok) {
            issues.push({
              kind: 'checksum-mismatch',
              originalPath: entry.originalPath,
              newPath: entry.newPath,
              detail: `Original file checksum ${result.actualChecksum} (${result.actualSize} bytes) differs from manifest`,
            });
          }
        } else {
          issues.push({
            kind: 'missing-entry-file',
            originalPath: entry.originalPath,
            newPath: entry.newPath,
            detail: 'Neither migrated nor original file exists',
          });
        }
        checked++;
        continue;
      }
      const result = verifyFile(newAbs, entry.checksum, entry.size, manifest.algorithm);
      if (!result.ok) {
        issues.push({
          kind: result.actualChecksum !== entry.checksum ? 'checksum-mismatch' : 'size-mismatch',
          originalPath: entry.originalPath,
          newPath: entry.newPath,
          detail: `Actual checksum ${result.actualChecksum}, size ${result.actualSize}`,
        });
      }
      if (fs.existsSync(originalAbs)) {
        issues.push({
          kind: 'source-still-exists',
          originalPath: entry.originalPath,
          newPath: entry.newPath,
          detail: 'Original file is still present at the source path',
        });
      }
      checked++;
    } catch (error) {
      issues.push({
        kind: 'invalid-entry',
        originalPath: entry.originalPath,
        newPath: entry.newPath,
        detail: (error as Error).message,
      });
    }
  }
  return { ok: issues.length === 0 && checked === manifest.entries.length, checked, issues };
}
