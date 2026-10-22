/** Theme and publication source parsing. */

import { SOURCE_SEPARATOR } from '../metadata/types.ts';

export interface ThemeParts {
  /** Document subject (non-empty after trimming). */
  readonly theme: string;
  /** Publication source after `--`, or null when absent. */
  readonly source: string | null;
}

/** Split `theme--source` into its two components, validating both sides. */
