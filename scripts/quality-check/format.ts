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
