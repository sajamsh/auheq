/** Shared helpers for logger file sinks and execution identifiers. */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { ensureParentDir, tempPathFor } from '../fs/atomic.ts';

/** Generate a sortable, collision-resistant identifier for one batch run. */
export function createRunId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  return `run-${stamp}-${crypto.randomBytes(4).toString('hex')}`;
}
