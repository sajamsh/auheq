/** End-to-end smoke checks against the real published baseline. */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadConfig, readManifest, resolveConfigPaths } from '../../src/core/index.ts';

const rootDir = path.resolve(__dirname, '../..');
const cli = path.join(rootDir, 'src/cli/index.ts');

function runCliCommand(...args: readonly string[]): string {
  return execFileSync(process.execPath, [cli, ...args], { cwd: rootDir, encoding: 'utf8' });
}

test('smoke: published CLI help and verify succeed', () => {
  const help = runCliCommand('help');
  assert.match(help, /Usage: node src\/cli\/index\.ts/);
  assert.match(help, /--dry-run/);
  const verified = runCliCommand('verify');
  assert.match(verified, /^Verified 411 files: OK/);
});

test('smoke: entry wrappers delegate to CLI', () => {
  const verifyWrapper = execFileSync(process.execPath, [path.join(rootDir, 'scripts/verify-content.mjs')], {
    cwd: rootDir, encoding: 'utf8',
  });
  assert.match(verifyWrapper, /Verified 411 files: OK/);
  const migrateHelp = execFileSync(process.execPath, [path.join(rootDir, 'scripts/migrate-content.mjs'), '--help'], {
    cwd: rootDir, encoding: 'utf8',
  });
  assert.match(migrateHelp, /Usage: node src\/cli\/index\.ts/);
});

test('smoke: config, manifest and content directory are mutually consistent', () => {
  const config = loadConfig(rootDir);
  const paths = resolveConfigPaths(rootDir, config);
  const manifest = readManifest(paths.manifestPath);
  assert.equal(config.content.targetDir, 'content/2026');
  assert.equal(manifest.count, 411);
  assert.equal(manifest.entries.length, manifest.count);
  assert.equal(manifest.totalBytes, manifest.entries.reduce((sum, e) => sum + e.size, 0));
  assert.equal(manifest.algorithm, config.manifest.algorithm);
  assert.equal(manifest.sourceRoot, config.content.sourceRoot);
  assert.equal(manifest.targetDir, config.content.targetDir);

  const actualFiles = fs.readdirSync(paths.targetDir).filter((name) => name.endsWith(config.content.extension));
  assert.equal(actualFiles.length, manifest.count);
  for (const entry of manifest.entries) {
    assert.equal(path.dirname(entry.newPath), config.content.targetDir);
    assert.equal(path.basename(entry.newPath), path.basename(entry.originalPath));
    assert.equal(fs.statSync(path.join(rootDir, entry.newPath)).size, entry.size);
    assert.equal(fs.existsSync(path.join(rootDir, entry.originalPath)), false);
  }
});
