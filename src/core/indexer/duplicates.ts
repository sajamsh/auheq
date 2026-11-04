/** Exact and near-duplicate detection across indexed documents. */

import { slugSimilarity } from '../../utils/slug/index.ts';
import { DEFAULT_SIMILARITY_THRESHOLD, type DuplicatePair, type DuplicateReport, type IndexedDocument } from './types.ts';

export interface DuplicateOptions {
  /** Similarity in [0, 1] above which two distinct slugs are considered near-duplicates (default: 0.82). */
  readonly similarityThreshold?: number;
  /** When true, skip near-title comparisons (default: false). */
  readonly exactOnly?: boolean;
}

function comparePairs(a: DuplicatePair, b: DuplicatePair): number {
  return `${a.leftPath}|${a.rightPath}|${a.kind}`.localeCompare(`${b.leftPath}|${b.rightPath}|${b.kind}`, 'en');
}

/** Detect exact slug/checksum duplicates and near-duplicate titles. */
