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
