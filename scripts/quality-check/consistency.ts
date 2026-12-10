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

const DEFAULT_DOCS = ['README.md', 'CHANGELOG.md', 'docs/architecture.md', 'docs/release-notes.md'] as const;
const LINK_PATTERN = /\[[^\]]*\]\(([^)]+)\)/g;

/** Check relative Markdown links in documentation against real workspace files. */
export function checkLinks(options: ConsistencyOptions): LinkReport {
  const rootDir = options.rootDir;
  const docs = options.docs ?? DEFAULT_DOCS;
  const issues: LinkIssue[] = [];
  let checkedLinks = 0;
  let checkedFiles = 0;

  for (const relDoc of docs) {
    const absDoc = path.resolve(rootDir, relDoc);
    if (!fs.existsSync(absDoc)) continue;
    checkedFiles++;
    const content = fs.readFileSync(absDoc, 'utf8');
    for (const match of content.matchAll(LINK_PATTERN)) {
      const rawTarget = match[1].trim();
      if (!rawTarget || rawTarget.startsWith('#') || /^[a-z]+:\/\//i.test(rawTarget) || rawTarget.startsWith('mailto:')) {
        continue;
      }
      checkedLinks++;
      const [pathPart] = rawTarget.split('#');
      if (!pathPart) continue;
      if (path.isAbsolute(pathPart) || pathPart.startsWith('/')) {
        issues.push({ kind: 'absolute-doc-link', source: relDoc, target: rawTarget, detail: '文档链接应为相对路径' });
        continue;
      }
      const resolved = path.resolve(path.dirname(absDoc), pathPart);
      let relative: string;
      try {
        relative = toPosixRelative(rootDir, resolved);
      } catch {
        issues.push({ kind: 'broken-relative-link', source: relDoc, target: rawTarget, detail: '链接越出工作区根目录' });
        continue;
      }
      if (!fs.existsSync(resolved)) {
        issues.push({ kind: 'broken-relative-link', source: relDoc, target: rawTarget, detail: `目标不存在: ${relative}` });
      }
    }
  }
  return { ok: issues.length === 0, checkedFiles, checkedLinks, issues };
}
