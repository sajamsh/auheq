/** Structured JSON-lines logging with run correlation and optional append-only sinks. */

import fs from 'node:fs';
import { appendAtomicLine, createRunId } from './support.ts';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export const LOG_LEVELS: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface LogRecord {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly runId: string;
  readonly event: string;
  readonly message?: string;
  readonly [field: string]: unknown;
}

