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
