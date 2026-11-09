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
export function buildOrganizePlan(
  sources: readonly IndexedSource[],
  options: OrganizeOptions = {},
): OrganizePlan {
  const index: ContentIndex = buildIndex(sources, options);
  const duplicateCounts = new Map<string, number>();
  for (const pair of index.duplicates.pairs) {
    if (pair.kind !== 'near-title') {
      duplicateCounts.set(pair.leftPath, (duplicateCounts.get(pair.leftPath) ?? 0) + 1);
      duplicateCounts.set(pair.rightPath, (duplicateCounts.get(pair.rightPath) ?? 0) + 1);
    }
  }

  const rawOperations: OrganizeOperation[] = [];
  for (const doc of index.documents) {
    const category = doc.classification.category;
    const targetPath = proposeTargetPath(doc.path, category, doc.slug, options);
    const duplicateCount = duplicateCounts.get(doc.path) ?? 0;
    const directory = targetPath.slice(0, targetPath.lastIndexOf('/'));
    const currentDirectory = doc.path.includes('/') ? doc.path.slice(0, doc.path.lastIndexOf('/')) : '';
    const inCategory = directory === currentDirectory;
    const nameMatches = doc.path.split('/').pop() === targetPath.split('/').pop();
    const collision = index.documents.some((other) => other.path !== doc.path && other.path === targetPath);

    let kind: OrganizeOperation['kind'];
    let reason: string;
    if (collision) {
      kind = 'conflict';
      reason = 'Target path collides with an existing indexed document';
    } else if (duplicateCount > 0) {
      kind = 'conflict';
      reason = `${duplicateCount} exact duplicate(s) detected; manual review required`;
    } else if (inCategory && nameMatches) {
      kind = 'keep';
      reason = 'Already in target category with canonical name';
    } else if (inCategory) {
      kind = 'rename';
      reason = 'Rename to normalized slug within the same category';
    } else {
      kind = 'categorize';
      reason = `Move to category "${category}"${inCategory || nameMatches ? '' : ' and normalize name'}`;
    }

    rawOperations.push({
      kind,
      originalPath: doc.path,
      targetPath: kind === 'conflict' ? doc.path : targetPath,
      category,
      slug: doc.slug,
      tags: doc.classification.tags,
      reason,
      duplicateCount,
    });
  }

  // Detect target-path collisions among planned operations themselves.
  const claimed = new Map<string, string>();
  for (const op of rawOperations) {
    if (op.kind === 'conflict' || op.kind === 'keep') continue;
    const existing = claimed.get(op.targetPath);
    if (existing && existing !== op.originalPath) {
      for (const item of rawOperations) {
        if (item.originalPath === op.originalPath || item.originalPath === existing) {
          item.kind = 'conflict';
          item.targetPath = item.originalPath;
          item.reason = `Planned target collision with "${existing}"`;
        }
      }
    } else {
      claimed.set(op.targetPath, op.originalPath);
    }
  }

  const operations = options.sort === false
    ? rawOperations
    : rawOperations.slice().sort((a, b) => comparePaths(a.originalPath, b.originalPath));

  return {
    version: ORGANIZE_PLAN_VERSION,
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    dryRun: true,
    total: operations.length,
    operations,
    summary: {
      rename: operations.filter((o) => o.kind === 'rename').length,
      categorize: operations.filter((o) => o.kind === 'categorize').length,
      keep: operations.filter((o) => o.kind === 'keep').length,
      conflict: operations.filter((o) => o.kind === 'conflict').length,
    },
    duplicatePairs: index.duplicates.pairs,
  };
}

/** Render a human-readable dry-run table of planned operations. */
export function formatOrganizePlan(plan: OrganizePlan): readonly string[] {
  const lines = [
    `Dry-run organize plan: ${plan.total} file(s)`,
    `  categorize: ${plan.summary.categorize}, rename: ${plan.summary.rename}, keep: ${plan.summary.keep}, conflict: ${plan.summary.conflict}`,
    `  duplicate pairs: ${plan.duplicatePairs.length}`,
  ];
  for (const op of plan.operations) {
    if (op.kind === 'keep') continue;
    lines.push(`  [${op.kind}] ${op.originalPath} -> ${op.targetPath} (${op.category})`);
  }
  return lines;
}
