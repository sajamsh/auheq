/** Editorial topic-prefix parsing. */

import { splitOnDelimiter, type DelimiterParts } from './delimiter.ts';

export interface PrefixParts extends DelimiterParts {
  /** Editorial prefix label, or null when the filename has no prefix. */
  readonly prefix: string | null;
}

/** Split an optional editorial prefix from the topic body. */
export function parseTopicPrefix(input: string): PrefixParts {
  const { prefix, delimiter, rest } = splitOnDelimiter(input);
  const trimmed = prefix.trim();
  if (delimiter === null) {
    return { prefix: null, delimiter: null, rest: trimmed };
  }
  if (trimmed.length === 0) {
    return { prefix: null, delimiter, rest };
  }
  return { prefix: trimmed, delimiter, rest };
}
