/**
 * Publishes an application release.
 *
 * Packages the built app, signs a manifest with the same Ed25519 key the
 * catalog uses, and writes both ready to attach to a GitHub release. Installed
 * copies check that manifest, verify the signature, and update themselves — no
 * reinstalling, and no Apple Developer ID.
 *
 *   npm run dist:mac && npm run dist:win
 *   npx tsx tools/app-release.ts --version 1.3.2
 *   gh release create app-v1.3.2 -R kxd21/groundplan-catalog \
 *     --title "VenueDraft 1.3.2" dist-app/app-manifest.json dist-app/*.zip \
 *     release/VenueDraft-Setup-1.3.2-win-x64.exe
 *
 * Pass --minimum-version X.Y.Z to force every installed copy older than X.Y.Z
 * onto this release (Update Now or Quit, no Later). --required is shorthand for
 * --minimum-version <this version>.
 *
 * Windows is required: the Setup .exe is what Help → Check for Updates installs.
 * Pass --allow-missing-windows only for an intentional Mac-only channel cut.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sign as cryptoSign } from 'node:crypto';

import { canonicalise, sha256 } from '../src/catalog/manifest.js';
import type { AppManifest, AppPackage } from '../src/update/app-update.js';
import { releaseFor } from '../src/update/changelog.js';

function arg(name: string, fallback?: string): string {
  const at = process.argv.indexOf(`--${name}`);
  const value = at === -1 ? undefined : process.argv[at + 1];
  if (value === undefined && fallback === undefined) {
    console.error(`missing --${name}`);
    process.exit(1);
  }
  return value ?? fallback!;
}

const version = arg('version');
const outDir = arg('out', 'dist-app');
const releaseDir = arg('release', 'release');
const keyPath = arg('key', 'catalog-signing-key.pem');
const baseUrl = arg(
  'base-url',
  `https://github.com/kxd21/groundplan-catalog/releases/download/app-v${version}`,
);

const privateKey =
  process.env.CATALOG_SIGNING_KEY ?? (existsSync(keyPath) ? readFileSync(keyPath, 'utf8') : '');
if (!privateKey) {
  console.error(`no signing key. Set CATALOG_SIGNING_KEY or place one at ${keyPath}.`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

const packages: Record<string, AppPackage> = {};
let windowsArtifact: string | undefined;

/**
 * Zips a macOS bundle with `ditto`.
 *
 * `zip` mangles the symlinks inside a framework bundle; `ditto -c -k
 * --keepParent` is what Apple's own tooling uses and what the installer script
 * expects to unpack.
 */
function packMac(appPath: string, key: string, label: string): void {
  if (!existsSync(appPath)) {
    console.log(`  ${label.padEnd(14)} not built, skipped`);
    return;
  }
  const archive = join(outDir, `VenueDraft-${version}-${label}.zip`);
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', appPath, archive]);
  const bytes = statSync(archive).size;
  packages[key] = {
    url: `${baseUrl}/${archive.split('/').pop()}`,
    bytes,
    sha256: sha256(readFileSync(archive)),
  };
  console.log(`  ${label.padEnd(14)} ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

packMac(join(releaseDir, 'mac-arm64', 'VenueDraft.app'), 'darwin-arm64', 'mac-arm64');
packMac(join(releaseDir, 'mac', 'VenueDraft.app'), 'darwin-x64', 'mac-x64');

/**
 * Finds the Windows installer by shape rather than by exact name.
 *
 * electron-builder's artifact naming is configurable and has already changed
 * once; matching on "a setup .exe carrying this version" survives that, and
 * fails loudly rather than silently publishing a release with no Windows build.
 */
const windowsInstaller = readdirSync(releaseDir)
  .filter((f) => f.toLowerCase().endsWith('.exe'))
  .filter((f) => f.includes(version))
  .filter((f) => /setup/i.test(f))
  .map((f) => join(releaseDir, f))
  .find(existsSync);

if (windowsInstaller) {
  const bytes = statSync(windowsInstaller).size;
  const fileName = windowsInstaller.split('/').pop()!;
  // Keep the URL unescaped when the name is already URL-safe — matches how
  // macOS packages are published and what Help → Check for Updates downloads.
  packages['win32-x64'] = {
    url: `${baseUrl}/${fileName}`,
    bytes,
    sha256: sha256(readFileSync(windowsInstaller)),
  };
  console.log(`  ${'win-x64'.padEnd(14)} ${(bytes / 1024 / 1024).toFixed(1)} MB  (${fileName})`);
  windowsArtifact = windowsInstaller;
} else if (process.argv.includes('--allow-missing-windows')) {
  console.log(`  ${'win-x64'.padEnd(14)} skipped (--allow-missing-windows)`);
} else {
  console.error(
    `no Setup .exe for ${version} in ${releaseDir}/. Windows installs cannot update over the air without it.\n` +
      `Build with: npm run dist:win\n` +
      `Or pass --allow-missing-windows to publish Mac-only.`,
  );
  process.exit(1);
}

if (Object.keys(packages).length === 0) {
  console.error('nothing was packaged — build the application first');
  process.exit(1);
}

const minimumVersion = process.argv.includes('--required') ? version : arg('minimum-version', '');
if (minimumVersion && !/^\d+\.\d+\.\d+$/.test(minimumVersion)) {
  console.error(`--minimum-version must look like 1.3.9, got "${minimumVersion}"`);
  process.exit(1);
}

// What the update prompt lists under "What's new": this version's entry in
// src/update/changelog.ts. Write it there before publishing.
const changelogEntry = releaseFor(version);
if (!changelogEntry) {
  console.warn(`  note        no changelog entry for ${version} in src/update/changelog.ts; the prompt will not list changes`);
}

const manifest: AppManifest = {
  schema: 1,
  version,
  released: new Date().toISOString(),
  notes: arg('notes', ''),
  ...(minimumVersion ? { minimumVersion } : {}),
  ...(changelogEntry ? { title: changelogEntry.title, changes: changelogEntry.changes } : {}),
  packages,
};
manifest.signature = cryptoSign(null, Buffer.from(canonicalise(manifest), 'utf8'), privateKey).toString(
  'base64',
);

writeFileSync(join(outDir, 'app-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`\napplication ${version}`);
console.log(`  platforms   ${Object.keys(packages).join(', ')}`);
console.log(`  required    ${minimumVersion ? `every copy older than ${minimumVersion}` : 'no (users may choose Later)'}`);
console.log(`  signed      ${manifest.signature.slice(0, 16)}…`);
console.log(`  written to  ${outDir}/`);
console.log(`\nAttach to a release with:`);
console.log(`  gh release create app-v${version} --title "VenueDraft ${version}" \\`);
console.log(`    ${outDir}/app-manifest.json ${outDir}/*.zip${windowsArtifact ? ` \\\n    ${JSON.stringify(windowsArtifact)}` : ''}`);
