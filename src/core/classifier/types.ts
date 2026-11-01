/** Classification and tagging domain types. */

import type { FilenameMetadata } from '../metadata/types.ts';

/** Built-in content categories assigned by classification rules. */
export type ContentCategory = 'lottery' | 'entertainment' | 'finance' | 'general';

/** A single comparable category/tag classification rule. */
export interface CategoryRule {
  readonly id: string;
  readonly category: ContentCategory;
  readonly patterns: readonly string[];
  /** Optional additional tag attached when the rule matches. */
  readonly tag?: string;
  /** Optional weight used to break ties (default: 1). */
  readonly weight?: number;
}

/** Result of classifying a single metadata record. */
