/** Editorial topic-prefix parsing. */

import { splitOnDelimiter, type DelimiterParts } from './delimiter.ts';

export interface PrefixParts extends DelimiterParts {
  /** Editorial prefix label, or null when the filename has no prefix. */
  readonly prefix: string | null;
}

/** Split an optional editorial prefix from the topic body. */
