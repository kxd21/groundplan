/**
 * Writes the generic box truss range into resources/modern-gear.json.
 *
 *   npx tsx tools/make-truss-gear.ts
 *
 * 12" and 20.5" box truss in the lengths shops stock, the corner blocks that
 * join them, and circle truss as full circles, halves and quarters. Re-running
 * replaces the entries it made (ids `gp:box-truss:*`) and leaves the rest of
 * the file alone. The plan symbols are drawn by src/catalog/truss-symbols.ts at
 * build time; dimensions here come from the same geometry.
 */

import { readFileSync, writeFileSync } from 'node:fs';

import type { CatalogProduct, CatalogTruss } from '../src/catalog/model.js';
import { trussSymbol } from '../src/catalog/truss-symbols.js';

const FILE = process.argv[2] ?? 'resources/modern-gear.json';
const INCH = 10;
const PREFIX = 'gp:box-truss:';

interface Size {
  key: string;
  label: string;
  section: number;
  chord: number;
  circles: number[];
}

const SIZES: Size[] = [
  { key: '12', label: '12"', section: 12, chord: 2, circles: [5, 10, 15, 20, 30] },
  // A 5 ft circle of 20.5" truss leaves a 19" hole: not something shops build.
  { key: '20-5', label: '20.5"', section: 20.5, chord: 2, circles: [10, 15, 20, 30] },
];
const LENGTHS = [2, 4, 5, 8, 10];
const BLOCKS: Array<{ key: string; label: string; ways: NonNullable<CatalogTruss['ways']>; use: string }> = [
  { key: '2way', label: '2-Way Corner', ways: ['right', 'front'], use: '90° corner in the same plane' },
  { key: '3way', label: '3-Way Corner', ways: ['right', 'front', 'down'], use: '90° corner with a leg down' },
  { key: '4way', label: '4-Way Tee', ways: ['left', 'right', 'front', 'down'], use: 'T junction with a leg down' },
  { key: '6way', label: '6-Way Block', ways: ['left', 'right', 'front', 'back', 'up', 'down'], use: 'Universal junction block, takes truss on every face' },
];
const ARCS: Array<{ key: string; label: string; sweep: number }> = [
  { key: 'full', label: 'Full Circle', sweep: 360 },
  { key: 'half', label: 'Half Circle', sweep: 180 },
  { key: 'quarter', label: 'Quarter Arc', sweep: 90 },
];

function segmentsFor(diameterFt: number): number {
  if (diameterFt <= 5) return 2;
  if (diameterFt <= 15) return 4;
  if (diameterFt <= 20) return 6;
  return 8;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

// Names stay plain ASCII: an em dash in an item name comes back as a control
// character once the plan is written to RV4.
const SOURCE = 'Nominal box truss: square section measured outside the chords, 2 in OD main chords (Tomcat / Show Solutions style)';

const made: CatalogProduct[] = [];
for (const size of SIZES) {
  const section = size.section * INCH;
  const common = {
    manufacturer: 'Generic',
    category: 'truss',
    department: 'Rigging',
  };
  for (const ft of LENGTHS) {
    const truss: CatalogTruss = { kind: 'straight', section: size.section, chord: size.chord };
    made.push({
      id: `${PREFIX}${size.key}-${ft}ft`,
      ...common,
      model: `${size.section}in box truss ${ft}ft`,
      name: `${size.label} Box Truss ${ft} ft`,
      dimensions: { width: ft * 12 * INCH, depth: section, height: section },
      specifications: {
        Section: `${size.section} in x ${size.section} in`,
        Length: `${ft} ft`,
        Chords: `${size.chord} in OD`,
        'Dimensions source': SOURCE,
      },
      tags: ['truss-segment', 'box-truss'],
      truss,
    } as CatalogProduct);
  }
  for (const b of BLOCKS) {
    const truss: CatalogTruss = { kind: 'block', section: size.section, chord: size.chord, ways: b.ways };
    made.push({
      id: `${PREFIX}${size.key}-block-${b.key}`,
      ...common,
      model: `${size.section}in box truss ${b.label.toLowerCase()}`,
      name: `${size.label} Box Truss Corner Block ${b.label}`,
      dimensions: { width: section, depth: section, height: section },
      specifications: {
        Section: `${size.section} in cube`,
        Joins: b.ways.join(', '),
        Use: b.use,
        'Dimensions source': SOURCE,
      },
      tags: ['truss-corner', 'box-truss'],
      truss,
    } as CatalogProduct);
  }
  for (const ft of size.circles) {
    for (const a of ARCS) {
      const truss: CatalogTruss = {
        kind: 'arc',
        section: size.section,
        chord: size.chord,
        diameter: ft * 12,
        sweep: a.sweep,
        ...(a.sweep === 360 ? { segments: segmentsFor(ft) } : {}),
      };
      const product = {
        id: `${PREFIX}${size.key}-circle-${ft}ft-${a.key}`,
        ...common,
        model: `${size.section}in circle truss ${ft}ft ${a.key}`,
        name: `${size.label} Circle Truss ${ft} ft ${a.label}`,
        truss,
      } as CatalogProduct;
      const symbol = trussSymbol(product)!;
      product.dimensions = { width: round(symbol.width), depth: round(symbol.height), height: section };
      product.specifications = {
        Section: `${size.section} in x ${size.section} in`,
        'Outside diameter': `${ft} ft`,
        'Inside diameter': `${round(ft * 12 - size.section * 2)} in`,
        Arc: a.sweep === 360 ? `Full circle in ${segmentsFor(ft)} segments` : `${a.sweep}°`,
        'Dimensions source': SOURCE,
      };
      product.tags = ['truss-segment', 'circle-truss', 'box-truss'];
      made.push(product);
    }
  }
}

// The generated entries always sit at the end of the file. Splice them in as
// text so the rest of the file keeps its exact formatting and a re-run only
// changes the truss entries.
const original = readFileSync(FILE, 'utf8');
const existing = JSON.parse(original) as CatalogProduct[];
const kept = existing.filter((p) => !p.id.startsWith(PREFIX));
if (existing.slice(kept.length).some((p) => !p.id.startsWith(PREFIX))) {
  throw new Error(`generated truss entries are not at the end of ${FILE}; move them there first`);
}
const firstMade = original.indexOf(`"id": "${PREFIX}`);
const head = (firstMade === -1 ? original.slice(0, original.lastIndexOf(']')) : original.slice(0, original.lastIndexOf('{', firstMade))).replace(/[\s,]*$/, '');
const body = made
  .map((p) => JSON.stringify(p, null, 2).replace(/^/gm, '  '))
  .join(',\n')
  .replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
writeFileSync(FILE, `${head},\n${body}\n]\n`);
console.log(`wrote ${made.length} truss items (${kept.length} other items kept) to ${FILE}`);
