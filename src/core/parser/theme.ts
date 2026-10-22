/** Theme and publication source parsing. */

import { SOURCE_SEPARATOR } from '../metadata/types.ts';

export interface ThemeParts {
  /** Document subject (non-empty after trimming). */
  readonly theme: string;
  /** Publication source after `--`, or null when absent. */
  readonly source: string | null;
}

/** Split `theme--source` into its two components, validating both sides. */
export function parseThemeAndSource(input: string): ThemeParts {
  if (typeof input !== 'string') {
    return { theme: '', source: null };
  }
  const index = input.indexOf(SOURCE_SEPARATOR);
  if (index === -1) {
    return { theme: input.trim(), source: null };
  }
  const theme = input.slice(0, index).trim();
  const source = input.slice(index + SOURCE_SEPARATOR.length).trim();
  return { theme, source: source.length > 0 ? source : null };
}
