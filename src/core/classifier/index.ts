/** Keyword-based category and tag extraction for filename metadata. */

import { parseMetadata } from '../parser/index.ts';
import { normalizeSlug } from '../../utils/slug/index.ts';
import { CATEGORY_LABELS, CATEGORY_ORDER, DEFAULT_CATEGORY_RULES } from './rules.ts';
import type { CategoryRule, ClassifiableInput, ClassificationResult, ContentCategory } from './types.ts';

export * from './types.ts';
export * from './rules.ts';

export interface ClassifyOptions {
  /** Rule set to evaluate; defaults to `DEFAULT_CATEGORY_RULES`. */
  readonly rules?: readonly CategoryRule[];
  /** Additional tags appended to the extracted tags. */
  readonly extraTags?: readonly string[];
}
