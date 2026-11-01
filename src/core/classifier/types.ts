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
export interface ClassificationResult {
  readonly category: ContentCategory;
  /** Sorted, de-duplicated tags (category tag, topic prefix, source, year, rule tags). */
  readonly tags: readonly string[];
  /** Confidence in [0, 1]; 0 means no keyword rule matched. */
  readonly confidence: number;
  /** Identifiers of the rules that matched, in deterministic order. */
  readonly matchedRules: readonly string[];
}

/** Input accepted by the classifier (metadata or raw filename). */
export type ClassifiableInput = FilenameMetadata | string;
