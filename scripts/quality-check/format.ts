/** Static formatting and sanity checks over project source files (zero dependencies). */

import fs from 'node:fs';
import path from 'node:path';
import { toPosixRelative } from '../../src/core/paths.ts';

export type CheckSeverity = 'error' | 'warning';

export interface FormatIssue {
  readonly file: string;
  readonly line: number;
  readonly severity: CheckSeverity;
  readonly rule: string;
  readonly message: string;
}

export interface FormatReport {
  readonly ok: boolean;
  readonly checkedFiles: number;
  readonly issues: readonly FormatIssue[];
}

export interface FormatCheckOptions {
  /** Workspace root directory. */
  readonly rootDir: string;
  /** Directories to scan for source files (relative POSIX paths). */
  readonly directories?: readonly string[];
  /** Individual root-level files to check in addition to directories. */
  readonly files?: readonly string[];
}

const DEFAULT_DIRECTORIES = ['src', 'tests', 'scripts', 'config'] as const;
const DEFAULT_FILES = ['README.md', 'CHANGELOG.md'] as const;
const TEXT_EXTENSIONS = new Set(['.ts', '.mjs', '.js', '.json', '.md']);

function collectFiles(rootDir: string, directories: readonly string[], files: readonly string[]): string[] {
  const result: string[] = [];
  const push = (abs: string): void => {
    const rel = toPosixRelative(rootDir, abs);
    if (TEXT_EXTENSIONS.has(path.extname(rel))) result.push(rel);
  };
  for (const relFile of files) {
    const abs = path.resolve(rootDir, relFile);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) push(abs);
  }
  const walk = (abs: string): void => {
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const child = path.join(abs, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) push(child);
    }
  };
  for (const dir of directories) walk(path.resolve(rootDir, dir));
  return result.sort();
}
