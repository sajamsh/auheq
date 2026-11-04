/** Default keyword classification rules and category labels. */

import type { CategoryRule, ContentCategory } from './types.ts';

export const CATEGORY_LABELS: Readonly<Record<ContentCategory, string>> = {
  lottery: '彩票',
  entertainment: '娱乐',
  finance: '财经',
  general: '综合',
};

