/**
 * Undo must rewind everything an edit changed, not only the drawing.
 *
 * The room model, seating records, grouped / stacked items and dimension links
 * live beside the `.rv4`. Undo used to restore only the archive, so:
 *
 *   - undoing a room corner put the walls back but the Room panel kept the
 *     moved corner, and the next room edit redrew it;
 *   - Group, Stack and a typed height took no undo step, so Cmd+Z after them
 *     undid the edit before, and Redo could replay an edit already undone.
 *
 * The session now carries opaque side state with every undo entry. This test
 * holds it to that: undo, redo and rollback each put the side state back, and
 * an edit that touches only side state does not call the plan unsaved.
 */

import { Session } from '../src/main/session.js';
import { moveNode } from '../src/format/edit.js';
import { walk } from '../src/format/rv.js';
import { fixturePlanBuffer } from './test-fixture.js';

let checks = 0;
let failures = 0;
function check(label: string, ok: boolean): void {
  checks++;
  if (!ok) {
    failures++;
    console.error(`  FAIL  ${label}`);
  }
}

/** Stands in for index.ts: one mutable record beside the plan. */
let side = { room: 'A', groups: [] as number[][] };
const restored: string[] = [];

const session = new Session('/tmp/undo-side-state-fixture.rv4', fixturePlanBuffer());
session.sideState = {
  capture: () => structuredClone(side),
  restore: (state) => {
    side = structuredClone(state as typeof side);
    restored.push(side.room);
  },
};
check('fixture is editable', session.editable);

const shape = [...walk(session.loaded.document)].find((n) => n.cls === 'RVShape');
if (!shape) throw new Error('fixture has no placed shape');

// 1. A drawing edit that also changes the room model.
session.checkpoint();
moveNode(session.loaded.document, shape, 120, 0);
side.room = 'B';
session.refresh();
check('edit marks the plan unsaved', session.dirty);

// 2. A side-only edit (Group): takes its own undo step, leaves the drawing alone.
session.checkpoint();
side.groups.push([1, 2]);
session.refresh({ bodyChanged: false });
check('side-only edit can be undone', session.canUndo());

session.undo();
check('undo after Group removes the group', side.groups.length === 0);
check('undo after Group keeps the room edit', side.room === 'B');

session.undo();
check('undo of the room edit puts the room model back', side.room === 'A');
check('undo back to the opened state is saved again', !session.dirty);

session.redo();
check('redo brings the room edit back', side.room === 'B');
session.redo();
check('redo brings the group back', side.groups.length === 1);
check('nothing left to redo', !session.canRedo());

// 3. A refused edit rolls side state back, and Redo is not disturbed.
session.undo();
check('setup: one redo waiting', session.canRedo());
session.checkpoint();
side.room = 'refused';
side.groups.push([9, 9]);
session.rollback();
check('rollback restores the room model', side.room === 'B');
check('rollback restores the groups', side.groups.length === 0);
check('rollback keeps the waiting redo', session.canRedo());

// 4. A side-only edit on a clean plan stays clean.
const clean = new Session('/tmp/undo-side-state-clean.rv4', fixturePlanBuffer());
let note = 0;
clean.sideState = { capture: () => note, restore: (n) => (note = n as number) };
clean.checkpoint();
note = 5;
clean.refresh({ bodyChanged: false });
check('side-only edit leaves a clean plan saved', !clean.dirty);
clean.undo();
check('undo of side-only edit restores it', note === 0);

if (failures) {
  console.error(`undo-side-state: ${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`undo-side-state: ${checks} checks passed`);
