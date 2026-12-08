/**
 * Object ids must survive undo, redo and the rollback of a refused edit.
 *
 * Undo is snapshot-based: the session re-parses an archive body. Parsing
 * numbers objects in file order, so before this test the re-parse handed out
 * fresh ids. The renderer still held the old ones in its selection, so a group
 * move after an undo (or after any edit the app refused) answered "object no
 * longer exists", or quietly moved a different object.
 */

import { Session } from '../src/main/session.js';
import { deleteNode, duplicateNode, moveNode, nodeCentre } from '../src/format/edit.js';
import { walk } from '../src/format/rv.js';
import { verifyWritable } from '../src/format/write.js';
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

const session = new Session('/tmp/selection-ids-fixture.rv4', fixturePlanBuffer());
check('fixture is editable', session.editable);

type Fingerprint = Map<number, string>;
function fingerprint(s: Session): Fingerprint {
  const map: Fingerprint = new Map();
  for (const node of walk(s.loaded.document)) {
    const c = nodeCentre(node);
    map.set(node.id, `${node.cls}@${c ? `${Math.round(c.x)},${Math.round(c.y)}` : '-'}`);
  }
  return map;
}
function sameIds(label: string, before: Fingerprint, after: Fingerprint): void {
  let missing = 0;
  let changed = 0;
  for (const [id, what] of before) {
    const now = after.get(id);
    if (now == null) missing++;
    else if (now !== what) changed++;
  }
  check(`${label}: no id went missing (${missing})`, missing === 0);
  check(`${label}: no id now names a different object (${changed})`, changed === 0);
  check(`${label}: same object count`, before.size === after.size);
}

const shape = [...walk(session.loaded.document)].find((n) => n.cls === 'RVShape');
if (!shape) throw new Error('fixture has no placed shape');

// Make copies (new ids come from nextId), then delete the original so the
// remaining ids are no longer the ones a fresh parse would hand out.
session.checkpoint();
const copies: number[] = [];
for (let i = 1; i <= 3; i++) {
  const dup = duplicateNode(session.loaded.document, session.index, shape, 200 * i, 0);
  check(`duplicate ${i}`, dup.ok);
  copies.push(...(dup.created ?? []).slice(0, 1));
}
session.refresh();
session.checkpoint();
check('delete original', deleteNode(session.loaded.document, session.index, session.index.byId.get(shape.id)!).ok);
session.refresh();

const settled = fingerprint(session);

// A refused edit rolls back by re-parsing the snapshot.
session.checkpoint();
session.rollback();
sameIds('after a refused edit', settled, fingerprint(session));

// The selection the renderer holds (the copies) can still be moved as a group.
session.checkpoint();
let moved = 0;
for (const id of copies) {
  const node = session.index.byId.get(id);
  if (node && moveNode(session.loaded.document, node, 120, 0).ok) moved++;
}
session.refresh();
check(`group move after a refused edit moved all ${copies.length} copies (${moved})`, moved === copies.length);
const afterMove = fingerprint(session);

check('undo', session.undo());
sameIds('after undo', settled, fingerprint(session));
check('redo', session.redo());
sameIds('after redo', afterMove, fingerprint(session));

// New objects after an undo must not reuse a live id.
check('undo again', session.undo());
session.checkpoint();
const extra = duplicateNode(session.loaded.document, session.index, session.index.byId.get(copies[0]!)!, 0, 300);
session.refresh();
const fresh = extra.created?.[0];
check('a new copy gets an id no other object has', fresh != null && !settled.has(fresh));
check('the plan still writes cleanly after ids are restored', verifyWritable(session.loaded.document).ok);

console.log(`selection ids: ${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
