/** Organization plan domain types for dry-run categorization and renaming. */

export type OrganizeOperationKind = 'rename' | 'categorize' | 'keep' | 'conflict';

export interface OrganizeOperation {
  readonly kind: OrganizeOperationKind;
  readonly originalPath: string;
  /** Proposed path (equals originalPath for `keep`/`conflict`). */
  readonly targetPath: string;
  readonly category: string;
  readonly slug: string;
  readonly tags: readonly string[];
  /** Reason for the operation or conflict. */
  readonly reason: string;
  /** Associated duplicate pair count, when relevant. */
  readonly duplicateCount?: number;
}

export interface OrganizePlan {
  readonly version: number;
  readonly generatedAt: string;
  readonly dryRun: true;
  readonly total: number;
  readonly operations: readonly OrganizeOperation[];
  readonly summary: {
    readonly rename: number;
    readonly categorize: number;
    readonly keep: number;
    readonly conflict: number;
  };
  readonly duplicatePairs: readonly import('../indexer/index.ts').DuplicatePair[];
}
