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

/** Execute a manifest-based migration with atomic moves, backups, rollback and structured logs. */
export function runTransactionalMigration(options: PipelineOptions): PipelineResult<MigrationResult> {
  const { rootDir, sourceRoot, targetDir, config, manifestPath } = options;
  const runId = options.runId ? assertSafeRunId(options.runId) : createRunId();
  const { logger, lines } = createPipelineLogger(options, runId);
  const manifest = buildManifest(rootDir, sourceRoot, targetDir, config);
  const fingerprint = fingerprintManifest(manifest);

  if (!options.force) {
    const previous = hasCompletedRun(options, manifest, 'migrate');
    if (previous) {
      logger.info('migrate.idempotent_skip', { runId: previous.runId, count: manifest.count });
      return { runId, status: 'skipped', idempotentHit: true, state: previous, logs: lines };
    }
  }

  const store = options.stateStore ?? createStateStore(rootDir, 'migrate', { runId, manifestChecksum: fingerprint });
  store.start(fingerprint);
  const expected = new Map(manifest.entries.map((entry) => [entry.originalPath, entry]));
  const results: MigrationResult['items'] = [];
  let moved = 0;
  let alreadyMigrated = 0;

  try {
    ensureParentDir(targetDir);
    const algorithm = config.manifest.algorithm;
    for (const entry of manifest.entries) {
      const sourceAbs = resolveWithin(rootDir, entry.originalPath);
      const targetAbs = resolveWithin(rootDir, entry.newPath);

      if (!fs.existsSync(sourceAbs)) {
        if (fs.existsSync(targetAbs)) {
          if (hashFile(targetAbs, algorithm) !== entry.checksum) {
            throw new PipelineError(`Already-migrated file checksum differs: ${entry.newPath}`);
          }
          alreadyMigrated++;
          results.push({ ...entry, action: 'already-migrated' });
          logger.info('migrate.already_migrated', { originalPath: entry.originalPath, newPath: entry.newPath });
          continue;
        }
        throw new PipelineError(`Source file missing: ${entry.originalPath}`);
      }
      if (fs.existsSync(targetAbs)) {
        throw new PipelineError(`Target file already exists, refusing to overwrite: ${entry.newPath}`);
      }
      if (hashFile(sourceAbs, algorithm) !== entry.checksum) {
        throw new PipelineError(`Source file changed since manifest generation: ${entry.originalPath}`);
      }

      // Backup the source bytes before moving, so a failed move can be reversed without data loss.
      const backupPath = `${sourceAbs}${DEFAULT_BACKUP_SUFFIX}`;
      let backedUp = false;
      if (fs.existsSync(backupPath)) removeIfExists(backupPath);
      fs.copyFileSync(sourceAbs, backupPath);
      backedUp = true;

      const journalEntry: JournalEntry = {
        originalPath: entry.originalPath,
        newPath: entry.newPath,
        backedUp,
        backupPath: path.relative(rootDir, backupPath).split(path.sep).join('/'),
        checksum: entry.checksum,
        size: entry.size,
      };
      store.append(journalEntry);
      try {
        atomicMoveFile(sourceAbs, targetAbs, { backup: false });
        removeIfExists(backupPath);
        moved++;
        results.push({ ...entry, action: 'moved' });
        logger.info('migrate.moved', {
          originalPath: entry.originalPath,
          newPath: entry.newPath,
          checksum: entry.checksum,
          size: entry.size,
        });
      } catch (error) {
        logger.error('migrate.move_failed', { originalPath: entry.originalPath, error: (error as Error).message });
        throw error;
      }
    }

    // Write the manifest atomically with a backup of the previous version.
    writeManifest(manifestPath, manifest, { backup: true });
    logger.info('manifest.written', { manifestPath: path.relative(rootDir, manifestPath), count: manifest.count });

    const finalState = store.finish('completed');
    logger.info('migrate.completed', { runId, moved, alreadyMigrated, total: manifest.count });
    return { runId, status: 'completed', idempotentHit: false, value: { items: results, dryRun: false, moved, alreadyMigrated }, state: finalState, logs: lines };
  } catch (error) {
    const message = (error as Error).message;
    logger.error('migrate.failed', { error: message, moved, alreadyMigrated });
    const state = store.finish('failed', message);
    const rollback = rollbackJournal(rootDir, state, logger);
    // Rebuild the manifest from the restored filesystem so it never lists rolled-back moves.
    try {
      const restored = buildManifest(rootDir, sourceRoot, targetDir, config);
      writeManifest(manifestPath, restored, { backup: true });
      logger.info('manifest.reconciled', { count: restored.count });
    } catch (reconcileError) {
      logger.error('manifest.reconcile_failed', { error: (reconcileError as Error).message });
    }
    store.markRolledBack();
    logger.warn('migrate.rolled_back', { reverted: rollback.reverted, failures: rollback.failed.length });
    return {
      runId,
      status: 'rolled_back',
      idempotentHit: false,
      state: readRunState(rootDir),
      logs: lines,
    };
  }
}

/** Atomically write an index artifact with a correlated run id, backup and idempotency guard. */
export function writeTransactionalIndex(
  options: PipelineOptions,
  sources: readonly IndexedSource[],
  indexOptions: BuildIndexOptions = {},
  outputPath?: string,
): PipelineResult<ContentIndex> {
  const runId = options.runId ? assertSafeRunId(options.runId) : createRunId();
  const { logger, lines } = createPipelineLogger(options, runId);
  const index = buildIndex(sources, indexOptions);
  const destination = outputPath ?? path.join(options.rootDir, 'content-index.json');
  const fingerprint = fingerprintManifest(buildManifest(options.rootDir, options.sourceRoot, options.targetDir, options.config));

  if (!options.force) {
    const previous = readRunState(options.rootDir);
    if (previous && previous.status === 'completed' && previous.command === 'index'
      && previous.manifestChecksum === fingerprint && fs.existsSync(destination)) {
      logger.info('index.idempotent_skip', { runId: previous.runId, count: index.count });
      return { runId, status: 'skipped', idempotentHit: true, state: previous, logs: lines };
    }
  }

  const store = options.stateStore
    ? options.stateStore
    : createStateStore(options.rootDir, 'index', { runId, manifestChecksum: fingerprint });
  store.start(fingerprint);
  const backupPath = fs.existsSync(destination) ? `${destination}${DEFAULT_BACKUP_SUFFIX}` : undefined;
  try {
    atomicWriteFile(destination, `${JSON.stringify(index, null, 2)}\n`, { backup: true });
    store.finish('completed');
    logger.info('index.written', { destination, count: index.count, backupCreated: Boolean(backupPath) });
    return { runId, status: 'completed', idempotentHit: false, value: index, state: store.read(), logs: lines };
  } catch (error) {
    const message = (error as Error).message;
    logger.error('index.failed', { error: message });
    store.finish('failed', message);
    store.markRolledBack();
    if (backupPath && fs.existsSync(backupPath) && !fs.existsSync(destination)) {
      atomicMoveFile(backupPath, destination, { backup: false });
      logger.warn('index.restored_backup', { destination });
    }
    return { runId, status: 'rolled_back', idempotentHit: false, state: store.read(), logs: lines };
  }
}

/** Atomically write an organization plan with a run id and backup of any prior plan. */
export function writeTransactionalOrganizePlan(
  options: PipelineOptions,
  sources: readonly IndexedSource[],
  organizeOptions: OrganizeOptions = {},
  outputPath?: string,
): PipelineResult<OrganizePlan> {
  const runId = options.runId ? assertSafeRunId(options.runId) : createRunId();
  const { logger, lines } = createPipelineLogger(options, runId);
  const plan = buildOrganizePlan(sources, organizeOptions);
  const destination = outputPath ?? path.join(options.rootDir, 'organize-plan.json');
  const fingerprint = fingerprintManifest(buildManifest(options.rootDir, options.sourceRoot, options.targetDir, options.config));

  if (!options.force) {
    const previous = readRunState(options.rootDir);
    if (previous && previous.status === 'completed' && previous.command === 'organize'
      && previous.manifestChecksum === fingerprint && fs.existsSync(destination)) {
      logger.info('organize.idempotent_skip', { runId: previous.runId, total: plan.total });
      return { runId, status: 'skipped', idempotentHit: true, state: previous, logs: lines };
    }
  }

  const store = options.stateStore
    ? options.stateStore
    : createStateStore(options.rootDir, 'organize', { runId, manifestChecksum: fingerprint });
  store.start(fingerprint);
  try {
    atomicWriteFile(destination, `${JSON.stringify(plan, null, 2)}\n`, { backup: true });
    store.finish('completed');
    logger.info('organize.written', { destination, total: plan.total, conflicts: plan.summary.conflict });
    return { runId, status: 'completed', idempotentHit: false, value: plan, state: store.read(), logs: lines };
  } catch (error) {
    const message = (error as Error).message;
    logger.error('organize.failed', { error: message });
    store.finish('failed', message);
    store.markRolledBack();
    return { runId, status: 'rolled_back', idempotentHit: false, state: store.read(), logs: lines };
  }
}

/** Read the most recent completed/started run state for display or recovery. */
export function inspectLastRun(rootDir: string): RunState | null {
  return readRunState(rootDir);
}

export { expected };
