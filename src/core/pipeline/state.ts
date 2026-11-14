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

