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

