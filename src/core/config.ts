/** Configuration loading and validation. */

import fs from 'node:fs';
import path from 'node:path';
import { isSupportedAlgorithm } from './checksum.ts';
import { resolveWithin } from './paths.ts';
import type { ContentConfig } from './types.ts';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function loadConfig(rootDir: string, configPath = 'config/default.json'): ContentConfig {
  const absolute = resolveWithin(rootDir, configPath);
  if (!fs.existsSync(absolute)) {
    throw new ConfigError(`Configuration file not found: ${configPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  } catch (error) {
    throw new ConfigError(`Invalid JSON in ${configPath}: ${(error as Error).message}`);
  }
  return validateConfig(parsed);
}

export function validateConfig(input: unknown): ContentConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ConfigError('Configuration must be a JSON object');
  }
  const raw = input as Record<string, unknown>;
  const content = raw.content;
  const manifest = raw.manifest;
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new ConfigError('Missing "content" section');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new ConfigError('Missing "manifest" section');
  }
  const c = content as Record<string, unknown>;
  const m = manifest as Record<string, unknown>;

  const stringFields = [
    ['name', raw.name],
    ['version', raw.version],
    ['content.sourceRoot', c.sourceRoot],
    ['content.targetDir', c.targetDir],
    ['content.yearPrefix', c.yearPrefix],
    ['content.extension', c.extension],
    ['manifest.path', m.path],
  ] as const;
  for (const [label, value] of stringFields) {
    if (typeof value !== 'string' || value.length === 0) {
      throw new ConfigError(`"${label}" must be a non-empty string`);
    }
  }
  if (typeof c.recursive !== 'boolean') {
    throw new ConfigError('"content.recursive" must be a boolean');
  }
  if (typeof m.version !== 'number' || !Number.isInteger(m.version) || m.version < 1) {
    throw new ConfigError('"manifest.version" must be a positive integer');
  }
  if (!isSupportedAlgorithm(m.algorithm)) {
    throw new ConfigError(`"manifest.algorithm" must be one of: sha256`);
  }
  if (!String(c.extension).startsWith('.')) {
    throw new ConfigError('"content.extension" must start with "."');
  }

  return {
    name: raw.name as string,
    version: raw.version as string,
    content: {
      sourceRoot: c.sourceRoot as string,
      targetDir: c.targetDir as string,
      yearPrefix: c.yearPrefix as string,
      extension: c.extension as string,
      recursive: c.recursive as boolean,
    },
    manifest: {
      path: m.path as string,
      version: m.version as number,
      algorithm: m.algorithm,
    },
  };
}

export function resolveConfigPaths(rootDir: string, config: ContentConfig): {
  sourceRoot: string;
  targetDir: string;
  manifestPath: string;
} {
  return {
    sourceRoot: resolveWithin(rootDir, config.content.sourceRoot),
    targetDir: resolveWithin(rootDir, config.content.targetDir),
    manifestPath: resolveWithin(rootDir, config.manifest.path),
  };
}

export function defaultConfigPath(): string {
  return path.join('config', 'default.json');
}
