/** File extension extraction and normalization. */

import { EXTENSION_PATTERN } from '../../core/metadata/types.ts';

export interface ExtensionParts {
  /** Filename with the final extension removed. */
  readonly stem: string;
  /** Lowercase extension including the leading dot, or empty string when absent. */
  readonly extension: string;
  /** Original (non-lowercased) extension including the leading dot, or empty string. */
  readonly rawExtension: string;
}

/** Split a filename into stem and extension without decoding or path traversal. */
export function splitExtension(filename: string): ExtensionParts {
  if (typeof filename !== 'string' || filename.length === 0) {
    return { stem: '', extension: '', rawExtension: '' };
  }
  if (filename === '.' || filename === '..') {
    return { stem: filename, extension: '', rawExtension: '' };
  }
  const match = EXTENSION_PATTERN.exec(filename);
  if (!match) {
    return { stem: filename, extension: '', rawExtension: '' };
  }
  const rawExtension = match[0];
  const stem = filename.slice(0, filename.length - rawExtension.length);
  return { stem, extension: rawExtension.toLowerCase(), rawExtension };
}

/** True when the filename's extension matches the expected (case-insensitive) extension. */
export function hasExtension(filename: string, expected: string): boolean {
  if (typeof expected !== 'string' || !expected.startsWith('.')) {
    return false;
  }
  return splitExtension(filename).extension === expected.toLowerCase();
}
