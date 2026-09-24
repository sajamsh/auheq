#!/usr/bin/env node
/** Migration entry point: delegates to the layered CLI implementation. */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(projectRoot, 'src', 'cli', 'index.ts');
const args = process.argv.slice(2);

const result = spawnSync(process.execPath, [cliPath, ...args], {
  cwd: projectRoot,
  stdio: 'inherit',
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
