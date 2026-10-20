/** File extension extraction and normalization. */

import { EXTENSION_PATTERN } from '../../core/metadata/types.ts';

export interface ExtensionParts {
  /** Filename with the final extension removed. */
  readonly stem: string;
  /** Lowercase extension including the leading dot, or empty string when absent. */
  readonly extension: string;
  /** Original (non-lowercased) extension including the leading dot, or empty string. */
  readonly rawExtension: string;
}
