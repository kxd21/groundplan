#!/usr/bin/env node
/**
 * Draws the disk image's background.
 *
 *   npm run build:dmg-background
 *
 * The DMG window is the one surface a user cannot skip: it is on screen, by
 * definition, at the moment they install. A README sitting next to the app is
 * not — people drag the icon and close the window, which is exactly why the
 * Gatekeeper block then arrives as a surprise.
 *
 * So the instructions ARE the window. This renders them to a two-representation
 * TIFF, which is how macOS picks between standard and retina; two PNGs sitting
 * beside each other mean nothing to it. electron-builder reads
 * `build/background.tiff` and sizes the DMG window from it, so the layout here
 * and the icon coordinates in `electron-builder.yml` are two halves of one
 * design and have to move together.
 *
 * CommonJS on purpose: Electron never reaches `ready` when handed an .mjs main
 * script, so the ESM version of this hung with no output.
 */

const { execFileSync } = require('node:child_process');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'build');
const VERSION = require(path.join(ROOT, 'package.json')).version;

/**
 * Window size in points.
 *
 * Tall enough for two steps without the type shrinking, narrow enough that the
 * window still opens fully on a 1280-wide laptop screen.
 */
const WIDTH = 640;
const HEIGHT = 586;

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden;
    font-family: -apple-system, "SF Pro Text", "Helvetica Neue", Helvetica, Arial, sans-serif;
    -webkit-font-smoothing: antialiased; color: #1d1d1f; background: #000;
  }
  /* The icon band stays light on purpose: Finder draws the application and
     Applications icons over this artwork at x=170 and x=470, and their labels
     are dark text. Only the lower half goes black. */
  .install {
    position: absolute; inset: 0 0 auto 0; height: 238px;
    background: linear-gradient(180deg, #ffffff 0%, #f5f5f7 100%);
  }
  .step-label {
    display: inline-flex; align-items: center; justify-content: center;
    width: max-content; min-height: 22px; padding: 0 10px;
    border-radius: 999px; background: #1d1d1f; color: #fff;
    font-size: 10px; font-weight: 700; letter-spacing: .075em;
    line-height: 1; text-transform: uppercase;
  }
  .install .step-label {
    position: absolute; top: 23px; left: 50%; transform: translateX(-50%);
  }
  .headline {
    position: absolute; left: 0; right: 0; text-align: center;
    font-size: 20px; font-weight: 650; letter-spacing: -0.018em;
  }
  .install .headline { top: 54px; }
  .install-sub {
    position: absolute; top: 84px; left: 0; right: 0;
    color: #515154; font-size: 12px; text-align: center;
  }
  /* The arrow spans the gap between the icon slots the DMG places at x=170 and
     x=470, both at y=175. Nothing may be drawn inside those slots. */
  .arrow { position: absolute; top: 166px; left: 258px; width: 124px; height: 20px; }
  .gate {
    position: absolute; inset: 238px 0 0 0; padding: 22px 40px 14px;
    display: flex; flex-direction: column; color: #f5f5f7;
    background:
      radial-gradient(circle at 50% 0%, rgba(255, 255, 255, .10), transparent 60%),
      #000;
  }
  .gate .step-label { align-self: center; background: #fff; color: #000; }
  .gate-headline {
    margin-top: 9px; text-align: center;
    font-size: 18px; font-weight: 650; letter-spacing: -0.014em;
  }
  .gate-sub {
    margin: 5px auto 0; max-width: 520px; text-align: center;
    font-size: 11.5px; line-height: 1.45; color: #a1a1a6;
  }
  .card {
    margin-top: 14px; padding: 13px 16px;
    border: 1px solid rgba(255, 255, 255, .22); border-radius: 14px;
    background: rgba(255, 255, 255, .06);
    box-shadow: 0 0 40px rgba(255, 255, 255, .05);
  }
  .card ol { display: grid; gap: 8px; list-style: none; }
  .card li {
    display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 9px;
    align-items: center; color: #d1d1d6; font-size: 12.5px; line-height: 1.35;
  }
  .card li > span {
    display: grid; width: 20px; height: 20px; place-items: center;
    border-radius: 50%; background: #fff; color: #000;
    font-size: 10px; font-weight: 750;
  }
  .card b { font-weight: 650; color: #fff; }
  .older {
    margin-top: 10px; text-align: center; font-size: 10.5px; color: #a1a1a6;
  }
  .older b { color: #e5e5ea; font-weight: 600; }
  .footnote {
    margin-top: auto; text-align: center; font-size: 10px; line-height: 1.5; color: #8e8e93;
  }
  .footnote strong { color: #d1d1d6; font-weight: 600; }
</style></head>
<body>
  <div class="install">
    <div class="step-label">1 &middot; Install</div>
    <div class="headline">Drag VenueDraft to Applications</div>
    <div class="install-sub">Then open VenueDraft from Applications.</div>
    <svg class="arrow" viewBox="0 0 124 20" fill="none">
      <path d="M2 10 H108" stroke="#aeaeb2" stroke-width="2" stroke-linecap="round" stroke-dasharray="6 6"/>
      <path d="M104 4 L114 10 L104 16" stroke="#1d1d1f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </div>

  <div class="gate">
    <div class="step-label">2 &middot; First open, one time only</div>
    <div class="gate-headline">If macOS says it &ldquo;could not verify&rdquo; VenueDraft</div>
    <div class="gate-sub">
      That's expected. VenueDraft is free, so we don't pay Apple's $99 yearly fee that removes this warning.
    </div>
    <div class="card">
      <ol>
        <li><span>1</span><div>Click <b>Done</b> on the warning.</div></li>
        <li><span>2</span><div>Open <b>System Settings &rsaquo; Privacy &amp; Security</b> and <b>scroll to the bottom</b>.</div></li>
        <li><span>3</span><div>Click <b>Open Anyway</b>, enter your password, then click <b>Open Anyway</b> again.</div></li>
      </ol>
    </div>
    <div class="older">macOS 14 or earlier: <b>Control-click</b> VenueDraft in Applications, choose <b>Open</b>, then <b>Open</b>.</div>
    <div class="footnote">
      VenueDraft ${VERSION} &nbsp;&middot;&nbsp; Help: <strong>kxd21.github.io/venuedraft/download</strong>
    </div>
  </div>
</body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    useContentSize: true,
    webPreferences: { sandbox: false },
  });

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  // A beat for web fonts and layout to settle before the frame is taken.
  await new Promise((resolve) => setTimeout(resolve, 600));

  const shot = await win.webContents.capturePage();
  const { width, height } = shot.getSize();

  /*
   * `capturePage` returns device pixels, so on a retina machine this is already
   * the 2x representation. On a non-retina one it is not, and packing a 1x
   * image as the retina half would ship a blurry background — worth failing
   * over rather than discovering on somebody's laptop.
   */
  if (width !== WIDTH * 2 || height !== HEIGHT * 2) {
    console.error(
      `Expected a ${WIDTH * 2}x${HEIGHT * 2} capture from a retina display, got ${width}x${height}.\n` +
        'Run this on a Mac with a retina screen, or the DMG background will be soft.',
    );
    app.quit();
    process.exit(1);
  }

  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'background@2x.png'), shot.toPNG());
  writeFileSync(
    path.join(OUT, 'background.png'),
    shot.resize({ width: WIDTH, height: HEIGHT, quality: 'best' }).toPNG(),
  );

  // The supported way to build a multi-representation TIFF. `-cathidpicheck`
  // verifies the second image really is twice the first.
  execFileSync(
    'tiffutil',
    [
      '-cathidpicheck',
      path.join(OUT, 'background.png'),
      path.join(OUT, 'background@2x.png'),
      '-out',
      path.join(OUT, 'background.tiff'),
    ],
    { stdio: 'pipe' },
  );

  console.log(`build/background.tiff written — ${WIDTH}x${HEIGHT} @1x and @2x`);
  app.quit();
  process.exit(0);
});
