/** Shared domain types for the content baseline toolchain. */

export type ChecksumAlgorithm = 'sha256';

export interface ContentConfig {
  readonly name: string;
  readonly version: string;
  readonly content: {
    readonly sourceRoot: string;
    readonly targetDir: string;
    readonly yearPrefix: string;
    readonly extension: string;
    readonly recursive: boolean;
  };
  readonly manifest: {
    readonly path: string;
    readonly version: number;
    readonly algorithm: ChecksumAlgorithm;
  };
}

export interface ManifestEntry {
  /** Path of the file before migration, relative to the workspace root (POSIX). */
  readonly originalPath: string;
  /** Path of the file after migration, relative to the workspace root (POSIX). */
  readonly newPath: string;
  /** Hex digest of the exact file bytes, computed with `manifest.algorithm`. */
  readonly checksum: string;
  /** Byte length of the file. */
  readonly size: number;
}

export interface ContentManifest {
  readonly version: number;
  readonly generatedAt: string;
  readonly algorithm: ChecksumAlgorithm;
  readonly sourceRoot: string;
  readonly targetDir: string;
  readonly count: number;
  readonly totalBytes: number;
  readonly entries: readonly ManifestEntry[];
}

export type MigrationAction = 'moved' | 'already-migrated' | 'planned';

export interface MigrationItem {
  readonly originalPath: string;
  readonly newPath: string;
  readonly action: MigrationAction;
  readonly checksum: string;
  readonly size: number;
}

export interface MigrationResult {
  readonly items: readonly MigrationItem[];
  readonly dryRun: boolean;
  readonly moved: number;
  readonly alreadyMigrated: number;
}

export type VerificationIssueKind =
  | 'missing-entry-file'
  | 'checksum-mismatch'
  | 'size-mismatch'
  | 'source-still-exists'
  | 'duplicate-target'
  | 'invalid-entry';

export interface VerificationIssue {
  readonly kind: VerificationIssueKind;
  readonly originalPath: string;
  readonly newPath: string;
  readonly detail: string;
}

export interface VerificationResult {
  readonly ok: boolean;
  readonly checked: number;
  readonly issues: readonly VerificationIssue[];
}
