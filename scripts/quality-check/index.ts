#!/usr/bin/env node
/** Unified pre-release quality gate: formatting, static rules, docs links and manifest consistency. */

import path from 'node:path';
import { checkFormatting, checkStaticRules, formatReportLines } from './format.ts';
import { checkLinks, checkManifestConsistency, formatLinkReport, formatManifestReport } from './consistency.ts';

export interface QualityGateOptions {
  readonly rootDir: string;
  readonly configPath?: string;
  readonly manifestPath?: string;
  readonly docs?: readonly string[];
}

export interface QualityGateReport {
  readonly ok: boolean;
  readonly checks: readonly string[];
  readonly lines: readonly string[];
}

export function runQualityGate(options: QualityGateOptions): QualityGateReport {
  const lines: string[] = [];
  const checks: string[] = [];
  const format = checkFormatting({ rootDir: options.rootDir });
  const statics = checkStaticRules({ rootDir: options.rootDir });
  const links = checkLinks({ rootDir: options.rootDir, docs: options.docs });
  const manifest = checkManifestConsistency({
    rootDir: options.rootDir,
    configPath: options.configPath,
    manifestPath: options.manifestPath,
  });

  lines.push(...formatReportLines('Format', format), ...formatReportLines('Static', statics),
    ...formatLinkReport(links), ...formatManifestReport(manifest));
  checks.push('format', 'static', 'links', 'manifest');
  const ok = format.ok && statics.ok && links.ok && manifest.ok;
  lines.push(`Quality gate: ${ok ? 'PASS' : 'FAIL'} (${checks.length} checks)`);
  return { ok, checks, lines };
}
