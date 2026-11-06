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

/** Classify a metadata record or raw filename into a category and tag set. */
export function classify(input: ClassifiableInput, options: ClassifyOptions = {}): ClassificationResult {
  const metadata = typeof input === 'string' ? parseMetadata(input) : input;
  const rules = options.rules ?? DEFAULT_CATEGORY_RULES;
  const corpus = normalizeSlug([metadata.theme, metadata.topicPrefix ?? '', metadata.source ?? ''].join(' '), {
    maxLength: 2000,
  });
  const rawCorpus = [metadata.theme, metadata.topicPrefix ?? '', metadata.source ?? ''].join(' ').toLowerCase();

  const scores = new Map<ContentCategory, number>();
  const matchedRules: string[] = [];
  const ruleTags: string[] = [];
  let totalWeight = 0;

  for (const rule of rules) {
    const weight = typeof rule.weight === 'number' && rule.weight > 0 ? rule.weight : 1;
    const matched = rule.patterns.some((pattern) => {
      const normalized = normalizeSlug(pattern, { maxLength: 2000 });
      return (normalized.length > 0 && corpus.includes(normalized))
        || rawCorpus.includes(pattern.toLowerCase());
    });
    if (!matched) continue;
    matchedRules.push(rule.id);
    scores.set(rule.category, (scores.get(rule.category) ?? 0) + weight);
    totalWeight += weight;
    if (rule.tag) ruleTags.push(rule.tag);
  }

  let bestCategory: ContentCategory = 'general';
  let bestScore = 0;
  for (const category of CATEGORY_ORDER) {
    const score = scores.get(category) ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  }

  const tags = new Set<string>([CATEGORY_LABELS[bestCategory], ...ruleTags]);
  if (metadata.topicPrefix) tags.add(metadata.topicPrefix);
  if (metadata.source) tags.add(metadata.source);
  if (metadata.date) tags.add(metadata.date);
  for (const extra of options.extraTags ?? []) {
    const tag = normalizeTag(extra);
    if (tag) tags.add(tag);
  }

  return {
    category: bestCategory,
    tags: Array.from(tags).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    confidence: totalWeight > 0 ? Math.round((bestScore / totalWeight) * 1000) / 1000 : 0,
    matchedRules: matchedRules.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  };
}

/** Normalize a free-form tag (trim, collapse whitespace, drop empty/invalid). */
export function normalizeTag(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input.normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, 64);
}
