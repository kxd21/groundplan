/**
 * Finding the newest release of one kind in a repository that publishes two.
 *
 * `kxd21/groundplan-catalog` carries both catalog releases (`v1.1.0`, assets
 * `manifest.json` …) and application releases (`app-v1.3.4`, asset
 * `app-manifest.json`). GitHub's `releases/latest` points at whichever was
 * published last, so a URL like `releases/latest/download/manifest.json`
 * silently 404s as soon as an application build ships — and a 404 looks
 * exactly like being offline, so nobody is told.
 *
 * This asks the releases API for the list, picks the highest semantic version
 * carrying the wanted tag prefix, and returns that release's asset URL. When
 * the API cannot be reached (rate limit, captive portal) it falls back to the
 * `latest` URL, which is no worse than before.
 *
 * Nothing here is a trust decision: the manifest found is still verified
 * against the pinned keys before anything is used.
 */

import { fetchJson } from './download.js';
import { compareVersions } from './model.js';

export const RELEASE_REPOSITORY = 'kxd21/groundplan-catalog';

export interface ReleaseSummary {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: Array<{ name?: unknown; browser_download_url?: unknown }>;
}

/** Picks the newest release whose tag is `<prefix><major>.<minor>.<patch>` and carries `asset`. */
export function pickRelease(
  releases: unknown,
  tagPrefix: string,
  asset: string,
): { tag: string; version: string; url: string } | null {
  if (!Array.isArray(releases)) return null;
  const pattern = new RegExp(`^${tagPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+\\.\\d+\\.\\d+)$`);
  let best: { tag: string; version: string; url: string } | null = null;
  for (const raw of releases as ReleaseSummary[]) {
    if (!raw || typeof raw.tag_name !== 'string' || raw.draft === true || raw.prerelease === true) continue;
    const match = pattern.exec(raw.tag_name);
    if (!match) continue;
    const file = (raw.assets ?? []).find((a) => a?.name === asset);
    if (!file) continue;
    const url =
      typeof file.browser_download_url === 'string'
        ? file.browser_download_url
        : `https://github.com/${RELEASE_REPOSITORY}/releases/download/${raw.tag_name}/${asset}`;
    if (!best || compareVersions(match[1], best.version) > 0) {
      best = { tag: raw.tag_name, version: match[1], url };
    }
  }
  return best;
}

export interface LocateInput {
  tagPrefix: string;
  asset: string;
  /** Used when the releases list cannot be read. */
  fallbackUrl: string;
  signal?: AbortSignal;
  /** Injectable for tests. */
  fetchList?: (url: string, signal?: AbortSignal) => Promise<unknown>;
}

/** Resolves the download URL of `asset` in the newest matching release. */
export async function locateReleaseAsset(input: LocateInput): Promise<string> {
  const fetchList = input.fetchList ?? ((url: string, signal?: AbortSignal) => fetchJson<unknown>(url, signal));
  const list = await fetchList(
    `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases?per_page=100`,
    input.signal,
  );
  return pickRelease(list, input.tagPrefix, input.asset)?.url ?? input.fallbackUrl;
}
