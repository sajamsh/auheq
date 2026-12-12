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
