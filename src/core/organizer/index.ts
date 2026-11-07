/** Dry-run organization planner: classification, slug-based renaming and collision checks. */

import { buildIndex, type BuildIndexOptions, type ContentIndex, type IndexedSource } from '../indexer/index.ts';
import { comparePaths } from '../paths.ts';
import { normalizeSlug } from '../../utils/slug/index.ts';
import type { OrganizeOperation, OrganizePlan } from './types.ts';

export * from './types.ts';

export const ORGANIZE_PLAN_VERSION = 1;

export interface OrganizeOptions extends BuildIndexOptions {
  /** Root directory for category folders (default: `content/2026`). */
  readonly categoryRoot?: string;
  /** Rename files to `<slug>.md` instead of keeping the original basename (default: true). */
  readonly renameBySlug?: boolean;
  /** Sort operations deterministically by original path (default: true). */
  readonly sort?: boolean;
  readonly generatedAt?: Date;
}

/** Directory name for a category bucket. */
export function categoryDirectory(category: string): string {
  const slug = normalizeSlug(category, { maxLength: 48 });
  return slug || 'general';
}

/** Build a target path inside the category directory, preserving the file extension. */
export function proposeTargetPath(
  originalPath: string,
  category: string,
  slug: string,
  options: Pick<OrganizeOptions, 'categoryRoot' | 'renameBySlug'> = {},
): string {
  const root = (options.categoryRoot ?? 'content/2026').replace(/\\/g, '/').replace(/\/+$/, '');
  const segments = originalPath.replace(/\\/g, '/').split('/');
  const originalName = segments[segments.length - 1] ?? '';
  const extMatch = /(?:\.[^./\\]+)+$/.exec(originalName);
  const extension = extMatch ? extMatch[0] : '';
  const filename = options.renameBySlug === false
    ? originalName
    : `${normalizeSlug(slug, { maxLength: 80 }) || 'untitled'}${extension || '.md'}`;
  return `${root}/${categoryDirectory(category)}/${filename}`;
}

/** Build a dry-run plan showing proposed renames and categorizations without touching files. */
