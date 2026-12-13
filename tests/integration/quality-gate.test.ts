/** Quality gate check integration tests against real and synthetic workspaces. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkFormatting, checkStaticRules, formatReportLines } from '../../scripts/quality-check/format.ts';
import { checkLinks, checkManifestConsistency, formatLinkReport, formatManifestReport } from '../../scripts/quality-check/consistency.ts';
import { runQualityGate } from '../../scripts/quality-check/index.ts';
import { buildManifest, writeManifest } from '../../src/core/index.ts';
import { validateConfig } from '../../src/core/config.ts';

const rootDir = path.resolve(__dirname, '../..');

function tempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'auheq-gate-'));
}

test('format and static checks pass on the published codebase', () => {
  const format = checkFormatting({ rootDir });
  assert.equal(format.ok, true, formatReportLines('Format', format).join('\n'));
  const statics = checkStaticRules({ rootDir });
  assert.equal(statics.ok, true, formatReportLines('Static', statics).join('\n'));
  assert.ok(format.checkedFiles >= 40);
});

test('format and static checks detect injected defects', () => {
  const dir = tempWorkspace();
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src/bad.ts'), 'const a = 1; \nconsole.log(a);\ndebugger;\n');
    const format = checkFormatting({ rootDir: dir, directories: ['src'], files: [] });
    assert.equal(format.ok, false);
    assert.ok(format.issues.some((i) => i.rule === 'trailing-whitespace'));
    assert.ok(format.issues.some((i) => i.rule === 'final-newline'));
    const statics = checkStaticRules({ rootDir: dir, directories: ['src'], files: [] });
    assert.equal(statics.ok, false);
    assert.ok(statics.issues.some((i) => i.rule === 'no-console-log'));
    assert.ok(statics.issues.some((i) => i.rule === 'no-debugger'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkLinks validates real docs and rejects broken or escaping links', () => {
  const real = checkLinks({ rootDir });
  assert.equal(real.ok, true, formatLinkReport(real).join('\n'));
  assert.ok(real.checkedLinks > 0);

  const dir = tempWorkspace();
  try {
    fs.writeFileSync(path.join(dir, 'README.md'), '# Test\n[ok](docs/a.md) [bad](docs/missing.md) [escape](../../outside.md) [ext](https://example.com)\n');
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs/a.md'), '# A\n');
    const report = checkLinks({ rootDir: dir, docs: ['README.md'] });
    assert.equal(report.ok, false);
    assert.deepEqual(report.issues.map((i) => i.kind), ['broken-relative-link', 'broken-relative-link']);
    assert.equal(report.checkedLinks, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('manifest consistency passes on the published baseline and detects drift', () => {
  const published = checkManifestConsistency({ rootDir });
  assert.equal(published.ok, true, formatManifestReport(published).join('\n'));
  assert.equal(published.fresh, true);
  assert.equal(published.manifest.count, 411);

  const dir = tempWorkspace();
  try {
    fs.mkdirSync(path.join(dir, 'config'));
    const config = validateConfig({
      name: 'test', version: '1.0.0',
      content: { sourceRoot: '.', targetDir: 'content/2026', yearPrefix: '2026', extension: '.md', recursive: false },
      manifest: { path: 'content-manifest.json', version: 1, algorithm: 'sha256' },
    });
    fs.writeFileSync(path.join(dir, 'config/default.json'), JSON.stringify(config));
    fs.writeFileSync(path.join(dir, '2026 a.md'), 'alpha');
    const target = path.join(dir, 'content/2026');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, '2026 a.md'), 'alpha');
    const manifest = buildManifest(dir, dir, target, config);
    writeManifest(path.join(dir, 'content-manifest.json'), manifest);
    assert.equal(checkManifestConsistency({ rootDir: dir }).ok, true);

    fs.writeFileSync(path.join(target, '2026 a.md'), 'tampered');
    const drifted = checkManifestConsistency({ rootDir: dir });
    assert.equal(drifted.ok, false);
    assert.equal(drifted.fresh, false);
    assert.ok(drifted.issues.some((i) => i.kind === 'checksum-mismatch'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runQualityGate aggregates all four checks', () => {
  const gate = runQualityGate({ rootDir });
  assert.equal(gate.ok, true, gate.lines.join('\n'));
  assert.deepEqual(gate.checks, ['format', 'static', 'links', 'manifest']);
  assert.ok(gate.lines.some((line) => line.startsWith('Quality gate: PASS')));

  const dir = tempWorkspace();
  try {
    fs.mkdirSync(path.join(dir, 'config'));
    fs.writeFileSync(path.join(dir, 'config/default.json'), '{invalid json}');
    const failing = runQualityGate({ rootDir: dir });
    assert.equal(failing.ok, false);
    assert.ok(failing.lines.some((line) => line.startsWith('Quality gate: FAIL')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
