/** Link and manifest consistency checks for the published baseline. */

import fs from 'node:fs';
import path from 'node:path';
import { buildManifest, readManifest, validateManifest, verifyManifest } from '../../src/core/manifest.ts';
import { loadConfig, resolveConfigPaths } from '../../src/core/config.ts';
import { toPosixRelative } from '../../src/core/paths.ts';
import type { ContentManifest, VerificationIssue } from '../../src/core/types.ts';

export interface LinkIssue {
  readonly kind: 'missing-doc' | 'broken-relative-link' | 'absolute-doc-link' | 'manifest-sync';
  readonly source: string;
  readonly target: string;
  readonly detail: string;
}

export interface LinkReport {
  readonly ok: boolean;
  readonly checkedFiles: number;
  readonly checkedLinks: number;
  readonly issues: readonly LinkIssue[];
}

export interface ManifestConsistencyReport {
  readonly ok: boolean;
  readonly issues: readonly VerificationIssue[];
  readonly manifest: ContentManifest;
  readonly fresh: boolean;
}

export interface ConsistencyOptions {
  readonly rootDir: string;
  readonly configPath?: string;
  readonly manifestPath?: string;
  /** Documentation files scanned for relative links (relative POSIX paths). */
  readonly docs?: readonly string[];
}
