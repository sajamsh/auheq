/** Content index generation and query interface. */

import { classify, type ClassifyOptions } from '../classifier/index.ts';
import { normalizeSlug, slugTokens } from '../../utils/slug/index.ts';
import { parseMetadata } from '../parser/index.ts';
import { detectDuplicates, type DuplicateOptions } from './duplicates.ts';
import type { ContentIndex, IndexQuery, IndexQueryResult, IndexedDocument } from './types.ts';

export * from './types.ts';
export * from './duplicates.ts';

export const INDEX_VERSION = 1;

export interface IndexedSource {
  readonly path: string;
  readonly filename: string;
  readonly checksum?: string;
  readonly size?: number;
}

export interface BuildIndexOptions extends ClassifyOptions, DuplicateOptions {
  readonly generatedAt?: Date;
  /** Optional custom index version (default: 1). */
  readonly version?: number;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
