/**
 * Builds every app icon file from one drawing: build/icon.svg.
 *
 *   npm run build:icon
 *
 * build/icon-small.svg is the same icon simplified for 16 to 32 px, and
 * build/icon-medium.svg a lighter version for 33 to 128 px (Dock, Finder,
 * taskbar), so the details don't run together when the icon is small.
 *
 * Writes:
 *   build/icon.iconset/*.png   the macOS sizes, 16 pt to 512 pt @2x
 *   build/icon.icns            the Mac app and DMG icon (PNG chunks, no iconutil needed)
 *   build/icon.ico             the Windows exe, installer and taskbar icon
 *   build/icon-1024.png        Linux AppImage and anything else that wants one big PNG
 *   build/icon.svg.png         preview of the source drawing
 *   docs/download/icon-*.png   favicon and home-screen icon for the download page
 *   resources/stream-deck/.../imgs/plugin/icon(@2x).png
 *
 * The drawing sits on Apple's macOS icon grid: an 824 px rounded tile inside a
 * 1024 canvas, with room for the shadow. Windows icons are drawn edge to edge,
 * so the .ico is rendered from the same drawing cropped to the tile.
 *
 * Runs inside Electron (already a dev dependency) with offscreen rendering, so
 * every size is drawn by Chromium at exactly that many pixels on any machine,
 * retina or not.
 */
const { mkdirSync, readFileSync, writeFileSync, copyFileSync } = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const SVG = readFileSync(path.join(BUILD, 'icon.svg'), 'utf8');
/**
 * A simpler drawing for 32 px and below (bigger tables, no chairs or dimension
 * line), the way Apple's own icons drop detail at list sizes.
 */
const SMALL_SVG = readFileSync(path.join(BUILD, 'icon-small.svg'), 'utf8');
const SMALL_MAX = 32;
/** Fewer, more widely spaced details for 33 to 128 px. */
const MEDIUM_SVG = readFileSync(path.join(BUILD, 'icon-medium.svg'), 'utf8');
const MEDIUM_MAX = 128;

/** The tile with a little air, for Windows, where icons fill their square. */
const TILE_VIEWBOX = '84 84 856 856';

function svgAt(size, viewBox) {
  let svg = (size <= SMALL_MAX ? SMALL_SVG : size <= MEDIUM_MAX ? MEDIUM_SVG : SVG).replace(/\swidth="\d+"/, ` width="${size}"`).replace(/\sheight="\d+"/, ` height="${size}"`);
  if (viewBox) svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${viewBox}"`);
  return svg;
}

let win;
async function render(size, viewBox) {
  win.setContentSize(size, size);
  const html = `<!doctype html><html><head><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block}</style></head><body>${svgAt(size, viewBox)}</body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 120));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  const got = image.getSize();
  const png = got.width === size ? image.toPNG() : image.resize({ width: size, height: size, quality: 'best' }).toPNG();
  return png;
}

/** ICNS made of PNG chunks. macOS 10.7+ reads these directly. */
function icns(chunks) {
  const parts = chunks.map(([type, png]) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

/** ICO made of PNG entries. Windows Vista and later read these directly. */
function ico(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach(([size, png], i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...entries.map(([, png]) => png)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 1024,
    height: 1024,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  win.webContents.setFrameRate(60);

  const mac = {};
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) mac[size] = await render(size);

  const iconset = path.join(BUILD, 'icon.iconset');
  mkdirSync(iconset, { recursive: true });
  for (const pt of [16, 32, 128, 256, 512]) {
    writeFileSync(path.join(iconset, `icon_${pt}x${pt}.png`), mac[pt]);
    writeFileSync(path.join(iconset, `icon_${pt}x${pt}@2x.png`), mac[pt * 2]);
  }
  writeFileSync(
    path.join(BUILD, 'icon.icns'),
    icns([
      ['icp4', mac[16]],
      ['icp5', mac[32]],
      ['icp6', mac[64]],
      ['ic07', mac[128]],
      ['ic08', mac[256]],
      ['ic09', mac[512]],
      ['ic10', mac[1024]],
      ['ic11', mac[32]],
      ['ic12', mac[64]],
      ['ic13', mac[512]],
      ['ic14', mac[1024]],
    ]),
  );
  writeFileSync(path.join(BUILD, 'icon-1024.png'), mac[1024]);
  writeFileSync(path.join(BUILD, 'icon.svg.png'), mac[1024]);

  const win32 = [];
  for (const size of [16, 24, 32, 48, 64, 128, 256]) win32.push([size, await render(size, TILE_VIEWBOX)]);
  writeFileSync(path.join(BUILD, 'icon.ico'), ico(win32));

  const site = path.join(ROOT, 'docs', 'download');
  writeFileSync(path.join(site, 'icon-32.png'), await render(32, TILE_VIEWBOX));
  writeFileSync(path.join(site, 'icon-180.png'), await render(180, TILE_VIEWBOX));

  const deck = path.join(ROOT, 'resources', 'stream-deck', 'com.groundplan.controls.sdPlugin', 'imgs', 'plugin');
  copyFileSync(path.join(iconset, 'icon_256x256.png'), path.join(deck, 'icon.png'));
  copyFileSync(path.join(iconset, 'icon_256x256@2x.png'), path.join(deck, 'icon@2x.png'));

  console.log('App icons written from build/icon.svg');
  app.quit();
});
