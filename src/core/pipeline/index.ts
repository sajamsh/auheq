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

function createPipelineLogger(options: PipelineOptions, runId: string): { logger: Logger; lines: string[] } {
  if (options.logger) return { logger: options.logger, lines: [] };
  const lines: string[] = [];
  const filePath = options.logPath ? resolveWithin(options.rootDir, options.logPath) : undefined;
  const logger = createLogger({
    runId,
    level: options.logLevel ?? 'info',
    filePath,
    sink: (line) => {
      lines.push(line);
      if (filePath) {
        try {
          const fsMod = requireFs();
          fsMod.appendFileSync(filePath, `${line}\n`, 'utf8');
        } catch {
          // The atomic file sink already wrote the record; avoid double failure in the memory sink.
        }
      }
    },
  });
  return { logger, lines };
}

import fs as fsModule from 'node:fs';
function requireFs(): typeof fsModule {
  return fsModule;
}

/** Build a pipeline context with a correlated logger, without touching files. */
export function createPipelineContext(options: PipelineOptions): { logger: Logger; runId: string } {
  const runId = options.runId ? assertSafeRunId(options.runId) : createRunId();
  return { logger: createLogger({ runId, level: options.logLevel ?? 'info' }), runId };
}

/** Check whether a completed run for the same manifest fingerprint can be safely skipped. */
export function hasCompletedRun(
  options: PipelineOptions,
  manifest: ContentManifest,
  command: PipelineCommand,
): RunState | null {
  const state = readRunState(options.rootDir);
  if (!state || state.status !== 'completed' || state.command !== command) return null;
  if (state.manifestChecksum !== fingerprintManifest(manifest)) return null;
  return state;
}

/** Revert every completed file move recorded in a run state, restoring backups when present. */
export function rollbackJournal(
  rootDir: string,
  state: RunState,
  logger: Logger,
): { reverted: number; failed: readonly string[] } {
  const failed: string[] = [];
  let reverted = 0;
  const entries = state.entries.slice().reverse();
  for (const entry of entries) {
    const targetAbs = resolveWithin(rootDir, entry.newPath);
    const sourceAbs = resolveWithin(rootDir, entry.originalPath);
    try {
      if (!fs.existsSync(targetAbs)) {
        logger.warn('rollback.skip', { originalPath: entry.originalPath, newPath: entry.newPath }, 'Migrated file missing');
        continue;
      }
      const actual = hashFile(targetAbs);
      if (actual !== entry.checksum) {
        failed.push(`${entry.newPath}: checksum changed after move`);
        logger.error('rollback.checksum_mismatch', { newPath: entry.newPath }, 'Refusing to roll back altered file');
        continue;
      }
      if (fs.existsSync(sourceAbs)) {
        failed.push(`${entry.originalPath}: source already exists`);
        logger.error('rollback.source_exists', { originalPath: entry.originalPath }, 'Cannot restore over existing source');
        continue;
      }
      atomicMoveFile(targetAbs, sourceAbs, { backup: false });
      if (entry.backedUp && entry.backupPath) {
        const backupAbs = resolveWithin(rootDir, entry.backupPath);
        if (fs.existsSync(backupAbs)) removeIfExists(backupAbs);
      }
      reverted++;
      logger.info('rollback.entry', { originalPath: entry.originalPath, newPath: entry.newPath });
    } catch (error) {
      failed.push(`${entry.newPath}: ${(error as Error).message}`);
      logger.error('rollback.entry_failed', { newPath: entry.newPath, error: (error as Error).message });
    }
  }
  return { reverted, failed };
}
