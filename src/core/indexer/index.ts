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

/** Compute a normalized slug for a document path using its basename. */
export function slugForPath(filePath: string): string {
  const parts = filePath.replace(/\\/g, '/').split('/');
  const filename = parts[parts.length - 1] ?? '';
  return normalizeSlug(filename.replace(/(?:\.[^.]+)+$/, ''));
}

/** Build a deterministic content index from a list of source records. */
export function buildIndex(sources: readonly IndexedSource[], options: BuildIndexOptions = {}): ContentIndex {
  const documents: IndexedDocument[] = [];
  const seenPaths = new Set<string>();

  for (const source of sources) {
    if (typeof source?.path !== 'string' || source.path.length === 0) {
      throw new Error('Index source requires a non-empty path');
    }
    const normalizedPath = source.path.replace(/\\/g, '/');
    if (seenPaths.has(normalizedPath)) {
      throw new Error(`Duplicate path in index sources: ${normalizedPath}`);
    }
    seenPaths.add(normalizedPath);
    const filename = typeof source.filename === 'string' && source.filename.length > 0
      ? source.filename
      : (normalizedPath.split('/').pop() ?? '');
    const metadata = parseMetadata(filename);
    const slug = normalizeSlug(metadata.stem || slugForPath(normalizedPath));
    documents.push({
      path: normalizedPath,
      slug,
      tokens: slugTokens(slug),
      metadata,
      classification: classify(metadata, options),
      checksum: source.checksum,
      size: source.size,
    });
  }

  documents.sort((a, b) => compareStrings(a.path, b.path));

  const bySlug: Record<string, string[]> = {};
  const byCategory: Record<string, string[]> = {};
  const byTag: Record<string, string[]> = {};
  for (const doc of documents) {
    (bySlug[doc.slug] ??= []).push(doc.path);
    (byCategory[doc.classification.category] ??= []).push(doc.path);
    for (const tag of doc.classification.tags) {
      (byTag[tag] ??= []).push(doc.path);
    }
  }

  return {
    version: options.version ?? INDEX_VERSION,
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    count: documents.length,
    documents,
    bySlug,
    byCategory,
    byTag,
    duplicates: detectDuplicates(documents, options),
  };
}

/** Resolve a title or path to one or more indexed documents, prioritizing exact slug matches. */
export function findDocuments(index: ContentIndex, titleOrPath: string): readonly IndexedDocument[] {
  const needle = typeof titleOrPath === 'string' ? titleOrPath.trim() : '';
  if (!needle) return [];
  const normalized = normalizeSlug(needle);
  const candidates = index.documents.filter((doc) =>
    doc.path === needle
    || doc.slug === normalized
    || doc.metadata.theme === needle
    || doc.slug.includes(normalized),
  );
  const exact = candidates.filter((doc) => doc.slug === normalized || doc.path === needle);
  return exact.length > 0 ? exact : candidates;
}

/** Query the index by slug, keywords, category and tags. */
export function queryIndex(index: ContentIndex, query: IndexQuery = {}): IndexQueryResult {
  const limit = Number.isInteger(query.limit) && (query.limit as number) >= 0 ? (query.limit as number) : 50;
  const offset = Number.isInteger(query.offset) && (query.offset as number) >= 0 ? (query.offset as number) : 0;
  const slugFilter = typeof query.slug === 'string' ? normalizeSlug(query.slug) : '';
  const categoryFilter = typeof query.category === 'string' ? query.category.trim().toLowerCase() : '';
  const requiredTags = (query.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean);
  const terms = typeof query.query === 'string'
    ? normalizeSlug(query.query).split('-').filter(Boolean)
    : [];

  let matches = index.documents.filter((doc) => {
    if (slugFilter && doc.slug !== slugFilter && !doc.slug.includes(slugFilter)) return false;
    if (categoryFilter && doc.classification.category !== categoryFilter) return false;
    if (requiredTags.length > 0) {
      const tags = new Set(doc.classification.tags.map((tag) => tag.toLowerCase()));
      if (!requiredTags.every((tag) => tags.has(tag))) return false;
    }
    if (terms.length > 0) {
      const haystack = normalizeSlug(`${doc.slug} ${doc.metadata.theme} ${doc.classification.tags.join(' ')}`);
      if (!terms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });

  // Exact slug matches rank first, then shorter/more specific slugs, then path order.
  matches = matches.slice().sort((a, b) => {
    if (slugFilter) {
      const aExact = a.slug === slugFilter ? 0 : 1;
      const bExact = b.slug === slugFilter ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
    }
    if (a.slug.length !== b.slug.length) return a.slug.length - b.slug.length;
    return compareStrings(a.path, b.path);
  });

  return {
    total: matches.length,
    items: matches.slice(offset, offset + limit),
  };
}
