/**
 * Draws the Loupedeck key pictures: one PNG per touch key and knob, from the
 * same line icons as the Stream Deck keys (src/shell/control-glyphs.ts), with
 * the title drawn in, since Loupedeck shows only the picture.
 *
 *   npm run make:loupedeck
 *
 * Writes resources/loupedeck/tiles.json (key → base64 PNG), which VenueDraft
 * puts into the Loupedeck profile as ActionIcons. Runs inside Electron, like
 * build:icon, so Chromium draws every key at exactly 90 × 90 @2x.
 * In the cloud: xvfb-run -a npx electron --no-sandbox tools/make-loupedeck-tiles.cjs
 */
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
require('tsx/cjs/api').register();

const ROOT = path.join(__dirname, '..');
const { deckTileSvg } = require('../src/shell/control-glyphs.ts');
const { CONTROL_SURFACE_ACTIONS } = require('../src/shell/control-surface.ts');
const { loupedeckTileKeys, LOUPEDECK_KNOB_TITLES } = require('../src/main/loupedeck.ts');

/** Loupedeck Live / CT touch keys are 90 px; drawn at 2x so they stay sharp. */
const SIZE = 180;

let win;
async function render(svg) {
  const html = `<!doctype html><html><head><style>html,body{margin:0;background:#000;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 60));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  const got = image.getSize();
  return (got.width === SIZE ? image : image.resize({ width: SIZE, height: SIZE, quality: 'best' })).toPNG();
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, useContentSize: true, webPreferences: { offscreen: true } });
  win.setContentSize(SIZE, SIZE);
  const tiles = {};
  for (const key of loupedeckTileKeys()) {
    const action = CONTROL_SURFACE_ACTIONS.find((candidate) => candidate.key === key);
    const title = action ? action.title : LOUPEDECK_KNOB_TITLES[key];
    if (!title) throw new Error(`No title for Loupedeck key ${key}`);
    tiles[key] = (await render(deckTileSvg(key, title, SIZE))).toString('base64');
  }
  const file = path.join(ROOT, 'resources', 'loupedeck', 'tiles.json');
  writeFileSync(file, JSON.stringify({ size: SIZE, tiles }, null, 1) + '\n');
  console.log(`Loupedeck: ${Object.keys(tiles).length} key pictures written to ${path.relative(ROOT, file)}`);
  app.quit();
});
