/** Byte-exact checksum helpers used to prove content was not altered. */

import crypto from 'node:crypto';
import fs from 'node:fs';
import type { ChecksumAlgorithm } from './types.ts';

export const DEFAULT_ALGORITHM: ChecksumAlgorithm = 'sha256';

export function isSupportedAlgorithm(value: unknown): value is ChecksumAlgorithm {
  return value === 'sha256';
}

/** Compute the hex digest of a file without any text decoding or newline conversion. */
export function hashFile(filePath: string, algorithm: ChecksumAlgorithm = DEFAULT_ALGORITHM): string {
  if (!isSupportedAlgorithm(algorithm)) {
    throw new Error(`Unsupported checksum algorithm: ${String(algorithm)}`);
  }
  const hash = crypto.createHash(algorithm);
  const bytes = fs.readFileSync(filePath);
  hash.update(bytes);
  return hash.digest('hex');
}

/** Compute the hex digest of an in-memory byte buffer. */
export function hashBytes(bytes: Uint8Array, algorithm: ChecksumAlgorithm = DEFAULT_ALGORITHM): string {
  if (!isSupportedAlgorithm(algorithm)) {
    throw new Error(`Unsupported checksum algorithm: ${String(algorithm)}`);
  }
  return crypto.createHash(algorithm).update(bytes).digest('hex');
}

/** Verify that the file on disk matches the expected digest and byte size. */
export function verifyFile(
  filePath: string,
  expectedChecksum: string,
  expectedSize?: number,
  algorithm: ChecksumAlgorithm = DEFAULT_ALGORITHM,
): { ok: boolean; actualChecksum: string; actualSize: number } {
  const bytes = fs.readFileSync(filePath);
  const actualChecksum = hashBytes(bytes, algorithm);
  const actualSize = bytes.byteLength;
  const checksumOk = actualChecksum === expectedChecksum;
  const sizeOk = expectedSize === undefined || actualSize === expectedSize;
  return { ok: checksumOk && sizeOk, actualChecksum, actualSize };
}
