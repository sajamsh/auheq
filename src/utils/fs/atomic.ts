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

/** Replace `target` with `source` using an atomic rename, optionally backing up `target` first. */
export function atomicMoveFile(
  source: string,
  target: string,
  options: Pick<AtomicWriteOptions, 'backup' | 'backupSuffix' | 'sync' | 'recursive'> = {},
): { backupPath?: string } {
  const { backup = false, backupSuffix = '.bak', sync = true, recursive = true } = options;
  if (!fs.existsSync(source)) {
    throw new AtomicFsError(`Source file does not exist: ${source}`);
  }
  if (recursive) ensureParentDir(target);
  let backupPath: string | undefined;
  if (fs.existsSync(target)) {
    if (!backup) {
      throw new AtomicFsError(`Target already exists: ${target}`);
    }
    backupPath = `${target}${backupSuffix}`;
    fs.copyFileSync(target, backupPath);
    if (sync) syncFile(backupPath);
  }
  try {
    renameOverwrite(source, target);
    if (sync) syncDirectory(path.dirname(target));
    if (sync) syncDirectory(path.dirname(source));
    return { backupPath };
  } catch (error) {
    if (backupPath) {
      restoreBackup(backupPath, target);
    }
    throw new AtomicFsError(`Atomic move failed (${source} -> ${target}): ${(error as Error).message}`, error);
  }
}

/** Rename a file across platforms where `renameSync` fails when the destination exists. */
export function renameOverwrite(source: string, target: string): void {
  try {
    fs.renameSync(source, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EACCES') {
      throw error;
    }
    // Only remove the destination for the EEXIST case; EPERM may indicate a locked file.
    if (code !== 'EEXIST') throw error;
    fs.rmSync(target, { force: true });
    fs.renameSync(source, target);
  }
}

/** Restore a backup file to its original location, removing partial state first. */
export function restoreBackup(backupPath: string, target: string): void {
  if (!fs.existsSync(backupPath)) {
    throw new AtomicFsError(`Backup file not found: ${backupPath}`);
  }
  renameOverwrite(backupPath, target);
}

/** Remove a file if it exists, ignoring ENOENT. */
export function removeIfExists(filePath: string): void {
  try {
    fs.rmSync(filePath, { force: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** Remove leftover temporary files created by previous interrupted runs. */
export function cleanStaleTemps(directory: string, prefix = '.tmp-'): readonly string[] {
  if (!fs.existsSync(directory)) return [];
  const removed: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && (entry.name.includes('.tmp-') || entry.name.startsWith(prefix))) {
      const full = path.join(directory, entry.name);
      fs.rmSync(full, { force: true });
      removed.push(full);
    }
  }
  return removed;
}

function syncFile(filePath: string): void {
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function syncDirectory(directory: string): void {
  try {
    const fd = fs.openSync(directory, 'r');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Some filesystems (notably Windows) reject directory fsync; the rename itself is still atomic.
  }
}
