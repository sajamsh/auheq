/** Standard metadata model produced from content filenames. */

/** Recognized filename delimiters. */
export type MetadataDelimiter = '：' | '｜';

export interface FilenameMetadata {
  /** Original filename, including extension. */
  readonly filename: string;
  /** Filename without its extension. */
  readonly stem: string;
  /** Four-digit year at the beginning of the filename, when present. */
  readonly date: string | null;
  /** Editorial prefix / category label between the date and the topic, when present. */
  readonly topicPrefix: string | null;
  /** Short subject of the document following the prefix. */
  readonly theme: string;
  /** Publication source separated from the theme by `--`, when present. */
  readonly source: string | null;
  /** Lowercase file extension including the leading dot, e.g. `.md`. */
  readonly extension: string;
  /** Delimiter actually used between date/prefix and theme, when present. */
  readonly delimiter: MetadataDelimiter | null;
  /** True when the filename conforms to the baseline naming convention. */
  readonly valid: boolean;
  /** Human-readable reasons why parsing did not produce a valid record. */
  readonly errors: readonly string[];
}

export const EXTENSION_PATTERN = /(?:\.[^./\\]+)+$/;
export const DATE_PATTERN = /^\d{4}$/;
export const SOURCE_SEPARATOR = '--';
