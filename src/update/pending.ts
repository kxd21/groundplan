/**
 * Install now, restart later.
 *
 * The update is downloaded and checked against its signed hash right away, then
 * left staged in the updates folder. It goes in when the person next quits, or,
 * if the app never got to quit cleanly (a crash, a force quit, a shutdown), the
 * next time it launches. This note is what remembers it between the two.
 */

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { compareVersions } from '../catalog/model.js';

export interface PendingUpdate {
  /** The version waiting to go in. */
  version: string;
  /** The version that staged it; a launch on anything else drops the note. */
  from: string;
  archivePath: string;
  sha256: string;
  /** When it was staged, ISO. */
  at: string;
}

const FILE = 'pending-update.json';

function safeVersion(value: unknown): string | null {
  return typeof value === 'string' && /^\d+(\.\d+){0,3}$/.test(value) ? value : null;
}

export function parsePendingUpdate(value: unknown): PendingUpdate | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const version = safeVersion(record.version);
  const from = safeVersion(record.from);
  if (!version || !from) return null;
  if (typeof record.archivePath !== 'string' || !record.archivePath) return null;
  if (typeof record.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(record.sha256)) return null;
  return {
    version,
    from,
    archivePath: record.archivePath,
    sha256: record.sha256.toLowerCase(),
    at: typeof record.at === 'string' ? record.at : new Date(0).toISOString(),
  };
}

export async function loadPendingUpdate(userData: string): Promise<PendingUpdate | null> {
  try {
    return parsePendingUpdate(JSON.parse(await readFile(join(userData, FILE), 'utf8')));
  } catch {
    return null;
  }
}

export async function savePendingUpdate(userData: string, pending: PendingUpdate): Promise<void> {
  await mkdir(userData, { recursive: true });
  await writeFile(join(userData, FILE), `${JSON.stringify(pending, null, 2)}\n`, 'utf8');
}

export async function clearPendingUpdate(userData: string): Promise<void> {
  await rm(join(userData, FILE), { force: true });
}

/**
 * Whether a staged update still applies to the copy that is running.
 *
 * It does only when this is the version that staged it and the staged one is
 * newer. A copy reinstalled by hand, or already updated some other way, drops
 * the note rather than installing over the top.
 */
export function pendingStillApplies(pending: PendingUpdate | null, running: string): pending is PendingUpdate {
  if (!pending) return false;
  return pending.from === running && compareVersions(pending.version, running) > 0;
}
