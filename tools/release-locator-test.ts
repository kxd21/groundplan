/**
 * The catalog and the application publish releases into the same repository,
 * so "latest" is ambiguous. These checks pin the rule that picks the right one.
 */
import assert from 'node:assert/strict';
import { locateReleaseAsset, pickRelease } from '../src/catalog/release-locator.js';

let passed = 0;
const check = (name: string, fn: () => void | Promise<void>): Promise<void> =>
  Promise.resolve(fn()).then(() => {
    passed++;
    console.log(`  ok  ${name}`);
  });

const asset = (tag: string, name: string) => ({
  name,
  browser_download_url: `https://github.com/kxd21/groundplan-catalog/releases/download/${tag}/${name}`,
});

// The live shape on 2026-12-07: an app release is GitHub's "latest".
const releases = [
  { tag_name: 'app-v1.3.4', assets: [asset('app-v1.3.4', 'app-manifest.json')] },
  { tag_name: 'v1.1.0', assets: [asset('v1.1.0', 'manifest.json'), asset('v1.1.0', 'full.json')] },
  { tag_name: 'v1.0.0', assets: [asset('v1.0.0', 'manifest.json')] },
  { tag_name: 'app-v1.3.3', assets: [asset('app-v1.3.3', 'app-manifest.json')] },
  { tag_name: 'v1.10.0', draft: true, assets: [asset('v1.10.0', 'manifest.json')] },
  { tag_name: 'v2.0.0', prerelease: true, assets: [asset('v2.0.0', 'manifest.json')] },
  { tag_name: 'v1.2.0', assets: [] },
];

async function main(): Promise<void> {
  await check('catalog: newest v* release with a manifest, not the app release', () => {
    assert.equal(pickRelease(releases, 'v', 'manifest.json')?.tag, 'v1.1.0');
  });
  await check('app: newest app-v* release', () => {
    assert.equal(pickRelease(releases, 'app-v', 'app-manifest.json')?.tag, 'app-v1.3.4');
  });
  await check('versions compare numerically, not as text', () => {
    const list = [
      { tag_name: 'v1.9.0', assets: [asset('v1.9.0', 'manifest.json')] },
      { tag_name: 'v1.10.0', assets: [asset('v1.10.0', 'manifest.json')] },
    ];
    assert.equal(pickRelease(list, 'v', 'manifest.json')?.tag, 'v1.10.0');
  });
  await check('garbage in, null out', () => {
    assert.equal(pickRelease(null, 'v', 'manifest.json'), null);
    assert.equal(pickRelease({ message: 'API rate limit exceeded' }, 'v', 'manifest.json'), null);
    assert.equal(pickRelease([null, 4, { tag_name: 7 }], 'v', 'manifest.json'), null);
  });
  await check('falls back to the latest URL when the list cannot be read', async () => {
    const url = await locateReleaseAsset({
      tagPrefix: 'v',
      asset: 'manifest.json',
      fallbackUrl: 'fallback',
      fetchList: async () => null,
    });
    assert.equal(url, 'fallback');
  });
  await check('uses the list when it can be read', async () => {
    const url = await locateReleaseAsset({
      tagPrefix: 'v',
      asset: 'manifest.json',
      fallbackUrl: 'fallback',
      fetchList: async () => releases,
    });
    assert.equal(url, 'https://github.com/kxd21/groundplan-catalog/releases/download/v1.1.0/manifest.json');
  });

  console.log(`release-locator: ${passed} checks passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
