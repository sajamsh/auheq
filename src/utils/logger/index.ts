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

export interface LoggerOptions {
  readonly runId?: string;
  readonly level?: LogLevel;
  /** Optional file path receiving newline-delimited JSON records. */
  readonly filePath?: string;
  /** Optional custom sink (defaults to writing to filePath when provided). */
  readonly sink?: (line: string, record: LogRecord) => void;
  /** Shared context merged into every record emitted by this logger. */
  readonly context?: Readonly<Record<string, unknown>>;
}

export interface Logger {
  readonly runId: string;
  readonly level: LogLevel;
  log(level: LogLevel, event: string, fields?: Record<string, unknown>, message?: string): LogRecord;
  debug(event: string, fields?: Record<string, unknown>, message?: string): LogRecord;
  info(event: string, fields?: Record<string, unknown>, message?: string): LogRecord;
  warn(event: string, fields?: Record<string, unknown>, message?: string): LogRecord;
  error(event: string, fields?: Record<string, unknown>, message?: string): LogRecord;
  child(context: Record<string, unknown>): Logger;
}

/** Redact obviously sensitive keys before serializing a log record. */
const REDACTED_KEYS = /^(password|secret|token|authorization|api[-_]?key|credential)s?$/i;

export function sanitizeFields(fields: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (REDACTED_KEYS.test(key) || value === undefined) continue;
    result[key] = value instanceof Error
      ? { name: value.name, message: value.message, stack: value.stack }
      : value;
  }
  return result;
}

export function serializeRecord(record: LogRecord): string {
  return JSON.stringify(record);
}

export function parseLogLine(line: string): LogRecord {
  const parsed: unknown = JSON.parse(line);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Log line must be a JSON object');
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.runId !== 'string' || typeof obj.event !== 'string' || typeof obj.timestamp !== 'string') {
    throw new Error('Log line is missing runId, event or timestamp');
  }
  if (!['debug', 'info', 'warn', 'error'].includes(String(obj.level))) {
    throw new Error(`Invalid log level: ${String(obj.level)}`);
  }
  return obj as unknown as LogRecord;
}

/** Read and parse a JSON-lines log file, skipping blank lines. */
export function readLogFile(filePath: string): LogRecord[] {
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map(parseLogLine);
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const runId = options.runId ?? createRunId();
  const level = options.level ?? 'info';
  const context = sanitizeFields(options.context ?? {});
  const sink = options.sink ?? (options.filePath
    ? (line: string) => appendAtomicLine(options.filePath as string, line)
    : undefined);

  function emit(
    logLevel: LogLevel,
    event: string,
    fields: Record<string, unknown> = {},
    message?: string,
    extraContext: Record<string, unknown> = {},
  ): LogRecord {
    const safeFields = sanitizeFields({ ...extraContext, ...fields });
    const record: LogRecord = {
      timestamp: new Date().toISOString(),
      level: logLevel,
      runId,
      event,
      ...safeFields,
      ...(message ? { message } : {}),
    };
    if (LOG_LEVELS[logLevel] >= LOG_LEVELS[level] && sink) {
      sink(serializeRecord(record), record);
    }
    return record;
  }

  return {
    runId,
    level,
    log: (lvl, event, fields, message) => emit(lvl, event, fields, message, context),
    debug: (event, fields, message) => emit('debug', event, fields, message, context),
    info: (event, fields, message) => emit('info', event, fields, message, context),
    warn: (event, fields, message) => emit('warn', event, fields, message, context),
    error: (event, fields, message) => emit('error', event, fields, message, context),
    child: (childContext) => createLogger({
      runId,
      level,
      filePath: options.filePath,
      sink,
      context: { ...context, ...sanitizeFields(childContext) },
    }),
  };
}
