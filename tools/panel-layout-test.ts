/**
 * Docking the right-hand panels: moving tabs between columns, splitting into
 * side-by-side columns, Layers under Properties, and reading a saved layout.
 *
 *   npx tsx tools/panel-layout-test.ts
 */

import {
  activatePane,
  attachedLayersGroup,
  canDropPane,
  defaultPanelLayout,
  inspectorWidthFor,
  isDefaultPanelLayout,
  isLayersVisible,
  loadPanelLayout,
  movePane,
  normalizePanelLayout,
  resetPanelLayout,
  setLayersUnderProperties,
  type PanelLayout,
} from '../src/renderer/src/panel-layout.js';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
const shape = (l: PanelLayout): string => l.groups.map((g) => `${g.panes.join('+')}(${g.active})`).join(' | ');

const base = defaultPanelLayout();
check('default is one column of three tabs', shape(base) === 'properties+layers+room(layers)', shape(base));
check('default counts as default', isDefaultPanelLayout(base));

// Layers under Properties.
const onProps = activatePane(base, 'properties');
check('Layers shows under Properties in a single column', attachedLayersGroup(onProps) === 0);
check('Layers counts as visible there', isLayersVisible(onProps));
check('not on the Room tab', attachedLayersGroup(activatePane(base, 'room')) === -1);
check('not when Layers is its own front tab', attachedLayersGroup(base) === -1);
check('switch off', attachedLayersGroup(setLayersUnderProperties(onProps, false)) === -1);

// Split Layers out to the right.
const split = movePane(onProps, 'layers', { kind: 'split', at: 1 });
check('Layers to the right edge opens a second column', shape(split) === 'properties+room(properties) | layers(layers)', shape(split));
check('then nothing is attached (Layers has its own column)', attachedLayersGroup(split) === -1);
check('two columns are wider', inspectorWidthFor(split) === 553, String(inspectorWidthFor(split)));
check('not default any more', !isDefaultPanelLayout(split));

// Room to the far left: three columns.
const three = movePane(split, 'room', { kind: 'split', at: 0 });
check('Room to the left opens a third column', shape(three) === 'room(room) | properties(properties) | layers(layers)', shape(three));
const moved = movePane(three, 'room', { kind: 'split', at: 3 });
check('a lone panel can move to the far edge', shape(moved) === 'properties(properties) | layers(layers) | room(room)', shape(moved));
check('a lone panel to its own edge does nothing', !canDropPane(three, 'room', { kind: 'split', at: 1 }));

// Room back into the Layers column as a tab: its old column closes.
const joined = movePane(three, 'room', { kind: 'tab', group: 2 });
check('joining a column closes the emptied one', shape(joined) === 'properties(properties) | layers+room(room)', shape(joined));
check('Layers hidden behind Room attaches under Properties again', attachedLayersGroup(joined) === 0);

// Reorder inside a column.
const reordered = movePane(base, 'room', { kind: 'tab', group: 0, index: 0 });
check('tab reorder to the front', shape(reordered) === 'room+properties+layers(room)', shape(reordered));
const toEnd = movePane(base, 'properties', { kind: 'tab', group: 0, index: 3 });
check('tab reorder to the end', shape(toEnd) === 'layers+room+properties(properties)', shape(toEnd));
const after = movePane(base, 'properties', { kind: 'tab', group: 0, index: 2 });
check('dropping just past its neighbour swaps them', shape(after) === 'layers+properties+room(properties)', shape(after));

// The column the tab left keeps a sensible front tab.
const leftFront = movePane(base, 'layers', { kind: 'split', at: 0 });
check('source column shows the next tab', shape(leftFront) === 'layers(layers) | properties+room(room)', shape(leftFront));

// Saved layouts.
check('garbage falls back to default', isDefaultPanelLayout(normalizePanelLayout('nope')));
const repaired = normalizePanelLayout({
  groups: [{ panes: ['layers', 'layers', 'bogus'], active: 'room' }, { panes: [] }],
  layersUnderProperties: false,
});
check('repair drops repeats, adds missing panes', shape(repaired) === 'layers+properties+room(layers)', shape(repaired));
check('repair keeps the switch', repaired.layersUnderProperties === false);
const stored = new Map([['groundplan.panelLayout', JSON.stringify(three)]]);
const loaded = loadPanelLayout({ getItem: (k: string) => stored.get(k) ?? null });
check('round trip through storage', shape(loaded) === shape(three));
check('broken JSON loads the default', isDefaultPanelLayout(loadPanelLayout({ getItem: () => '{' })));

// Reset.
const reset = resetPanelLayout(three);
check('reset goes back to one column', isDefaultPanelLayout(reset));
check('reset keeps the front panel of the first column', reset.groups[0].active === 'room');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
