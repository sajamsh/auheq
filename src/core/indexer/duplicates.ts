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
export function detectDuplicates(
  documents: readonly IndexedDocument[],
  options: DuplicateOptions = {},
): DuplicateReport {
  const threshold = typeof options.similarityThreshold === 'number' && Number.isFinite(options.similarityThreshold)
    ? Math.max(0, Math.min(1, options.similarityThreshold))
    : DEFAULT_SIMILARITY_THRESHOLD;
  const exactOnly = options.exactOnly === true;
  const pairs: DuplicatePair[] = [];
  const canonicalByPath: Record<string, string> = {};

  // Group by exact slug.
  const slugGroups = new Map<string, IndexedDocument[]>();
  for (const doc of documents) {
    if (!doc.slug) continue;
    const group = slugGroups.get(doc.slug);
    if (group) group.push(doc);
    else slugGroups.set(doc.slug, [doc]);
  }
  let totalGroups = 0;
  for (const [slug, group] of slugGroups) {
    if (group.length < 2) continue;
    totalGroups++;
    const canonical = group[0].path;
    for (const doc of group) {
      canonicalByPath[doc.path] = canonical;
    }
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        pairs.push({
          kind: 'exact-slug',
          leftPath: group[i].path,
          rightPath: group[j].path,
          score: 1,
          reason: `Identical normalized slug "${slug}"`,
        });
      }
    }
  }

  // Group by exact content checksum.
  const checksumGroups = new Map<string, IndexedDocument[]>();
  for (const doc of documents) {
    if (!doc.checksum) continue;
    const group = checksumGroups.get(doc.checksum);
    if (group) group.push(doc);
    else checksumGroups.set(doc.checksum, [doc]);
  }
  for (const [checksum, group] of checksumGroups) {
    if (group.length < 2) continue;
    const slugKeys = new Set(group.map((doc) => doc.slug));
    if (slugKeys.size > 1) totalGroups++;
    for (const doc of group) {
      const canonical = canonicalByPath[doc.path] ?? group[0].path;
      canonicalByPath[doc.path] = canonical;
    }
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (group[i].slug === group[j].slug) continue;
        pairs.push({
          kind: 'exact-checksum',
          leftPath: group[i].path,
          rightPath: group[j].path,
          score: 1,
          reason: `Identical content checksum ${checksum.slice(0, 12)}`,
        });
      }
    }
  }

  // Near-title detection among distinct slugs (capped to avoid quadratic blowup on large corpora).
  if (!exactOnly && threshold > 0) {
    const MAX_COMPARISONS = 100_000;
    let comparisons = 0;
    const distinct = documents.filter((doc) => doc.slug.length > 0);
    const seen = new Set<string>();
    for (let i = 0; i < distinct.length; i++) {
      for (let j = i + 1; j < distinct.length; j++) {
        const a = distinct[i];
        const b = distinct[j];
        if (a.slug === b.slug) continue;
        const key = `${a.path}|${b.path}`;
        if (seen.has(key)) continue;
        seen.add(key);
        comparisons++;
        if (comparisons > MAX_COMPARISONS) break;
        const score = slugSimilarity(a.slug, b.slug);
        if (score >= threshold) {
          pairs.push({
            kind: 'near-title',
            leftPath: a.path,
            rightPath: b.path,
            score: Math.round(score * 1000) / 1000,
            reason: `Similar normalized titles (${Math.round(score * 100)}%)`,
          });
        }
      }
      if (comparisons > MAX_COMPARISONS) break;
    }
  }

  return {
    pairs: pairs.sort(comparePairs),
    canonicalByPath,
    totalGroups,
  };
}
