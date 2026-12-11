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

