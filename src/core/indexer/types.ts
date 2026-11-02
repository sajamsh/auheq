/** Content index and duplicate detection domain types. */

import type { ClassificationResult } from '../classifier/index.ts';
import type { FilenameMetadata } from '../metadata/types.ts';

export interface IndexedDocument {
  /** Stable POSIX path relative to the workspace root. */
  readonly path: string;
  /** Normalized slug derived from the filename stem. */
  readonly slug: string;
  /** Searchable tokens extracted from the slug. */
  readonly tokens: readonly string[];
  /** Parsed filename metadata. */
  readonly metadata: FilenameMetadata;
  /** Category and tag classification. */
  readonly classification: ClassificationResult;
  /** SHA-256 content checksum (when provided). */
  readonly checksum?: string;
  /** File size in bytes (when provided). */
  readonly size?: number;
}

/** Default similarity threshold used to flag near-duplicate titles. */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.82;

export type DuplicateKind = 'exact-slug' | 'exact-checksum' | 'near-title';

export interface DuplicatePair {
  readonly kind: DuplicateKind;
  readonly leftPath: string;
  readonly rightPath: string;
  /** Title similarity in [0, 1]; 1 for exact slug/checksum matches. */
  readonly score: number;
  readonly reason: string;
}

export interface DuplicateReport {
  readonly pairs: readonly DuplicatePair[];
  /** Path -> canonical path of the first occurrence in each exact duplicate group. */
  readonly canonicalByPath: Readonly<Record<string, string>>;
  readonly totalGroups: number;
}

export interface ContentIndex {
  readonly version: number;
  readonly generatedAt: string;
  readonly count: number;
  readonly documents: readonly IndexedDocument[];
  readonly bySlug: Readonly<Record<string, readonly string[]>>;
  readonly byCategory: Readonly<Record<string, readonly string[]>>;
  readonly byTag: Readonly<Record<string, readonly string[]>>;
  readonly duplicates: DuplicateReport;
}

export interface IndexQuery {
  /** Exact slug match (case/format normalized). */
  readonly slug?: string;
  /** Full-text token or substring match across slugs, themes and tags. */
  readonly query?: string;
  /** Restrict results to a category. */
  readonly category?: string;
  /** Require all listed tags. */
  readonly tags?: readonly string[];
  /** Maximum number of returned documents (default: 50). */
  readonly limit?: number;
  /** Offset into the result list (default: 0). */
  readonly offset?: number;
}

export interface IndexQueryResult {
  readonly total: number;
  readonly items: readonly IndexedDocument[];
}

