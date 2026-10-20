/** Date (year) prefix parsing for baseline filenames. */

import { DATE_PATTERN } from '../metadata/types.ts';

export interface DateParts {
  /** Four-digit year prefix, or null when absent/malformed. */
  readonly date: string | null;
  /** Remaining text after the date prefix (or the whole input when no date). */
  readonly rest: string;
}

/** Extract a leading four-digit year. Requires a delimiter or CJK/space boundary after the year. */
