/** Slug normalization and title similarity helpers for cross-script filenames. */

export interface SlugOptions {
  /** Maximum length of the returned slug in Unicode code points (default: 120). */
  readonly maxLength?: number;
  /** Separator inserted between normalized segments (default: `-`). */
  readonly separator?: string;
  /** Keep Latin diacritics instead of folding them to ASCII (default: false). */
  readonly keepDiacritics?: boolean;
}

const DEFAULT_MAX_LENGTH = 120;
const DEFAULT_SEPARATOR = '-';

/** Invisible formatting characters, zero-width marks, variation selectors and control chars. */
const INVISIBLE_PATTERN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f-\u1160\u17b4-\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u00a0]/g;

/** Punctuation and separators that act as word boundaries in filenames. */
const SEPARATOR_PATTERN = /[\s\-_—–·•.,;:!?/\\|｜：、，。；！？（）()\[\]【】《》〈〉"'`~@#$%^&*+=<>]+/gu;

/** Characters retained in a slug: Unicode letters, marks and digits. */
const ALLOWED_PATTERN = /[^\p{L}\p{M}\p{N}]+/gu;

/**
 * Normalize a title or filename stem into a stable, comparable slug.
 *
 * Steps: Unicode NFKC -> strip invisible/combining marks -> case fold ->
 * separators -> single delimiter -> trim. Empty/invalid input yields `''`.
 */
export function normalizeSlug(input: string, options: SlugOptions = {}): string {
  if (typeof input !== 'string' || input.length === 0) {
    return '';
  }
  const maxLength = Number.isInteger(options.maxLength) && (options.maxLength as number) > 0
    ? (options.maxLength as number)
    : DEFAULT_MAX_LENGTH;
  const separator = typeof options.separator === 'string' && options.separator.length > 0
    ? options.separator
    : DEFAULT_SEPARATOR;

  let text = input.normalize('NFKC').replace(INVISIBLE_PATTERN, '');
  if (!options.keepDiacritics) {
    text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  text = text
    .toLowerCase()
    .replace(SEPARATOR_PATTERN, separator)
    .replace(ALLOWED_PATTERN, separator)
    .replace(new RegExp(`${escapeRegExp(separator)}{2,}`, 'g'), separator)
    .replace(new RegExp(`^${escapeRegExp(separator)}+|${escapeRegExp(separator)}+$`, 'g'), '');

  const chars = Array.from(text);
  if (chars.length <= maxLength) {
    return text;
  }
  const clipped = chars.slice(0, maxLength).join('').replace(new RegExp(`${escapeRegExp(separator)}+$`, ''), '');
  return clipped || text.slice(0, maxLength);
}

/** Escape regex metacharacters in a literal separator. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Derive a slug from a filename by removing its final extension. */
export function slugFromFilename(filename: string, options: SlugOptions = {}): string {
  if (typeof filename !== 'string' || filename.length === 0) {
    return '';
  }
  const extMatch = /(?:\.[^./\\]+)+$/.exec(filename);
  const stem = extMatch ? filename.slice(0, filename.length - extMatch[0].length) : filename;
  return normalizeSlug(stem, options);
}

/** Split a normalized slug into searchable tokens (drops empty segments). */
export function slugTokens(slug: string): readonly string[] {
  if (typeof slug !== 'string') {
    return [];
  }
  return Array.from(new Set(slug.split(/[-_\s]+/u).filter(Boolean)));
}

/** Levenshtein edit distance between two strings, bounded by 0..maxLength. */
export function editDistance(a: string, b: string): number {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return Number.POSITIVE_INFINITY;
  }
  if (a === b) {
    return 0;
  }
  const left = Array.from(a);
  const right = Array.from(b);
  if (left.length === 0) return right.length;
  if (right.length === 0) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[right.length];
}

/** Similarity in [0, 1] between two normalized slugs (edit distance + token overlap). */
export function slugSimilarity(a: string, b: string): number {
  const left = typeof a === 'string' ? a.trim() : '';
  const right = typeof b === 'string' ? b.trim() : '';
  if (left.length === 0 && right.length === 0) {
    return 1;
  }
  if (left.length === 0 || right.length === 0) {
    return 0;
  }
  if (left === right) {
    return 1;
  }
  const maxChars = Math.max(Array.from(left).length, Array.from(right).length);
  const distance = editDistance(left, right);
  const charScore = 1 - distance / maxChars;

  const tokensA = slugTokens(left);
  const tokensB = slugTokens(right);
  const setB = new Set(tokensB);
  const shared = tokensA.filter((token) => setB.has(token)).length;
  const tokenScore = shared / Math.max(tokensA.length, tokensB.length, 1);

  return Math.max(0, Math.min(1, charScore * 0.7 + tokenScore * 0.3));
}
