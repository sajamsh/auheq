/** Transactional pipeline for migration, organization and index writing. */

import fs from 'node:fs';
import path from 'node:path';
import { hashBytes as requireHashBytes } from '../checksum.ts';
import { hashFile } from '../checksum.ts';
import { buildManifest, writeManifest } from '../manifest.ts';
import { buildIndex, type BuildIndexOptions, type IndexedSource } from '../indexer/index.ts';
import { buildOrganizePlan, type OrganizeOptions, type OrganizePlan } from '../organizer/index.ts';
import { resolveWithin } from '../paths.ts';
import type { ContentConfig, ContentManifest, ContentIndex, MigrationResult } from '../types.ts';
import { atomicMoveFile, atomicWriteFile, ensureParentDir, removeIfExists } from '../../utils/fs/atomic.ts';
import { assertSafeRunId, createRunId } from '../../utils/logger/support.ts';
import { createLogger, type Logger, type LogLevel } from '../../utils/logger/index.ts';
import {
  createStateStore,
  fingerprintManifest,
  readRunState,
  type JournalEntry,
  type PipelineCommand,
  type RunState,
} from './state.ts';

export * from './state.ts';

export const LOG_FILENAME = '.auheq-run.jsonl';
export const DEFAULT_BACKUP_SUFFIX = '.bak';

export interface PipelineOptions {
  readonly rootDir: string;
  readonly config: ContentConfig;
  readonly sourceRoot: string;
  readonly targetDir: string;
  readonly manifestPath: string;
  /** Reuse a specific run id; useful for retries and CLI correlation. */
  readonly runId?: string;
  /** Re-run even when a completed state with the same manifest fingerprint exists. */
  readonly force?: boolean;
  /** Log file path relative to root (default: `.auheq-run.jsonl`). */
  readonly logPath?: string;
  readonly logLevel?: LogLevel;
  /** Override the state store factory (mainly for tests). */
  readonly stateStore?: ReturnType<typeof createStateStore>;
  readonly logger?: Logger;
}

export interface PipelineResult<T> {
  readonly runId: string;
  readonly status: 'completed' | 'skipped' | 'rolled_back';
  readonly idempotentHit: boolean;
  readonly value?: T;
  readonly state: RunState | null;
  readonly logs: readonly string[];
}

export class PipelineError extends Error {
  constructor(message: string, readonly readonly cause?: unknown) {
    super(message);
    this.name = 'PipelineError';
  }
}

