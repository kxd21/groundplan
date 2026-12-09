/**
 * Squares up equipment icons that were harvested at an angle.
 *
 *   npx tsx tools/straighten-icons.ts <inventory.json | products.json> [--write]
 *
 * Before `sanitiseIcon` learned about rotation, a shape placed at 30° in the
 * source plan was harvested at 30°, and its tilted bounding box became the
 * item's size — a 20.5in x 23.23in chair was catalogued as 30in x 29in. This
 * rewrites those icons with `straightenIcon` and, where the stored size was
 * taken from the tilted icon, corrects the size to match.
 *
 * Accepts a VenueDraft inventory file (`items[].tracedIcon`, `width`/`height`)
 * or a catalog products array (`[].icon`, `dimensions.width`/`depth`). Dry run
 * unless `--write` is given.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { straightenIcon, type CatalogIcon } from '../src/catalog/icon.js';

const file = process.argv[2];
const write = process.argv.includes('--write');
if (!file) {
  console.error('usage: straighten-icons <inventory.json | products.json> [--write]');
  process.exit(1);
}

const raw = readFileSync(file, 'utf8');
const data = JSON.parse(raw) as unknown;
const near = (a: number | undefined, b: number): boolean => typeof a === 'number' && Math.abs(a - b) <= 1;

let changed = 0;
const report: string[] = [];

function fix(
  name: string,
  icon: CatalogIcon | undefined,
  size: { get: () => [number | undefined, number | undefined]; set: (w: number, h: number) => void },
): CatalogIcon | undefined {
  if (!icon?.paths?.length) return icon;
  const next = straightenIcon(icon);
  if (next === icon) return icon;
  changed++;
  const [w, h] = size.get();
  let sized = '';
  if (near(w, icon.width) && near(h, icon.height)) {
    size.set(next.width, next.height);
    sized = ', size corrected';
  }
  report.push(
    `  ${name}: ${icon.width} x ${icon.height} -> ${next.width} x ${next.height}${sized}`,
  );
  return next;
}

if (Array.isArray(data)) {
  for (const product of data as Array<{ name: string; icon?: CatalogIcon; dimensions?: { width?: number; depth?: number } }>) {
    product.icon = fix(product.name, product.icon, {
      get: () => [product.dimensions?.width, product.dimensions?.depth],
      set: (w, h) => {
        product.dimensions = { ...product.dimensions, width: w, depth: h };
      },
    });
  }
} else if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
  for (const item of (data as { items: Array<{ name: string; tracedIcon?: CatalogIcon; width?: number; height?: number }> }).items) {
    item.tracedIcon = fix(item.name, item.tracedIcon, {
      get: () => [item.width, item.height],
      set: (w, h) => {
        item.width = w;
        item.height = h;
      },
    });
  }
} else {
  console.error('not an inventory or a products array');
  process.exit(1);
}

console.log(`${changed} icon(s) straightened in ${file}${write ? '' : ' (dry run)'}`);
for (const line of report) console.log(line);
if (write && changed > 0) {
  const indent = /^\[\n {2}\S|^\{\n {2}\S/.test(raw) ? 2 : 0;
  writeFileSync(file, `${JSON.stringify(data, null, indent)}${raw.endsWith('\n') ? '\n' : ''}`, 'utf8');
}
