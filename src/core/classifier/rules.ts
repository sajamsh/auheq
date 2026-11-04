/** Default keyword classification rules and category labels. */

import type { CategoryRule, ContentCategory } from './types.ts';

export const CATEGORY_LABELS: Readonly<Record<ContentCategory, string>> = {
  lottery: '彩票',
  entertainment: '娱乐',
  finance: '财经',
  general: '综合',
};

export const DEFAULT_CATEGORY_RULES: readonly CategoryRule[] = [
  {
    id: 'lottery-core',
    category: 'lottery',
    patterns: ['彩票', '彩网', '玩彩', '购彩', '福彩', '体彩', '竞彩', '快3', '快三', '分分彩', '彩民', '中奖', '彩宝', '奖池', 'predict', 'lottery'],
    tag: '彩票',
    weight: 2,
  },
  {
    id: 'lottery-brand',
    category: 'lottery',
    patterns: ['500', '355', '360', '380', '288', '49c', '2号彩', '3d', '3D', '4g彩票', '2816', '365速发', 'vvip'],
    tag: '平台',
    weight: 1,
  },
  {
    id: 'entertainment-core',
    category: 'entertainment',
    patterns: ['娱乐', '游戏', '老虎机', '娱乐场', 'casino', 'game', '棋牌', '真人'],
    tag: '娱乐',
    weight: 2,
  },
  {
    id: 'finance-core',
    category: 'finance',
    patterns: ['财经', '金融', '证券', '基金', '股市', '投资', '理财', '汇率', '信托', '债券', '期货', '财讯', '财库', 'finance', 'economy'],
    tag: '财经',
    weight: 1,
  },
];

export const CATEGORY_ORDER: readonly ContentCategory[] = ['lottery', 'entertainment', 'finance', 'general'];

export function isContentCategory(value: unknown): value is ContentCategory {
  return typeof value === 'string' && Object.hasOwn(CATEGORY_LABELS, value);
}
