/** Orchestration of the modular filename parser into a standard metadata object. */

import { SOURCE_SEPARATOR, type FilenameMetadata } from '../metadata/types.ts';
import { splitExtension } from '../../utils/filename/extension.ts';
import { parseDatePrefix } from './date.ts';
import { parseDelimiter } from './delimiter.ts';
import { parseTopicPrefix } from './prefix.ts';
import { parseThemeAndSource } from './theme.ts';

export interface ParseMetadataOptions {
  /** Expected file extension, including the leading dot (e.g. `.md`). */
  readonly expectedExtension?: string;
  /** Expected year prefix (e.g. `2026`). When set, filenames with other dates are rejected. */
  readonly expectedDate?: string;
  /** Whether an editorial prefix (`date：prefix：theme`) is required. */
  readonly requirePrefix?: boolean;
  /** Whether a `--source` suffix is required. */
  readonly requireSource?: boolean;
}

export class MetadataParseError extends Error {
  readonly errors: readonly string[];

  constructor(errors: readonly string[]) {
    super(errors.join('; '));
    this.name = 'MetadataParseError';
    this.errors = errors;
  }
}

function emptyMetadata(filename: string, extension: string, errors: readonly string[]): FilenameMetadata {
  return {
    filename,
    stem: filename,
    date: null,
    topicPrefix: null,
    theme: '',
    source: null,
    extension,
    delimiter: null,
    valid: false,
    errors,
  };
}

/**
 * Parse a filename into its standard metadata fields.
 *
 * Accepted shapes:
 *   `2026：prefix：theme--source.md`
 *   `2026｜theme--source.md`
 *   `2026 theme--source.md`   (no delimiter / prefix)
 */
export function parseMetadata(filename: string, options: ParseMetadataOptions = {}): FilenameMetadata {
  if (typeof filename !== 'string' || filename.length === 0) {
    return emptyMetadata(typeof filename === 'string' ? filename : '', '', ['Filename must be a non-empty string']);
  }
  if (filename === '.' || filename === '..' || filename.includes('/') || filename.includes('\\') || filename.includes('\0')) {
    return emptyMetadata(filename, '', ['Filename must be a plain file name without path separators']);
  }

  const { stem, extension } = splitExtension(filename);
  const errors: string[] = [];

  if (options.expectedExtension && extension !== options.expectedExtension.toLowerCase()) {
    errors.push(`Expected extension ${options.expectedExtension}, got ${extension || '(none)'}`);
  }

  const dateParts = parseDatePrefix(stem);
  if (dateParts.date === null) {
    errors.push('Missing four-digit year prefix');
  } else if (options.expectedDate && dateParts.date !== options.expectedDate) {
    errors.push(`Expected year ${options.expectedDate}, got ${dateParts.date}`);
  }

  const afterDate = dateParts.rest.replace(/^\s+/, '');
  const delimiterCheck = parseDelimiter(afterDate);
  const prefixParts = parseTopicPrefix(afterDate);
  const body = delimiterCheck.delimiter ? prefixParts.rest : afterDate;
  const { theme, source } = parseThemeAndSource(body);

  if (delimiterCheck.delimiter === null && prefixParts.prefix !== null) {
    errors.push('Malformed delimiter before topic prefix');
  }
  if (options.requirePrefix && prefixParts.prefix === null) {
    errors.push('Missing topic prefix');
  }
  if (theme.length === 0) {
    errors.push('Missing theme');
  }
  if (options.requireSource && source === null) {
    errors.push('Missing source');
  }
  if (body.includes(SOURCE_SEPARATOR) && source === null) {
    errors.push('Empty source after separator');
  }

  return {
    filename,
    stem,
    date: dateParts.date,
    topicPrefix: prefixParts.prefix,
    theme,
    source,
    extension,
    delimiter: prefixParts.delimiter,
    valid: errors.length === 0,
    errors,
  };
}

/** Strict variant of `parseMetadata` that throws `MetadataParseError` on invalid filenames. */
export function parseMetadataStrict(filename: string, options: ParseMetadataOptions = {}): FilenameMetadata {
  const result = parseMetadata(filename, options);
  if (!result.valid) {
    throw new MetadataParseError(result.errors);
  }
  return result;
}
