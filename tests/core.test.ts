import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ConfigError,
  buildManifest,
  comparePaths,
  discoverContent,
  executeMigration,
  hashBytes,
  hashFile,
  loadConfig,
  matchesBaseline,
  readManifest,
  resolveConfigPaths,
  resolveWithin,
  toPosixRelative,
  validateConfig,
  validateManifest,
  verifyFile,
  verifyManifest,
  writeManifest,
  type ContentConfig,
} from '../src/core/index.ts';
import { CliArgError, parseArgs as parseCliArgs, usageText } from '../src/cli/args.ts';
import { runCli, runCli as runCliCommand } from '../src/cli/index.ts';

function makeConfig(overrides: Record<string, unknown> = {}): ContentConfig {
  return validateConfig({
    name: 'test',
    version: '1.0.0',
    content: {
      sourceRoot: '.',
      targetDir: 'content/2026',
      yearPrefix: '2026',
      extension: '.md',
      recursive: false,
    },
    manifest: { path: 'content-manifest.json', version: 1, algorithm: 'sha256' },
    ...overrides,
  });
}

function tempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'auheq-test-'));
}

test('resolveWithin blocks path traversal and absolute paths', () => {
  const root = path.resolve('.');
  assert.equal(resolveWithin(root, 'content/2026/a.md'), path.join(root, 'content', '2026', 'a.md'));
  assert.throws(() => resolveWithin(root, '../outside.md'), /escapes workspace root/);
  assert.throws(() => resolveWithin(root, '/etc/passwd'), /Unsafe relative path/);
  assert.throws(() => resolveWithin(root, ''), /non-empty string/);
  assert.throws(() => resolveWithin(root, 'a\0b'), /Unsafe relative path/);
});

test('toPosixRelative and comparePaths produce stable ordering', () => {
  const root = path.resolve('.');
  assert.equal(toPosixRelative(root, path.join(root, 'content', '2026', 'a.md')), 'content/2026/a.md');
  assert.throws(() => toPosixRelative(root, path.join(root, '..', 'outside.md')), /outside of root/);
  assert.deepEqual(['b', 'a', 'c'].sort(comparePaths), ['a', 'b', 'c']);
});

test('hashBytes, hashFile and verifyFile agree on exact bytes', () => {
  const dir = tempWorkspace();
  try {
    const file = path.join(dir, 'sample.md');
    const bytes = Buffer.from('line1\r\nline2\n', 'utf8');
    fs.writeFileSync(file, bytes);
    const digest = hashBytes(bytes);
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.equal(hashFile(file), digest);
    assert.equal(verifyFile(file, digest, bytes.byteLength).ok, true);
    assert.equal(verifyFile(file, digest, bytes.byteLength + 1).ok, false);
    assert.equal(verifyFile(file, '0'.repeat(64)).ok, false);
    assert.throws(() => hashBytes(bytes, 'md5' as never), /Unsupported checksum algorithm/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateConfig rejects malformed configurations', () => {
  assert.throws(() => validateConfig(null), ConfigError);
  assert.throws(() => validateConfig({}), ConfigError);
  assert.throws(() => validateConfig({ ...makeConfig(), content: { ...makeConfig().content, recursive: 'no' } }), ConfigError);
  assert.throws(
    () => validateConfig({ ...makeConfig(), manifest: { ...makeConfig().manifest, algorithm: 'md5' } }),
    ConfigError,
  );
  assert.throws(
    () => validateConfig({ ...makeConfig(), content: { ...makeConfig().content, extension: 'md' } }),
    ConfigError,
  );
  assert.throws(
    () => validateConfig({ ...makeConfig(), manifest: { ...makeConfig().manifest, version: 0 } }),
    ConfigError,
  );
});

test('loadConfig reads config/default.json and resolves workspace paths', () => {
  const root = path.resolve('.');
  const config = loadConfig(root);
  assert.equal(config.content.targetDir, 'content/2026');
  const paths = resolveConfigPaths(root, config);
  assert.equal(paths.targetDir, path.join(root, 'content', '2026'));
  assert.equal(paths.manifestPath, path.join(root, 'content-manifest.json'));
  assert.throws(() => loadConfig(root, 'config/missing.json'), ConfigError);
});

test('matchesBaseline and discoverContent ignore non-baseline files', () => {
  const config = makeConfig();
  assert.equal(matchesBaseline('2026 foo.md', config), true);
  assert.equal(matchesBaseline('2027 foo.md', config), false);
  assert.equal(matchesBaseline('2026.md', config), false);
  assert.equal(matchesBaseline('2026 foo.txt', config), false);

  const dir = tempWorkspace();
  try {
    fs.writeFileSync(path.join(dir, '2026 b.md'), 'b');
    fs.writeFileSync(path.join(dir, '2026 a.md'), 'a');
    fs.writeFileSync(path.join(dir, '2027 c.md'), 'c');
    const found = discoverContent(dir, dir, path.join(dir, 'content/2026'), config);
    assert.deepEqual(
      found.map((f) => f.originalPath),
      ['2026 a.md', '2026 b.md'],
    );
    assert.equal(found[0].newPath, 'content/2026/2026 a.md');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildManifest, writeManifest, readManifest and verifyManifest round-trip', () => {
  const dir = tempWorkspace();
  try {
    fs.writeFileSync(path.join(dir, '2026 a.md'), 'alpha\r\n');
    fs.writeFileSync(path.join(dir, '2026 b.md'), 'beta\n');
    const config = makeConfig();
    const target = path.join(dir, 'content/2026');
    const manifestPath = path.join(dir, 'content-manifest.json');
    const manifest = buildManifest(dir, dir, target, config, new Date('2026-10-21T00:00:00.000Z'));
    assert.equal(manifest.count, 2);
    assert.equal(manifest.totalBytes, 12);
    assert.equal(manifest.generatedAt, '2026-10-21T00:00:00.000Z');
    writeManifest(manifestPath, manifest);
    assert.equal(readManifest(manifestPath).count, 2);
    // Pre-migration fallback verification succeeds against original paths.
    assert.equal(verifyManifest(dir, manifest).ok, true);

    const items = manifest.entries.map((e) => ({ ...e, action: 'planned' as const }));
    const result = executeMigration({ rootDir: dir, sourceRoot: dir, targetDir: target, config, entries: items });
    assert.equal(result.moved, 2);
    assert.equal(verifyManifest(dir, manifest).ok, true);
    // Idempotent second run detects already-migrated files.
    const second = executeMigration({ rootDir: dir, sourceRoot: dir, targetDir: target, config, entries: items });
    assert.equal(second.moved, 0);
    assert.equal(second.alreadyMigrated, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('executeMigration dry-run leaves files untouched and rejects tampering', () => {
  const dir = tempWorkspace();
  try {
    const source = path.join(dir, '2026 a.md');
    const target = path.join(dir, 'content/2026');
    fs.writeFileSync(source, 'unchanged');
    const config = makeConfig();
    const manifest = buildManifest(dir, dir, target, config);
    const items = manifest.entries.map((e) => ({ ...e, action: 'planned' as const }));
    const dry = executeMigration({ rootDir: dir, sourceRoot: dir, targetDir: target, config, entries: items, dryRun: true });
    assert.equal(dry.items[0].action, 'planned');
    assert.equal(fs.existsSync(source), true);
    assert.equal(verifyManifest(dir, manifest).ok, true);

    fs.writeFileSync(source, 'tampered');
    assert.throws(
      () => executeMigration({ rootDir: dir, sourceRoot: dir, targetDir: target, config, entries: items }),
      /changed since manifest/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyManifest reports checksum mismatch, duplicates and missing files', () => {
  const dir = tempWorkspace();
  try {
    const config = makeConfig();
    const target = path.join(dir, 'content/2026');
    fs.writeFileSync(path.join(dir, '2026 a.md'), 'alpha');
    fs.writeFileSync(path.join(dir, '2026 b.md'), 'beta');
    const manifest = buildManifest(dir, dir, target, config);
    const items = manifest.entries.map((e) => ({ ...e, action: 'planned' as const }));
    executeMigration({ rootDir: dir, sourceRoot: dir, targetDir: target, config, entries: items });
    fs.writeFileSync(path.join(target, '2026 a.md'), 'ALPHA');
    const result = verifyManifest(dir, manifest);
    assert.equal(result.ok, false);
    assert.equal(result.issues[0].kind, 'checksum-mismatch');

    const dup = { ...manifest, entries: [manifest.entries[0], { ...manifest.entries[0] }] };
    assert.equal(verifyManifest(dir, dup).issues.some((i) => i.kind === 'duplicate-target'), true);
    const missing = { ...manifest, entries: [{ ...manifest.entries[0], newPath: 'content/2026/missing.md' }] };
    assert.equal(verifyManifest(dir, missing).issues.some((i) => i.kind === 'missing-entry-file'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateManifest enforces entry integrity', () => {
  assert.throws(() => validateManifest({}), /version/);
  const config = makeConfig();
  assert.equal(validateManifest({ ...buildManifest(path.resolve('.'), path.resolve('.'), path.resolve('content/2026'), config) }).count, 411);
  assert.throws(
    () => validateManifest({
      version: 1, generatedAt: new Date().toISOString(), algorithm: 'sha256',
      sourceRoot: '.', targetDir: 'content/2026', entries: [{ originalPath: 'a', newPath: 'b', checksum: 'nope', size: 1 }],
    }),
    /invalid sha256/,
  );
});

test('CLI argument parsing rejects unknown commands and missing option values', () => {
  assert.equal(parseCliArgs(['plan', '--dry-run']).command, 'plan');
  assert.equal(parseCliArgs(['migrate', '--root', '/tmp', '--config', 'c.json']).configPath, 'c.json');
  assert.throws(() => parseCliArgs(['unknown']), CliArgError);
  assert.throws(() => parseCliArgs(['plan', '--root']), CliArgError);
  assert.throws(() => parseCliArgs(['plan', '--unexpected']), CliArgError);
  assert.match(usageText(), /--dry-run/);
  assert.equal(parseArgs(['help']).command, 'help');
});

test('runCli executes plan, migrate and verify against a temporary workspace', () => {
  const dir = tempWorkspace();
  try {
    fs.mkdirSync(path.join(dir, 'config'));
    fs.writeFileSync(path.join(dir, 'config/default.json'), JSON.stringify(makeConfig()));
    fs.writeFileSync(path.join(dir, '2026 sample.md'), 'sample bytes\n');
    assert.equal(runCli(['plan', '--root', dir]).code, 0);
    assert.equal(fs.existsSync(path.join(dir, 'content-manifest.json')), true);
    assert.equal(runCli(['verify', '--root', dir]).code, 0);
    assert.equal(runCli(['migrate', '--root', dir]).code, 0);
    assert.equal(fs.existsSync(path.join(dir, 'content/2026/2026 sample.md')), true);
    assert.equal(runCli(['verify', '--root', dir]).code, 0);
    assert.equal(runCli(['verify', '--root', dir, '--manifest', 'missing.json']).code, 1);
    assert.equal(runCli(['help']).code, 0);
    assert.equal(runCliCommand(['bogus']).code, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
