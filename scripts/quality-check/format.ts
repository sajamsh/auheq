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

/** Detect trailing whitespace, tabs, missing final newline, CRLF and duplicate blank lines. */
export function checkFormatting(options: FormatCheckOptions): FormatReport {
  const directories = options.directories ?? DEFAULT_DIRECTORIES;
  const files = options.files ?? DEFAULT_FILES;
  const relativeFiles = collectFiles(options.rootDir, directories, files);
  const issues: FormatIssue[] = [];

  for (const rel of relativeFiles) {
    const raw = fs.readFileSync(path.resolve(options.rootDir, rel), 'utf8');
    if (raw.includes('\r\n')) {
      issues.push({ file: rel, line: 1, severity: 'error', rule: 'crlf', message: '使用 LF 换行，不应包含 CRLF' });
    }
    if (raw.length === 0) {
      issues.push({ file: rel, line: 1, severity: 'error', rule: 'empty-file', message: '文件不应为空' });
    } else if (!raw.endsWith('\n')) {
      issues.push({ file: rel, line: raw.split('\n').length, severity: 'error', rule: 'final-newline', message: '文件末尾缺少换行符' });
    }
    if (raw.includes('\0')) {
      issues.push({ file: rel, line: 1, severity: 'error', rule: 'nul-byte', message: '文本文件不应包含 NUL 字节' });
    }
    const lines = raw.split('\n');
    let blankRun = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\r$/, '');
      const lineNo = i + 1;
      if (/[ \t]+$/.test(line)) {
        issues.push({ file: rel, line: lineNo, severity: 'error', rule: 'trailing-whitespace', message: '行尾不应包含空白字符' });
      }
      if (line.includes('\t') && rel.endsWith('.json')) {
        issues.push({ file: rel, line: lineNo, severity: 'error', rule: 'no-tabs', message: 'JSON 文件应使用空格缩进' });
      }
      if (line.trim().length === 0) {
        blankRun++;
        if (blankRun > 2) {
          issues.push({ file: rel, line: lineNo, severity: 'warning', rule: 'blank-lines', message: '连续空行不应超过 2 行' });
        }
      } else {
        blankRun = 0;
      }
    }
  }
  return { ok: issues.every((i) => i.severity !== 'error'), checkedFiles: relativeFiles.length, issues };
}
