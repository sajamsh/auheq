/** Persistent idempotency state and rollback journal for batch pipeline runs. */

import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFile, removeIfExists } from '../../utils/fs/atomic.ts';
import { assertSafeRunId, createRunId } from '../../utils/logger/support.ts';
import { hashBytes, hashFile } from '../checksum.ts';
import type { ContentManifest } from '../types.ts';

export const STATE_VERSION = 1;
export const STATE_FILENAME = '.auheq-state.json';

export type PipelineCommand = 'plan' | 'migrate' | 'organize' | 'index' | 'verify';
export type RunStatus = 'started' | 'completed' | 'failed' | 'rolled_back';

export interface JournalEntry {
  readonly originalPath: string;
  readonly newPath: string;
  /** True when `originalPath` was copied to a backup before being moved. */
  readonly backedUp: boolean;
  readonly backupPath?: string;
  readonly checksum: string;
  readonly size: number;
}

export interface RunState {
  readonly version: number;
  readonly runId: string;
  readonly command: PipelineCommand;
  readonly status: RunStatus;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly manifestChecksum?: string;
  readonly entries: readonly JournalEntry[];
  readonly error?: string;
  readonly rolledBackAt?: string;
}

export interface StateStore {
  readonly filePath: string;
  readonly runId: string;
  read(): RunState | null;
  start(manifestChecksum?: string): RunState;
  append(entry: JournalEntry): RunState;
  finish(status: 'completed' | 'failed', error?: string): RunState;
  markRolledBack(): RunState;
  clear(): void;
}

export function statePathFor(rootDir: string): string {
  return path.join(rootDir, STATE_FILENAME);
}

export function validateRunState(input: unknown): RunState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Pipeline state must be a JSON object');
  }
  const s = input as Record<string, unknown>;
  if (s.version !== STATE_VERSION) {
    throw new Error(`Unsupported pipeline state version: ${String(s.version)}`);
  }
  if (typeof s.runId !== 'string') {
    throw new Error('Pipeline state is missing runId');
  }
  assertSafeRunId(s.runId);
  if (!['plan', 'migrate', 'organize', 'index', 'verify'].includes(String(s.command))) {
    throw new Error(`Invalid pipeline state command: ${String(s.command)}`);
  }
  if (!['started', 'completed', 'failed', 'rolled_back'].includes(String(s.status))) {
    throw new Error(`Invalid pipeline state status: ${String(s.status)}`);
  }
  if (typeof s.startedAt !== 'string' || typeof s.updatedAt !== 'string') {
    throw new Error('Pipeline state is missing timestamps');
  }
  if (!Array.isArray(s.entries)) {
    throw new Error('Pipeline state entries must be an array');
  }
  const entries: JournalEntry[] = s.entries.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Pipeline state entry #${index} must be an object`);
    }
    const e = item as Record<string, unknown>;
    if (typeof e.originalPath !== 'string' || typeof e.newPath !== 'string' || typeof e.checksum !== 'string') {
      throw new Error(`Pipeline state entry #${index} is missing path or checksum`);
    }
    if (typeof e.size !== 'number' || !Number.isInteger(e.size) || e.size < 0) {
      throw new Error(`Pipeline state entry #${index} has an invalid size`);
    }
    return {
      originalPath: e.originalPath,
      newPath: e.newPath,
      backedUp: e.backedUp === true,
      ...(typeof e.backupPath === 'string' ? { backupPath: e.backupPath } : {}),
      checksum: e.checksum,
      size: e.size,
    };
  });
  return {
    version: STATE_VERSION,
    runId: s.runId,
    command: s.command as PipelineCommand,
    status: s.status as RunStatus,
    startedAt: s.startedAt,
    updatedAt: s.updatedAt,
    ...(typeof s.manifestChecksum === 'string' ? { manifestChecksum: s.manifestChecksum } : {}),
    entries,
    ...(typeof s.error === 'string' ? { error: s.error } : {}),
    ...(typeof s.rolledBackAt === 'string' ? { rolledBackAt: s.rolledBackAt } : {}),
  };
}

/** Read the current state file; returns null when absent, throws on corrupt state. */
export function readRunState(rootDir: string): RunState | null {
  const filePath = statePathFor(rootDir);
  if (!fs.existsSync(filePath)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid pipeline state JSON: ${(error as Error).message}`);
  }
  return validateRunState(parsed);
}

/** Compute a stable digest identifying the manifest content for idempotency comparisons. */
export function fingerprintManifest(manifest: ContentManifest): string {
  return hashBytes(Buffer.from(JSON.stringify({
    algorithm: manifest.algorithm,
    sourceRoot: manifest.sourceRoot,
    targetDir: manifest.targetDir,
    entries: manifest.entries.map((e) => [e.originalPath, e.newPath, e.checksum, e.size]),
  }), 'utf8'));
}

/** Create a state store backed by an atomically updated JSON file. */
export function createStateStore(
  rootDir: string,
  command: PipelineCommand,
  options: { readonly runId?: string; readonly manifestChecksum?: string } = {},
): StateStore {
  const filePath = statePathFor(rootDir);
  const runId = assertSafeRunId(options.runId ?? createRunId());
  let current: RunState = {
    version: STATE_VERSION,
    runId,
    command,
    status: 'started',
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...(options.manifestChecksum ? { manifestChecksum: options.manifestChecksum } : {}),
    entries: [],
  };

  const write = (state: RunState): RunState => {
    atomicWriteFile(filePath, `${JSON.stringify(state, null, 2)}\n`, { backup: true });
    current = state;
    return state;
  };

  return {
    filePath,
    runId,
    read: () => (fs.existsSync(filePath) ? validateRunState(JSON.parse(fs.readFileSync(filePath, 'utf8'))) : null),
    start: (manifestChecksum) => write({
      ...current,
      manifestChecksum: manifestChecksum ?? current.manifestChecksum,
      status: 'started',
      updatedAt: new Date().toISOString(),
    }),
    append: (entry) => write({
      ...current,
      entries: [...current.entries, entry],
      updatedAt: new Date().toISOString(),
    }),
    finish: (status, error) => write({
      ...current,
      status,
      updatedAt: new Date().toISOString(),
      ...(error ? { error } : {}),
    }),
    markRolledBack: () => write({
      ...current,
      status: 'rolled_back',
      rolledBackAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    clear: () => removeIfExists(filePath),
  };
}
