/** Delimiter detection between the date/prefix and the topic. */

import type { MetadataDelimiter } from '../metadata/types.ts';

export interface DelimiterParts {
  readonly delimiter: MetadataDelimiter | null;
  /** Text following the delimiter (or the original input if none was found). */
  readonly rest: string;
}

const DELIMITER_PATTERN = /^([：｜])\s*/;

/** Consume a single leading CJK delimiter and optional whitespace. */
export function parseDelimiter(input: string): DelimiterParts {
  if (typeof input !== 'string') {
    return { delimiter: null, rest: '' };
  }
  const match = DELIMITER_PATTERN.exec(input);
  if (!match) {
    return { delimiter: null, rest: input };
  }
  return { delimiter: match[1] as MetadataDelimiter, rest: input.slice(match[0].length) };
}

/** Split the body on the first delimiter, preserving the delimiter character. */
export function splitOnDelimiter(input: string): { prefix: string; delimiter: MetadataDelimiter | null; rest: string } {
  if (typeof input !== 'string') {
    return { prefix: '', delimiter: null, rest: '' };
  }
  const index = input.search(/[：｜]/);
  if (index === -1) {
    return { prefix: input, delimiter: null, rest: '' };
  }
  return {
    prefix: input.slice(0, index),
    delimiter: input[index] as MetadataDelimiter,
    rest: input.slice(index + 1).replace(/^\s+/, ''),
  };
}
