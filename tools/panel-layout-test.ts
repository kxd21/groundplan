/**
 * Docking the right-hand panels: moving tabs between groups, docking left,
 * right, top and bottom, Layers under Properties, and reading a saved layout.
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
  sideTarget,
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
/** Columns split by " | ", stacked groups by " / ". */
const shape = (l: PanelLayout): string =>
  l.columns.map((column) => column.map((g) => `${g.panes.join('+')}(${g.active})`).join(' / ')).join(' | ');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const base = defaultPanelLayout();
check('default is one column of three tabs', shape(base) === 'properties+layers+room(layers)', shape(base));
check('default counts as default', isDefaultPanelLayout(base));

// Layers under Properties.
const onProps = activatePane(base, 'properties');
check('Layers shows under Properties in a single group', same(attachedLayersGroup(onProps), { col: 0, row: 0 }));
check('Layers counts as visible there', isLayersVisible(onProps));
check('not on the Room tab', attachedLayersGroup(activatePane(base, 'room')) === null);
check('not when Layers is its own front tab', attachedLayersGroup(base) === null);
check('switch off', attachedLayersGroup(setLayersUnderProperties(onProps, false)) === null);

// Right: a second column.
const split = movePane(onProps, 'layers', sideTarget({ col: 0, row: 0 }, 'right'));
check('dock right opens a second column', shape(split) === 'properties+room(properties) | layers(layers)', shape(split));
check('then nothing is attached', attachedLayersGroup(split) === null);
check('two columns are wider', inspectorWidthFor(split) === 553, String(inspectorWidthFor(split)));
check('not default any more', !isDefaultPanelLayout(split));

// Left: a third column.
const three = movePane(split, 'room', sideTarget({ col: 0, row: 0 }, 'left'));
check('dock left opens a column on the left', shape(three) === 'room(room) | properties(properties) | layers(layers)', shape(three));
check('a lone column to its own edge does nothing', !canDropPane(three, 'room', sideTarget({ col: 0, row: 0 }, 'right')));
const moved = movePane(three, 'room', { kind: 'column', at: 3 });
check('a lone column can move to the far edge', shape(moved) === 'properties(properties) | layers(layers) | room(room)', shape(moved));

// Bottom: stacked in one column.
const below = movePane(onProps, 'layers', sideTarget({ col: 0, row: 0 }, 'bottom'));
check('dock bottom stacks under in the same column', shape(below) === 'properties+room(properties) / layers(layers)', shape(below));
check('stacking keeps the width', inspectorWidthFor(below) === 276);
check('stacked Layers is visible, so nothing attaches', attachedLayersGroup(below) === null);

// Top.
const above = movePane(below, 'room', sideTarget({ col: 0, row: 0 }, 'top'));
check('dock top stacks above', shape(above) === 'room(room) / properties(properties) / layers(layers)', shape(above));
check('a lone group to its own top does nothing', !canDropPane(above, 'room', sideTarget({ col: 0, row: 0 }, 'top')));
check('a lone group to its own bottom does nothing', !canDropPane(above, 'room', sideTarget({ col: 0, row: 0 }, 'bottom')));
check('a lone group can still move below another', canDropPane(above, 'room', sideTarget({ col: 0, row: 2 }, 'bottom')));
const reordered = movePane(above, 'room', sideTarget({ col: 0, row: 2 }, 'bottom'));
check('moving the top group to the bottom', shape(reordered) === 'properties(properties) / layers(layers) / room(room)', shape(reordered));

// A stacked group can leave for its own column, and a column for a stack.
const out = movePane(above, 'layers', sideTarget({ col: 0, row: 2 }, 'right'));
check('a stacked group docks right into its own column', shape(out) === 'room(room) / properties(properties) | layers(layers)', shape(out));
const back = movePane(out, 'layers', sideTarget({ col: 0, row: 1 }, 'bottom'));
check('a column docks back into a stack and the empty column closes', shape(back) === shape(above), shape(back));
const lone = movePane(three, 'room', sideTarget({ col: 1, row: 0 }, 'top'));
check('a lone column can stack on top of another', shape(lone) === 'room(room) / properties(properties) | layers(layers)', shape(lone));

// Joining as a tab closes the emptied group.
const joined = movePane(above, 'room', { kind: 'tab', col: 0, row: 2 });
check('joining a group closes the emptied one', shape(joined) === 'properties(properties) / layers+room(room)', shape(joined));
check('Layers hidden behind Room attaches under Properties again', same(attachedLayersGroup(joined), { col: 0, row: 0 }));

// Reorder inside a group.
const front = movePane(base, 'room', { kind: 'tab', col: 0, row: 0, index: 0 });
check('tab reorder to the front', shape(front) === 'room+properties+layers(room)', shape(front));
const toEnd = movePane(base, 'properties', { kind: 'tab', col: 0, row: 0, index: 3 });
check('tab reorder to the end', shape(toEnd) === 'layers+room+properties(properties)', shape(toEnd));
const after = movePane(base, 'properties', { kind: 'tab', col: 0, row: 0, index: 2 });
check('dropping just past its neighbour swaps them', shape(after) === 'layers+properties+room(properties)', shape(after));

// The group the tab left keeps a sensible front tab.
const leftFront = movePane(base, 'layers', sideTarget({ col: 0, row: 0 }, 'left'));
check('source group shows the next tab', shape(leftFront) === 'layers(layers) | properties+room(room)', shape(leftFront));

// Saved layouts.
check('garbage falls back to default', isDefaultPanelLayout(normalizePanelLayout('nope')));
const repaired = normalizePanelLayout({
  columns: [[{ panes: ['layers', 'layers', 'bogus'], active: 'room' }, { panes: [] }], []],
  layersUnderProperties: false,
});
check('repair drops repeats, adds missing panes', shape(repaired) === 'layers+properties+room(layers)', shape(repaired));
check('repair keeps the switch', repaired.layersUnderProperties === false);
const v1 = normalizePanelLayout({
  version: 1,
  groups: [{ panes: ['properties', 'room'], active: 'room' }, { panes: ['layers'], active: 'layers' }],
});
check('a version 1 layout reads as side-by-side columns', shape(v1) === 'properties+room(room) | layers(layers)', shape(v1));
const stored = new Map([['groundplan.panelLayout', JSON.stringify(out)]]);
const loaded = loadPanelLayout({ getItem: (k: string) => stored.get(k) ?? null });
check('round trip through storage', shape(loaded) === shape(out));
check('broken JSON loads the default', isDefaultPanelLayout(loadPanelLayout({ getItem: () => '{' })));

// Reset.
const reset = resetPanelLayout(above);
check('reset goes back to one group', isDefaultPanelLayout(reset));
check('reset keeps the front panel of the first group', reset.columns[0][0].active === 'room');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
