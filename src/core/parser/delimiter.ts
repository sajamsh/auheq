/** Delimiter detection between the date/prefix and the topic. */

import type { MetadataDelimiter } from '../metadata/types.ts';

export interface DelimiterParts {
  readonly delimiter: MetadataDelimiter | null;
  /** Text following the delimiter (or the original input if none was found). */
  readonly rest: string;
}

const DELIMITER_PATTERN = /^([：｜])\s*/;

/** Consume a single leading CJK delimiter and optional whitespace. */
