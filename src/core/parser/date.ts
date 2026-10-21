/** Date (year) prefix parsing for baseline filenames. */

import { DATE_PATTERN } from '../metadata/types.ts';

export interface DateParts {
  /** Four-digit year prefix, or null when absent/malformed. */
  readonly date: string | null;
  /** Remaining text after the date prefix (or the whole input when no date). */
  readonly rest: string;
}

/** Extract a leading four-digit year. Requires a delimiter or CJK/space boundary after the year. */
export function parseDatePrefix(input: string): DateParts {
  if (typeof input !== 'string') {
    return { date: null, rest: '' };
  }
  const match = /^(\d{4})(?=$|[^\d])/.exec(input);
  if (!match || !DATE_PATTERN.test(match[1])) {
    return { date: null, rest: input };
  }
  const date = match[1];
  const year = Number(date);
  // Restrict to plausible years so arbitrary numeric identifiers are not treated as dates.
  if (year < 1900 || year > 2999) {
    return { date: null, rest: input };
  }
  return { date, rest: input.slice(date.length) };
}
