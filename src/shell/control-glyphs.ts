/**
 * The line icons and key art for hardware buttons (Stream Deck keys,
 * Loupedeck touch keys, and the Settings preview of both), from one list so
 * every deck looks the same.
 *
 * Art follows the app: dark keys, white line icons, the accent blue only as a
 * thin mark so a VenueDraft key is recognizable among other apps' keys.
 *
 * No Electron or DOM imports: the plugin packer and the tests use this.
 */

/** 24×24 line icons (stroke, round caps), drawn for this plugin. */
export const CONTROL_GLYPHS: Record<string, string[]> = {
  'new-plan': [
    'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z',
    'M14 2v4a2 2 0 0 0 2 2h4',
    'M9 15h6',
    'M12 18v-6',
  ],
  hand: [
    'M18 11V6a2 2 0 0 0-4 0',
    'M14 10V4a2 2 0 0 0-4 0v2',
    'M10 10.5V6a2 2 0 0 0-4 0v8',
    'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
  ],
  rotate: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  'rotate-left': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
  export: ['M12 15V3', 'M7 8l5-5 5 5', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'],
  'export-dxf': ['M12 15V3', 'M7 8l5-5 5 5', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 18h10'],
  'new-asset': [
    'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z',
    'M12 22V12',
    'M3.29 7 12 12l8.71-5',
  ],
  calculator: [
    'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z',
    'M8 6h8',
    'M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01',
  ],
  select: ['M4 4l7.07 17 2.51-7.39L21 11.07z'],
  undo: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  redo: ['m15 14 5-5-5-5', 'M20 9H9.5a5.5 5.5 0 0 0 0 11H13'],
  fit: [
    'M8 3H5a2 2 0 0 0-2 2v3',
    'M21 8V5a2 2 0 0 0-2-2h-3',
    'M3 16v3a2 2 0 0 0 2 2h3',
    'M16 21h3a2 2 0 0 0 2-2v-3',
  ],
  save: [
    'M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
    'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7',
    'M7 3v4a1 1 0 0 0 1 1h7',
  ],
  'place-gear': ['M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 10a4 4 0 1 0 0 8a4 4 0 1 0 0-8z', 'M12 6h.01'],
  'open-plan': [
    'M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
  ],
  palette: ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3'],
  'rotate-15': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M12 12l4-2'],
  'rotate-left-15': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 12l-4-2'],
  duplicate: ['M8 8h12v12H8z', 'M4 16V4h12'],
  'flip-h': ['M12 3v18', 'M8 7 3 12l5 5', 'M16 7l5 5-5 5'],
  'flip-v': ['M3 12h18', 'M7 8l5-5 5 5', 'M7 16l5 5 5-5'],
  'to-front': ['M4 4h10v10H4z', 'M10 10h10v10H10z', 'M10 4v0'],
  'to-back': ['M10 10h10v10H10z', 'M4 4h10v10H4z'],
  group: ['M3 3h7v7H3z', 'M14 14h7v7h-7z', 'M10 6h4v4', 'M6 10v4h4'],
  ungroup: ['M3 3h7v7H3z', 'M14 14h7v7h-7z'],
  'nudge-up': ['M12 19V5', 'M5 12l7-7 7 7'],
  'nudge-down': ['M12 5v14', 'M19 12l-7 7-7-7'],
  'nudge-left': ['M19 12H5', 'M12 19l-7-7 7-7'],
  'nudge-right': ['M5 12h14', 'M12 5l7 7-7 7'],
  'nudge-big-up': ['M12 21V7', 'M5 14l7-7 7 7', 'M5 3h14'],
  'nudge-big-down': ['M12 3v14', 'M19 10l-7 7-7-7', 'M5 21h14'],
  'nudge-big-left': ['M21 12H7', 'M14 19l-7-7 7-7', 'M3 5v14'],
  'nudge-big-right': ['M3 12h14', 'M10 5l7 7-7 7', 'M21 5v14'],
  deselect: ['M20 6 9 17l-5-5'],
  'wall-push': ['M4 3v18', 'M10 12h10', 'M16 8l4 4-4 4'],
  'wall-length': ['M3 12h18', 'M7 8l-4 4 4 4', 'M17 8l4 4-4 4'],
  'wall-curve': ['M4 18Q12 2 20 18'],
  'wall-out': ['M3 20h18', 'M12 4v12', 'M6 10h12'],
  'wall-in': ['M3 20h18', 'M6 10h12'],
  'wall-next': ['M3 20h18', 'M9 15l6-5-6-5'],
  'wall-prev': ['M3 20h18', 'M15 15l-6-5 6-5'],
  'edit-room': ['M3 3h18v18H3z', 'M3 12h7', 'M14 3v6'],
  'zoom-in': ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'],
  'zoom-out': ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3', 'M8 11h6'],
  'view-left': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M9 9h6v6H9z'],
  'view-right': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M9 9h6v6H9z'],
  'view-north': ['M12 2l5 11h-10z', 'M12 13v9'],
  'view-3d': [
    'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z',
    'M12 22V12',
    'M3.29 7 12 12l8.71-5',
  ],
  'view-top': ['M4 4h16v16H4z', 'M4 12h16', 'M12 4v16'],
  grid: ['M3 3h18v18H3z', 'M9 3v18', 'M15 3v18', 'M3 9h18', 'M3 15h18'],
  snap: ['M6 3v8a6 6 0 0 0 12 0V3', 'M6 7h4', 'M14 7h4'],
  'num-backspace': ['M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z', 'M18 9l-6 6', 'M12 9l6 6'],
  'num-enter': ['M9 10l-5 5 5 5', 'M20 4v7a4 4 0 0 1-4 4H4'],
  'num-tab': ['M3 12h14', 'M13 8l4 4-4 4', 'M21 6v12'],
  // Loupedeck knobs (turn one way or the other).
  'undo-redo': ['M7 13 3 9l4-4', 'M3 9h7', 'M17 13l4-4-4-4', 'M21 9h-7', 'M8 19h8'],
  'rotate-turn': ['M4 12a8 8 0 0 1 14.5-4.6', 'M19 3v4.5h-4.5', 'M20 12a8 8 0 0 1-14.5 4.6', 'M5 21v-4.5h4.5'],
  'zoom-turn': ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3', 'M7.5 11h2', 'M12.5 11h2', 'M13.5 10v2'],
};

/** Keys that show their title large instead of a glyph: the number pad. */
export function isTextKey(key: string): boolean {
  return key.startsWith('num-') && !CONTROL_GLYPHS[key];
}

/** A plain key face for the number pad: Stream Deck draws the digit as a big title. */
export function textKeyImage(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232327"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>` +
    `<rect width="144" height="144" fill="url(#g)"/>` +
    `<rect x="62" y="8" width="20" height="4" rx="2" fill="#5e5ce6"/>` +
    `</svg>\n`
  );
}

/** The plan mark from the app icon, as a white line icon. */
export const MARK = ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M7.6 15.6V8.6h5.8v7', 'M13.4 12h3.3'];

export const ACCENT = '#0a84ff';

export function glyphPaths(d: string[], width: number): string {
  return d
    .map(
      (path) =>
        `<path d="${path}" fill="none" stroke="#ffffff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
}

/** Monochrome white on transparent: the Stream Deck action list draws these. */
export function listIcon(d: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">${glyphPaths(d, 2)}</svg>\n`;
}

/** The key face: 144×144, glyph in the upper part, title drawn by Stream Deck below. */
export function keyImage(d: string[]): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232327"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>` +
    `<rect width="144" height="144" fill="url(#g)"/>` +
    `<rect x="62" y="8" width="20" height="4" rx="2" fill="${ACCENT}"/>` +
    `<g transform="translate(50 22) scale(1.8333)">${glyphPaths(d, 1.9)}</g>` +
    `</svg>\n`
  );
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const TILE_FONT = 'Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif';

/**
 * A whole key with its title drawn in, the way Stream Deck shows our keys:
 * for decks that draw no title of their own (Loupedeck touch keys) and for
 * the preview in Settings. `size` is the pixel size; the drawing is 144 units.
 * Number-pad keys show their title large in the middle.
 */
export function deckTileSvg(key: string, title: string, size = 144): string {
  const glyph = CONTROL_GLYPHS[key];
  const lines = title.split('\n').map(escapeXml);
  const open =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 144 144">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232327"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>` +
    `<rect width="144" height="144" fill="url(#g)"/>`;
  if (!glyph) {
    const fontSize = lines.join('').length > 2 ? 40 : 60;
    return (
      open +
      `<rect x="62" y="8" width="20" height="4" rx="2" fill="#5e5ce6"/>` +
      `<text x="72" y="${72 + fontSize * 0.36}" text-anchor="middle" font-family="${TILE_FONT}" font-size="${fontSize}" font-weight="500" fill="#ffffff">${lines.join(' ')}</text>` +
      `</svg>\n`
    );
  }
  // A title that is only a symbol (⌫) repeats the glyph: show the glyph alone, larger.
  if (!/[A-Za-z0-9]/.test(title)) {
    return (
      open +
      `<rect x="62" y="8" width="20" height="4" rx="2" fill="${ACCENT}"/>` +
      `<g transform="translate(42 42) scale(2.5)">${glyphPaths(glyph, 1.7)}</g>` +
      `</svg>\n`
    );
  }
  const lineHeight = 21;
  const lastBaseline = 128;
  const text = lines
    .map(
      (line, index) =>
        `<text x="72" y="${lastBaseline - (lines.length - 1 - index) * lineHeight}" text-anchor="middle" font-family="${TILE_FONT}" font-size="19" font-weight="600" fill="#ffffff">${line}</text>`,
    )
    .join('');
  // The glyph sits a little higher than on a Stream Deck key, to leave room for two title lines.
  return (
    open +
    `<rect x="62" y="8" width="20" height="4" rx="2" fill="${ACCENT}"/>` +
    `<g transform="translate(51 ${lines.length > 1 ? 20 : 26}) scale(1.75)">${glyphPaths(glyph, 1.9)}</g>` +
    text +
    `</svg>\n`
  );
}
