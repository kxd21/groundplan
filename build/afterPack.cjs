/**
 * Ad-hoc signs the macOS app after packaging.
 *
 * Apple Silicon refuses to launch an arm64 binary with no signature at all, so
 * an unsigned build that runs fine on the machine that made it is dead on
 * arrival anywhere else. An ad-hoc signature ("-") costs nothing, needs no
 * Developer ID, and makes the binary loadable; Gatekeeper still asks the user
 * to approve it the first time, which is expected for an unnotarised app.
 */

const { execFileSync } = require('node:child_process');
const { existsSync, mkdtempSync, copyFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

/**
 * Adds the macOS 26 icon (build/icon.icon, made for Icon Composer) next to the
 * classic icon.icns. macOS 26 reads Assets.car and gets the light, dark and
 * tinted versions; older macOS keeps using icon.icns, which has our hand-drawn
 * small and medium sizes. Needs Xcode 26's actool; without it the app simply
 * keeps the classic icon. Runs before signing so the signature covers it.
 */
function addLiquidGlassIcon(context, app) {
  const source = join(context.packager.projectDir, 'build', 'icon.icon');
  if (!existsSync(source)) return;
  const work = mkdtempSync(join(tmpdir(), 'vd-icon-'));
  try {
    const out = join(work, 'out');
    execFileSync('mkdir', ['-p', out]);
    // actool names the app icon after the bundle, so copy it as Icon.icon.
    execFileSync('cp', ['-R', source, join(work, 'Icon.icon')]);
    execFileSync(
      'actool',
      [
        join(work, 'Icon.icon'),
        '--compile', out,
        '--output-format', 'human-readable-text',
        '--notices', '--warnings',
        '--output-partial-info-plist', join(out, 'partial.plist'),
        '--app-icon', 'Icon',
        '--include-all-app-icons',
        '--enable-on-demand-resources', 'NO',
        '--development-region', 'en',
        '--target-device', 'mac',
        '--minimum-deployment-target', '26.0',
        '--platform', 'macosx',
      ],
      { stdio: 'pipe' },
    );
    copyFileSync(join(out, 'Assets.car'), join(app, 'Contents', 'Resources', 'Assets.car'));
    const plist = join(app, 'Contents', 'Info.plist');
    try {
      execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Delete :CFBundleIconName', plist], { stdio: 'pipe' });
    } catch {
      // not there yet
    }
    execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Add :CFBundleIconName string Icon', plist], { stdio: 'pipe' });
    console.log('  • added the macOS 26 icon (light, dark and tinted)');
  } catch (error) {
    console.warn(`  • macOS 26 icon skipped, classic icon kept: ${String(error.message).split('\n')[0]}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;

  addLiquidGlassIcon(context, join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`));

  // A signed build gets a real Developer ID signature from electron-builder
  // after this hook. Ad-hoc signing here would overwrite it and put the app
  // straight back to "Apple could not verify this software".
  if (process.env.GROUNDPLAN_SIGNED === '1') {
    console.log('  • skipping ad-hoc signature: Developer ID build');
    return;
  }

  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  try {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'pipe' });
    /*
     * Re-sign the outer bundle with a designated requirement of its bundle id
     * alone. An ad-hoc signature's default requirement is the exact code hash,
     * so macOS privacy permissions (Documents, Downloads, Desktop folders) were
     * tied to one build and asked for again after every update or reinstall.
     * Nested helpers keep their own default requirement from the pass above.
     */
    const bundleId = context.packager.appInfo.id;
    execFileSync(
      'codesign',
      ['--force', '--sign', '-', '--identifier', bundleId, `-r=designated => identifier "${bundleId}"`, app],
      { stdio: 'pipe' },
    );
    execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'pipe' });
    console.log(`  • ad-hoc signed  ${app} (stable requirement: ${bundleId})`);
  } catch (error) {
    // Not fatal: the build is still usable on Intel and for local testing.
    console.warn(`  • ad-hoc signing failed: ${error.message}`);
  }
};
