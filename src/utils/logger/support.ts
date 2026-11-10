/** Shared helpers for logger file sinks and execution identifiers. */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { ensureParentDir, tempPathFor } from '../fs/atomic.ts';

/** Generate a sortable, collision-resistant identifier for one batch run. */
export function createRunId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  return `run-${stamp}-${crypto.randomBytes(4).toString('hex')}`;
}

/** Validate an externally supplied run identifier to keep it path-safe. */
export function assertSafeRunId(runId: string): string {
  if (typeof runId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(runId)) {
    throw new Error(`Invalid run id: ${String(runId)}`);
  }
  return runId;
}

/** Append a single line to a log file via an atomic write of the accumulated content. */
