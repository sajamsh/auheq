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

/** Verify manifest integrity, on-disk checksums and sync with the configuration scope. */
export function checkManifestConsistency(options: ConsistencyOptions): ManifestConsistencyReport {
  const rootDir = options.rootDir;
  const config = loadConfig(rootDir, options.configPath ?? 'config/default.json');
  const paths = resolveConfigPaths(rootDir, config);
  const manifestPath = options.manifestPath ? path.resolve(rootDir, options.manifestPath) : paths.manifestPath;
  const manifest = readManifest(manifestPath);
  validateManifest(manifest);
  const verification = verifyManifest(rootDir, manifest);

  const issues: VerificationIssue[] = [...verification.issues];
  let fresh = true;
  if (manifest.algorithm !== config.manifest.algorithm || manifest.version !== config.manifest.version
    || manifest.sourceRoot !== config.content.sourceRoot || manifest.targetDir !== config.content.targetDir) {
    fresh = false;
    issues.push({
      kind: 'invalid-entry',
      originalPath: toPosixRelative(rootDir, manifestPath),
      newPath: toPosixRelative(rootDir, manifestPath),
      detail: '清单元数据与当前配置不一致',
    });
  }

  const rebuilt = buildManifest(rootDir, paths.sourceRoot, paths.targetDir, config);
  const declared = new Map(manifest.entries.map((e) => [e.originalPath, e]));
  const expected = new Map(rebuilt.entries.map((e) => [e.originalPath, e]));
  if (declared.size !== expected.size || declared.size !== manifest.entries.length) {
    fresh = false;
    issues.push({
      kind: 'invalid-entry',
      originalPath: toPosixRelative(rootDir, manifestPath),
      newPath: toPosixRelative(rootDir, manifestPath),
      detail: `清单条目数与配置范围不一致（清单 ${manifest.entries.length}，扫描 ${rebuilt.entries.length}）`,
    });
  }
  for (const [originalPath, expectedEntry] of expected) {
    const entry = declared.get(originalPath);
    if (!entry) {
      fresh = false;
      issues.push({
        kind: 'missing-entry-file',
        originalPath,
        newPath: expectedEntry.newPath,
        detail: '磁盘基线文件未记录在清单中',
      });
    } else if (entry.newPath !== expectedEntry.newPath || entry.checksum !== expectedEntry.checksum
      || entry.size !== expectedEntry.size) {
      fresh = false;
      issues.push({
        kind: 'checksum-mismatch',
        originalPath,
        newPath: entry.newPath,
        detail: '清单条目与当前磁盘内容不一致，请重新生成清单',
      });
    }
  }
  for (const originalPath of declared.keys()) {
    if (!expected.has(originalPath)) {
      fresh = false;
      issues.push({
        kind: 'missing-entry-file',
        originalPath,
        newPath: declared.get(originalPath)!.newPath,
        detail: '清单记录了不在配置扫描范围内的条目',
      });
    }
  }
  return { ok: issues.length === 0, issues, manifest, fresh };
}

export function formatLinkReport(report: LinkReport): readonly string[] {
  const lines = [`Links: ${report.ok ? 'OK' : 'FAIL'} (${report.checkedFiles} docs, ${report.checkedLinks} links, ${report.issues.length} issue(s))`];
  for (const issue of report.issues) {
    lines.push(`  [${issue.kind}] ${issue.source} -> ${issue.target}: ${issue.detail}`);
  }
  return lines;
}

export function formatManifestReport(report: ManifestConsistencyReport): readonly string[] {
  const lines = [
    `Manifest: ${report.ok ? 'OK' : 'FAIL'} (${report.manifest.count} entries, ${report.manifest.totalBytes} bytes, fresh=${report.fresh})`,
  ];
  for (const issue of report.issues) {
    lines.push(`  [${issue.kind}] ${issue.originalPath} -> ${issue.newPath}: ${issue.detail}`);
  }
  return lines;
}
