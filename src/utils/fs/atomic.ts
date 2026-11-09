/** Atomic file writes, backups and reversible file operations. */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AtomicWriteOptions {
  /** Create parent directories when missing (default: true). */
  readonly recursive?: boolean;
  /** Keep a backup of the replaced target at `<target>.bak` (default: false). */
  readonly backup?: boolean;
  /** Explicit suffix for the backup file (default: `.bak`). */
  readonly backupSuffix?: string;
  /** fsync the temporary file before renaming (default: true). */
  readonly sync?: boolean;
}

export interface AtomicWriteResult {
  readonly target: string;
  readonly tempPath: string;
  readonly backupPath?: string;
  readonly bytes: number;
}

export class AtomicFsError extends Error {
  constructor(message: string, readonly readonly cause?: unknown) {
    super(message);
    this.name = 'AtomicFsError';
  }
}

function uniqueSuffix(): string {
  return `${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

/** Build a sibling temporary path that will not collide with concurrent writers. */
