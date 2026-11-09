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
export function tempPathFor(target: string): string {
  return `${target}.tmp-${uniqueSuffix()}`;
}

/** Ensure the parent directory of a file exists. */
export function ensureParentDir(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/** Atomically replace a file by writing a sibling temp file and renaming it into place. */
export function atomicWriteFile(
  target: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
): AtomicWriteResult {
  const { recursive = true, backup = false, backupSuffix = '.bak', sync = true } = options;
  try {
    if (recursive) ensureParentDir(target);
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const tempPath = tempPathFor(target);
    let backupPath: string | undefined;

    try {
      const fd = fs.openSync(tempPath, 'wx');
      try {
        fs.writeFileSync(fd, bytes);
        if (sync) fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (backup && fs.existsSync(target)) {
        backupPath = `${target}${backupSuffix}`;
        fs.copyFileSync(target, backupPath);
        if (sync) syncFile(backupPath);
      }
      renameOverwrite(tempPath, target);
      if (sync) syncDirectory(path.dirname(target));
      return { target, tempPath, backupPath, bytes: bytes.byteLength };
    } catch (error) {
      removeIfExists(tempPath);
      throw error;
    }
  } catch (error) {
    throw new AtomicFsError(`Atomic write failed for ${target}: ${(error as Error).message}`, error);
  }
}
