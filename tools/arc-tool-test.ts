/**
 * The Arc tool's clicks: start, end, then the bow — or a typed size.
 *
 *   npx tsx tools/arc-tool-test.ts
 */

import {
  arcChoice,
  banner,
  choiceId,
  initialToolState,
  pointerSpec,
  reduce,
  type ToolState,
} from '../src/renderer/src/tool/machine.js';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`);
  }
}

const open = initialToolState({ open: true, editable: true });
let t = reduce(open, { type: 'pick', choice: arcChoice });
let s: ToolState = t.state;
check('the arc tool can be picked up', !t.refusal && s.tool.kind === 'path');
check('it has its own identity', choiceId(arcChoice) === 'path:arc');
check('it previews an arc, snapped to the grid', pointerSpec(s).preview === 'arc' && pointerSpec(s).snap === 'grid');
check('the banner asks for the start', /starts/.test(banner(s)!.message));

t = reduce(s, { type: 'click', at: { x: 0, y: 0 } });
s = t.state;
check('first click is the start, nothing drawn', t.effect == null);
t = reduce(s, { type: 'click', at: { x: 0, y: 0 } });
check('a repeat click on the same point is ignored', t.effect == null && t.state.tool.kind === 'path' && t.state.tool.points.length === 1);
t = reduce(s, { type: 'click', at: { x: 400, y: 0 } });
s = t.state;
check('second click is the end, nothing drawn yet', t.effect == null);
check('the banner offers typing a size', /type its radius/.test(banner(s)!.message));
check('Enter does not finish an arc', reduce(s, { type: 'finish' }).effect == null);

const typed = reduce(s, { type: 'arc-bulge', bulge: 0.25 });
check('a typed size draws with that exact bulge', typed.effect?.do === 'drawArc' && typed.effect.bulge === 0.25 && typed.effect.through === null);

t = reduce(s, { type: 'click', at: { x: 200, y: -60 } });
check('third click draws through that point', t.effect?.do === 'drawArc' && t.effect.through?.y === -60);
s = t.state;
check('a click while drawing does nothing', reduce(s, { type: 'click', at: { x: 9, y: 9 } }).effect == null);
const settled = reduce(s, { type: 'settled', epoch: t.effect!.epoch, ok: true }).state;
check('the tool stays in hand for the next curve, empty', settled.tool.kind === 'path' && settled.tool.points.length === 0 && !settled.tool.closing);

const back = reduce(reduce(reduce(open, { type: 'pick', choice: arcChoice }).state, { type: 'click', at: { x: 0, y: 0 } }).state, {
  type: 'escape',
}).state;
check('Escape walks back a point before putting the tool down', back.tool.kind === 'path' && back.tool.points.length === 0);
check('a second Escape puts it down', reduce(back, { type: 'escape' }).state.tool.kind === 'select');

const readOnly = reduce(initialToolState({ open: true, editable: false }), { type: 'pick', choice: arcChoice });
check('a read-only plan refuses the arc tool', !!readOnly.refusal);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
