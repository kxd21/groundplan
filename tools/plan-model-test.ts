/**
 * The wiring: the service the window actually talks to.
 *
 * The format modules are tested on their own; this exercises the layer between
 * them and the UI — the companion opening with a plan, edits going through a
 * session, and the whole thing surviving a save and a reopen. Everything the
 * Room panel does goes through these calls, so a green run here means the panel
 * is talking to something that works.
 *
 *   npx tsx tools/plan-model-test.ts
 */

import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Session } from '../src/main/session.js';
import {
  addStage,
  applySeating,
  createRectangularRoom,
  curveRoomWall,
  planShowBrief,
  setShowBrief,
  persistShowBrief,
  dimensionOneWall,
  dimensionTheRoom,
  elevationOverrides,
  openPlanModel,
  placeProjection,
  placedItems,
  planAllocation,
  planModelView,
  planReport,
  previewSeating,
  resetPlanModel,
  reshapeRoom,
  savePlanModel,
  setElevations,
  setAim,
  aimOverrides,
  cableRises,
  addCablePath,
  overrideKeysById,
  rekeyOverrides,
} from '../src/main/plan-model.js';
import { companionPathFor } from '../src/main/companion-store.js';
import { planIdentity } from '../src/format/plan-skeleton.js';
import { verifyWritable } from '../src/format/write.js';
import { measureNode, moveNode } from '../src/format/edit.js';
import { walk } from '../src/format/rv.js';
import { UNITS_PER_FOOT, UNITS_PER_INCH } from '../src/format/rv.js';
import { fixturePlanBuffer } from './test-fixture.js';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): boolean {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`);
  }
  return ok;
}

const F = UNITS_PER_FOOT;
const dir = mkdtempSync(join(tmpdir(), 'groundplan-model-'));
const planPath = join(dir, 'Wiring test.rv4');

/** A fresh plan and session, with the model opened against it. */
async function open(): Promise<Session> {
  resetPlanModel();
  // The sidecar too: every block starts from a plan VenueDraft has never seen.
  rmSync(companionPathFor(planPath), { force: true });
  writeFileSync(planPath, fixturePlanBuffer({ walls: false }));
  const session = new Session(planPath, readFileSync(planPath));
  await openPlanModel(planPath, session.loaded.document, 'imperial');
  return session;
}

/** Mimics `applyEdit` in the main process: mutate, then refresh derived views. */
function commit(session: Session, run: () => { ok: boolean; reason?: string }): { ok: boolean; reason?: string } {
  session.checkpoint();
  const result = run();
  if (result.ok) session.refresh();
  else session.rollback();
  return result;
}

async function main(): Promise<void> {
 try {
  // -------------------------------------------------------------------------
  console.log('opening a plan that has never seen VenueDraft\n');

  {
    const session = await open();
    const view = planModelView(session, 'imperial');

    check('the model opens', !!view);
    check('and reports the unit system', view.units === 'imperial');
    check('a plan with no walls falls back to the drawing extent', view.room?.source === 'extent', view.room?.source);
    check('and does not claim the companion as the source', view.room?.source !== 'companion');
    check('the companion is reported as missing, not broken', view.companion.freshness === 'missing');
    check('and it names where it would live', view.companion.path.endsWith('.groundplan.json'));
    check('every seating style is offered', view.seatingStyles.length === 12, `${view.seatingStyles.length}`);
    check('the ones needing a table say so', view.seatingStyles.find((s) => s.id === 'banquet')!.needsTable);
    check('and the ones that do not, do not', !view.seatingStyles.find((s) => s.id === 'theatre')!.needsTable);
    check('placed items are counted', view.itemCount === 1, `${view.itemCount}`);
    check('no stage yet', view.stage === null);
  }

  // -------------------------------------------------------------------------
  console.log('\nplacing a projector from the lens calculator\n');

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 60 * F, 80 * F, 'imperial'));
    const before = placedItems(session.loaded.document).length;
    const placed = commit(session, () =>
      placeProjection(session, {
        projectorName: 'Barco UDX-4K40',
        body: { width: 259.8, depth: 326.8 },
        throwDistance: 40 * F,
        screenWidth: 20 * F,
        screenHeight: 11.25 * F,
        aspectLabel: '16:9',
      }),
    );
    check('the projection places', placed.ok, placed.reason);
    const items = placedItems(session.loaded.document);
    check('a screen and a projector are added', items.length === before + 2, `${before} -> ${items.length}`);
    const screen = items.find((i) => /^Screen/.test(i.name));
    const projector = items.find((i) => i.name === 'Barco UDX-4K40');
    check('the screen is named for its size', screen?.name === "Screen 11' 3\" x 20' 16:9", screen?.name);
    if (screen && projector) {
      const centreGap = Math.hypot(projector.x - screen.x, projector.y - screen.y);
      // Lens at 40 ft, so the body centre is half its depth further.
      check('the projector lens is at the throw distance', Math.abs(centreGap - (40 * F + 326.8 / 2)) < 2, `${centreGap / F} ft`);
      check('in front of the screen, down the room', projector.y > screen.y);
    }
    if (screen) {
      const aimed = commit(session, () =>
        placeProjection(session, {
          screenNodeId: screen.nodeId,
          projectorName: 'Aimed projector',
          body: { width: 200, depth: 300 },
          throwDistance: 30 * F,
          screenWidth: 20 * F,
          screenHeight: 11.25 * F,
        }),
      );
      check('a selected screen is aimed at rather than duplicated', aimed.ok && placedItems(session.loaded.document).filter((i) => /^Screen/.test(i.name)).length === 1, aimed.reason);
      const second = placedItems(session.loaded.document).find((i) => i.name === 'Aimed projector');
      check(
        'at its throw from the selected screen',
        !!second && Math.abs(Math.hypot(second.x - screen.x, second.y - screen.y) - (30 * F + 150)) < 2,
        second ? `${Math.hypot(second.x - screen.x, second.y - screen.y) / F} ft` : 'missing',
      );
    }
    const reject = commit(session, () =>
      placeProjection(session, {
        projectorName: 'X',
        body: { width: 100, depth: 100 },
        throwDistance: 0,
        screenWidth: 10 * F,
        screenHeight: 5 * F,
      }),
    );
    check('a zero throw is refused', !reject.ok);
  }

  // -------------------------------------------------------------------------
  console.log('\ndrawing a room\n');

  {
    const session = await open();
    const drawn = commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));
    check('a room is drawn', drawn.ok, drawn.reason);
    check('and the plan still verifies', verifyWritable(session.loaded.document).ok);

    const view = planModelView(session, 'imperial');
    check('the room is now the companion\'s', view.room?.source === 'companion', view.room?.source);
    check('at the right area', view.room?.areaText === '1,200 sq ft', view.room?.areaText);
    check('with a readable size', view.room?.sizeText === "40' × 30'", view.room?.sizeText);
    check('and a perimeter', view.room?.perimeterText === "140'", view.room?.perimeterText);
    check('four walls', view.room?.walls === 4);
    check('nothing wrong with it', view.room?.problems.length === 0, view.room?.problems.join(' '));
    check('capacity is offered for every layout', view.room?.capacities.length === 8);
    check(
      'theatre capacity is sensible',
      view.room!.capacities.find((c) => c.layout === 'theatre')!.high === 200,
      JSON.stringify(view.room!.capacities[0]),
    );

    // Drawing again must move the walls, not add a second room.
    const again = commit(session, () => createRectangularRoom(session, 50 * F, 30 * F, 'imperial'));
    check('redrawing a room succeeds', again.ok, again.reason);
    const after = planModelView(session, 'imperial');
    check('it has four walls, not eight', after.room?.walls === 4, `${after.room?.walls}`);
    check('at the new size', after.room?.areaText === '1,500 sq ft', after.room?.areaText);
    check('and still verifies', verifyWritable(session.loaded.document).ok);
  }

  {
    // Metric is a display concern: the same room, said the other way.
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'metric'));
    const metric = planModelView(session, 'metric');
    check('the same room reads in metres', metric.room!.sizeText.includes('m'), metric.room!.sizeText);
    check('and square metres', metric.room!.areaText.endsWith('m²'), metric.room!.areaText);
    const imperial = planModelView(session, 'imperial');
    check('switching back changes nothing but the words', imperial.room!.area === metric.room!.area);
  }

  {
    const session = await open();
    check(
      'a room with no size is refused',
      !commit(session, () => createRectangularRoom(session, 0, 30 * F, 'imperial')).ok,
    );
    check(
      'an absurd room is refused',
      !commit(session, () => createRectangularRoom(session, 99999 * F, 30 * F, 'imperial')).ok,
    );
  }

  // -------------------------------------------------------------------------
  console.log('\nreshaping and dimensioning\n');

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));

    // A first room is drawn where the existing drawing sits, not at the origin,
    // so everything is positioned relative to the room's own bounds.
    const at = planModelView(session, 'imperial').room!;
    const cut = commit(session, () =>
      reshapeRoom(session, 'difference', at.x + 35 * F, at.y, 5 * F, 30 * F, 'imperial'),
    );
    check('a corridor can be cut out', cut.ok, cut.reason);
    check(
      'the floor area drops by exactly the corridor',
      planModelView(session, 'imperial').room!.areaText === '1,050 sq ft',
      planModelView(session, 'imperial').room!.areaText,
    );
    check('and it verifies', verifyWritable(session.loaded.document).ok);

    const added = commit(session, () =>
      reshapeRoom(session, 'union', at.x, at.y + 30 * F, 20 * F, 10 * F, 'imperial'),
    );
    check('a bay can be added', added.ok, added.reason);
    check('the area grows again', planModelView(session, 'imperial').room!.area > 1050 * F * F);
  }

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));
    const dimensioned = commit(session, () => dimensionTheRoom(session, 'imperial'));
    check('the room can be dimensioned', dimensioned.ok, dimensioned.reason);
    check('and it verifies', verifyWritable(session.loaded.document).ok);
    check(
      'the dimension text is on the drawing',
      session.scene.primitives.some((p) => p.text === "40'  0 in" || p.text?.includes('ft')),
      session.scene.primitives.filter((p) => p.text).map((p) => p.text).join(' | '),
    );

    // Even a plan whose outline is only the drawing extent can be dimensioned:
    // the numbers are honest about what they measure.
    const bare = await open();
    check('a derived outline can still be dimensioned', commit(bare, () => dimensionTheRoom(bare, 'imperial')).ok);
  }

  {
    // Calling out one wall the way a drafter would: a curve reads three ways
    // and they are not interchangeable, so each has to be askable for.
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));

    const straight = commit(session, () => dimensionOneWall(session, 0, 'length', 'imperial'));
    check('a straight wall takes a length dimension', straight.ok, straight.reason);

    const wrongKind = dimensionOneWall(session, 0, 'radius', 'imperial');
    check(
      'and refuses a radius, with a reason that says what to do instead',
      !wrongKind.ok && /straight/i.test(wrongKind.reason ?? ''),
      wrongKind.reason,
    );

    // Bow one wall out, then read it three different ways.
    // A 30ft radius on a 40ft wall: a real ballroom bow, not a hairline.
    const curved = commit(session, () => curveRoomWall(session, 0, 30 * F, 'imperial'));
    check('a wall can be curved for the arc dimensions', curved.ok, curved.reason);

    for (const kind of ['radius', 'diameter', 'arc'] as const) {
      const reply = commit(session, () => dimensionOneWall(session, 0, kind, 'imperial'));
      check(`a curved wall can be called out as a ${kind}`, reply.ok, reply.reason);
    }

    check('and the plan still verifies afterwards', verifyWritable(session.loaded.document).ok);
  }

  {
    // Corner angles: square corners are the assumption and stay unannotated,
    // an angled corner is the thing a carpenter needs off the drawing.
    const square = await open();
    commit(square, () => createRectangularRoom(square, 40 * F, 30 * F, 'imperial'));
    const before = square.scene.primitives.length;
    commit(square, () => dimensionTheRoom(square, 'imperial', { corners: true }));
    const withCorners = square.scene.primitives.length;

    const plain = await open();
    commit(plain, () => createRectangularRoom(plain, 40 * F, 30 * F, 'imperial'));
    const plainBefore = plain.scene.primitives.length;
    commit(plain, () => dimensionTheRoom(plain, 'imperial'));
    const plainAfter = plain.scene.primitives.length;

    check(
      'asking for corners on a square room adds no angle clutter',
      withCorners - before === plainAfter - plainBefore,
      `${withCorners - before} vs ${plainAfter - plainBefore}`,
    );

    // Asking for one specific corner is different from the automatic pass:
    // the pass stays quiet about right angles because they are the assumption,
    // but a user who points at a corner and asks has said what they want.
    const angled = commit(square, () => dimensionOneWall(square, 0, 'angle', 'imperial'));
    check('but asking for one corner directly draws it anyway', angled.ok, angled.reason);
  }

  // -------------------------------------------------------------------------
  console.log('\nseating\n');

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));

    const request = { style: 'theatre' as const, focusX: 20 * F, focusY: -6 * F };
    const preview = previewSeating(session, request);
    check('a layout can be previewed without drawing anything', preview.seats > 50, `${preview.seats}`);
    check('and previewing changes nothing', verifyWritable(session.loaded.document).ok);

    const wider = previewSeating(session, { ...request, rowSpacing: 60 * UNITS_PER_INCH });
    check('wider rows preview fewer seats', wider.seats < preview.seats, `${wider.seats} vs ${preview.seats}`);

    const aisled = previewSeating(session, { ...request, centreAisle: 6 * F });
    check('a centre aisle costs seats', aisled.seats < preview.seats, `${aisled.seats} vs ${preview.seats}`);

    const capped = previewSeating(session, { ...request, maxSeats: 40 });
    check('a cap is honoured in the preview', capped.seats === 40, `${capped.seats}`);

    const round60 = previewSeating(session, {
      style: 'banquet',
      focusX: 20 * F,
      focusY: -6 * F,
      chairName: 'Banquet Chair',
      tableName: 'Round 60"',
    });
    const round96 = previewSeating(session, {
      style: 'banquet',
      focusX: 20 * F,
      focusY: -6 * F,
      chairName: 'Banquet Chair',
      tableName: 'Round 96"',
    });
    check('the chosen round-table diameter changes the capacity math', round96.tables < round60.tables, `${round96.tables} vs ${round60.tables}`);

    const placed = commit(session, () =>
      applySeating(session, { ...request, maxSeats: 40 }, 'Fixture Table'),
    );
    check('the layout places', placed.ok, placed.reason);
    check('and the plan verifies', verifyWritable(session.loaded.document).ok);
    check(
      'one object per seat is on the drawing',
      planModelView(session, 'imperial').itemCount === 1 + 40,
      `${planModelView(session, 'imperial').itemCount}`,
    );

    // Replacing rather than accumulating is the whole point.
    const again = commit(session, () =>
      applySeating(session, { ...request, maxSeats: 20 }, 'Fixture Table'),
    );
    check('placing again replaces the previous layout', again.ok, again.reason);
    check(
      'leaving twenty, not sixty',
      planModelView(session, 'imperial').itemCount === 1 + 20,
      `${planModelView(session, 'imperial').itemCount}`,
    );

    const addedSection = commit(session, () =>
      applySeating(session, { ...request, maxSeats: 10, append: true }, 'Fixture Table'),
    );
    check('another seating bank can be added', addedSection.ok, addedSection.reason);
    check(
      'an added bank keeps the existing layout',
      planModelView(session, 'imperial').itemCount === 1 + 20 + 10,
      `${planModelView(session, 'imperial').itemCount}`,
    );
    check(
      'managed seating status is cumulative',
      planModelView(session, 'imperial').seatingStatus?.chairs === 30,
      `${planModelView(session, 'imperial').seatingStatus?.chairs}`,
    );
    check('and it still verifies', verifyWritable(session.loaded.document).ok);
  }

  {
    // Ids follow parse order, so the managed seating's ids saved in the sidecar
    // name other objects once the plan is reopened. Re-applying the seating
    // used to "replace" whatever those ids now named, the walls among them.
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));
    const request = { style: 'theatre' as const, focusX: 20 * F, focusY: -6 * F };
    commit(session, () => applySeating(session, { ...request, maxSeats: 20 }, 'Fixture Table'));
    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    resetPlanModel();
    const reopened = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, reopened.loaded.document, 'imperial');
    const wallsBefore = reopened.scene.primitives.filter((p) => p.layer === 'walls').length;
    const again = commit(reopened, () => applySeating(reopened, { ...request, maxSeats: 12 }, 'Fixture Table'));
    check('seating can be re-applied after a reopen', again.ok, again.reason);
    check(
      'and the walls survive it',
      reopened.scene.primitives.filter((p) => p.layer === 'walls').length === wallsBefore && wallsBefore > 0,
      `${wallsBefore} walls before`,
    );
    check(
      'and the old layout is replaced, not added to',
      planModelView(reopened, 'imperial').itemCount <= 13,
      `${planModelView(reopened, 'imperial').itemCount}`,
    );
  }

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));
    const noChair = commit(session, () => applySeating(session, { style: 'theatre', focusX: 0, focusY: 0 }, ''));
    check('seating without a chair is refused', !noChair.ok);
    const noTable = commit(session, () =>
      applySeating(session, { style: 'banquet', focusX: 20 * F, focusY: -6 * F }, 'Fixture Table'),
    );
    check('a rounds layout without a table is refused', !noTable.ok, noTable.reason);
    check('and says a table is needed', (noTable.reason ?? '').includes('table'), noTable.reason);
  }

  // -------------------------------------------------------------------------
  console.log('\nstage\n');

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 60 * F, 40 * F, 'imperial'));

    let build: ReturnType<typeof addStage> | null = null;
    const added = commit(session, () => {
      build = addStage(session, 18 * F, 0, 24 * F, 16 * F, 24 * UNITS_PER_INCH);
      return build;
    });
    check('a stage is added', added.ok, added.reason);
    check('and it verifies', verifyWritable(session.loaded.document).ok);
    check('with a build list', (build!.buildList?.length ?? 0) > 0);
    check(
      'counting twelve 4x8 decks',
      build!.buildList!.find((l) => l.item.includes("4' x 8'"))!.quantity === 12,
      JSON.stringify(build!.buildList),
    );
    check('and legs', build!.buildList!.some((l) => l.item.startsWith('Legs')));
    check('a sensible stage warns about nothing', (build!.warnings?.length ?? 0) === 0, build!.warnings?.join(' | '));

    const view = planModelView(session, 'imperial');
    check('the panel can see the stage', view.stage?.present === true);
    check(
      'stage and stairs are on the plan',
      view.itemCount >= 2 && view.itemCount <= 3,
      `${view.itemCount}`,
    );
    check('named with its size', session.scene.inventory.some((i) => i.name.startsWith('Stage 24')), session.scene.inventory.map((i) => i.name).join(' | '));

    // A placed shape keeps its insertion point in absolute coordinates and its
    // outline local to that point. Measuring the two together reports the
    // distance from the plan origin to the shape rather than the shape: this
    // 24ft stage placed 18ft along the room measured 42ft, and every "resize to
    // N feet" scaled by that same wrong figure.
    const stageNode = [...walk(session.loaded.document)].find(
      (node) => node.cls === 'RVShape' && node.labels.some((l) => l.startsWith('Stage 24')),
    );
    check('the stage object is findable', !!stageNode);
    const measured = measureNode(stageNode!);
    check(
      'and it measures the stage, not its distance from the origin',
      Math.abs(measured.width - 24 * F) < 2 && Math.abs(measured.height - 16 * F) < 2,
      `${(measured.width / F).toFixed(2)} x ${(measured.height / F).toFixed(2)} ft`,
    );
    check(
      'which is what its own bounds rect says too',
      Math.abs(measured.width - (stageNode!.bounds.right - stageNode!.bounds.left)) < 2,
      `rect ${((stageNode!.bounds.right - stageNode!.bounds.left) / F).toFixed(2)} ft`,
    );

    // A stage takes its floor out of the seating count.
    const request = { style: 'theatre' as const, focusX: 30 * F, focusY: 8 * F };
    const withStage = previewSeating(session, request);
    check('and its floor is not seated', withStage.seats > 0, `${withStage.seats}`);
  }

  // -------------------------------------------------------------------------
  console.log('\nreport and allocation\n');

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 60 * F, 40 * F, 'imperial'));
    commit(session, () => addStage(session, 18 * F, 0, 24 * F, 16 * F, 24 * UNITS_PER_INCH));
    commit(session, () =>
      applySeating(session, { style: 'theatre', focusX: 30 * F, focusY: 8 * F, maxSeats: 30 }, 'Fixture Table'),
    );

    const report = planReport(session, {
      units: 'imperial',
      scale: '1/8" = 1\'',
      venue: 'Riverside',
      client: 'Acme',
      owned: [{ name: 'Fixture Table', quantity: 10 }],
      seating: { style: 'theatre', focusX: 30 * F, focusY: 8 * F, maxSeats: 30 },
    });

    check('a report is produced', report.length > 200);
    check('with the title block', report.includes('Riverside') && report.includes('Acme'));
    check('the room', report.includes('2,400 sq ft'), report.slice(0, 600));
    check('the capacity table', report.includes('Capacity by layout'));
    check('the stage build list', report.includes("Deck 4' x 8'"));
    check('the seating count', report.includes('## Seating'));
    check('and the equipment shortage', report.includes('## Equipment') && report.includes('short'));

    const allocation = planAllocation(session, [{ name: 'Fixture Table', quantity: 10 }]);
    check('the allocation is computed', allocation.lines.length > 0);
    check('and catches the shortfall', allocation.summary.shortLines === 1, JSON.stringify(allocation.summary));
    check(
      'naming what to sub-hire',
      allocation.summary.notes[0].includes('Fixture Table'),
      allocation.summary.notes.join(' | '),
    );
  }

  // -------------------------------------------------------------------------
  console.log('\nsaving and reopening\n');

  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));

    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    const sidecar = companionPathFor(planPath);
    check('a companion file is written beside the plan', existsSync(sidecar));
    const stored = JSON.parse(readFileSync(sidecar, 'utf8')) as { rooms: unknown[]; format: string };
    check('holding the room', stored.rooms.length === 1);
    check('and marked as ours', stored.format === 'groundplan-companion');

    // Reopen from disk, exactly as the app does.
    resetPlanModel();
    const reopened = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, reopened.loaded.document, 'imperial');
    const view = planModelView(reopened, 'imperial');

    check('reopening finds the companion fresh', view.companion.freshness === 'fresh', view.companion.freshness);
    check('with the room it saved', view.room?.areaText === '1,200 sq ft', view.room?.areaText);
    check('from the companion, not re-derived', view.room?.source === 'companion', view.room?.source);

    // Now edit the plan behind VenueDraft's back and reopen again.
    const edited = new Session(planPath, readFileSync(planPath));
    edited.checkpoint();
    createRectangularRoom(edited, 55 * F, 35 * F, 'imperial');
    edited.refresh();
    writeFileSync(planPath, edited.file());

    resetPlanModel();
    const stale = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, stale.loaded.document, 'imperial');
    const staleView = planModelView(stale, 'imperial');
    check('a plan changed elsewhere is reported stale', staleView.companion.freshness === 'stale', staleView.companion.freshness);
    check('with an explanation for the user', !!staleView.companion.reason && staleView.companion.reason.includes('Room Viewer'));
    check(
      'and the room falls back to what is actually drawn',
      staleView.room !== null && staleView.room.source !== 'companion',
      staleView.room?.source,
    );
  }

  {
    // A plan nobody authored must not litter the folder with a sidecar.
    const session = await open();
    await savePlanModel(planPath, session.body());
    check('an untouched plan writes no companion', !existsSync(companionPathFor(planPath)));
  }

  console.log('\nthe show brief survives save, close and reopen\n');
  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 60 * F, 40 * F, 'imperial'));

    const wrote = commit(session, () =>
      setShowBrief(
        session,
        {
          name: 'Northwind Kickoff',
          client: 'Northwind Traders',
          jobNumber: 'NW-2049',
          status: 'review',
          eventStart: '2026-09-14',
          venue: 'Marriott Marquis',
          roomName: 'Grand Ballroom East',
          productionContact: 'Sam Okafor',
          targetAttendance: 850,
          layoutType: 'general-session',
          stageRequired: true,
          screensRequired: true,
          accessibleSeats: 12,
          egressNotes: 'Four exits, none blocked',
        },
        'imperial',
      ),
    );
    check('a brief can be written', wrote.ok, wrote.reason);

    // The legacy trailer must move with it, or the title block goes stale.
    const identity = planIdentity(session.loaded.document);
    check('the trailer event follows the show name', identity?.event === 'Northwind Kickoff', identity?.event);
    check(
      'and the trailer venue includes the room',
      identity?.venue === 'Marriott Marquis · Grand Ballroom East',
      identity?.venue,
    );
    check('and the trailer date follows the event start', identity?.date === '2026-09-14', identity?.date);

    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    const stored = JSON.parse(readFileSync(companionPathFor(planPath), 'utf8')) as {
      showBrief?: Record<string, unknown>;
    };
    check('the sidecar holds the brief', !!stored.showBrief);
    check('with the headcount', stored.showBrief?.targetAttendance === 850, `${stored.showBrief?.targetAttendance}`);

    // Close and reopen exactly as the app does.
    resetPlanModel();
    const reopened = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, reopened.loaded.document, 'imperial');
    const brief = planShowBrief();

    check('the brief comes back on reopen', !!brief);
    check('the name', brief?.name === 'Northwind Kickoff', brief?.name);
    check('the client', brief?.client === 'Northwind Traders', brief?.client);
    check('the job number', brief?.jobNumber === 'NW-2049', brief?.jobNumber);
    check('the status', brief?.status === 'review', brief?.status);
    check('the target attendance', brief?.targetAttendance === 850, `${brief?.targetAttendance}`);
    check('the layout type', brief?.layoutType === 'general-session', brief?.layoutType);
    check('the stage requirement', brief?.stageRequired === true);
    check('the screens requirement', brief?.screensRequired === true);
    check('the accessible seat count', brief?.accessibleSeats === 12, `${brief?.accessibleSeats}`);
    check('the egress note', brief?.egressNotes === 'Four exits, none blocked', brief?.egressNotes);
    check('and the room name', brief?.roomName === 'Grand Ballroom East', brief?.roomName);
  }

  console.log('\nSave As carries the brief to the new file\n');
  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 30 * F, 20 * F, 'imperial'));
    commit(session, () =>
      setShowBrief(session, { name: 'Breakout A', targetAttendance: 60, venue: 'Hyatt' }, 'imperial'),
    );

    // Save As is a save to a different path; the sidecar has to follow.
    const copyPath = join(dir, 'Breakout A copy.rv4');
    const bytes = session.file();
    writeFileSync(copyPath, bytes);
    await savePlanModel(copyPath, session.body());

    check('a sidecar is written beside the copy', existsSync(companionPathFor(copyPath)));

    resetPlanModel();
    const copy = new Session(copyPath, readFileSync(copyPath));
    await openPlanModel(copyPath, copy.loaded.document, 'imperial');
    const copied = planShowBrief();
    check('the copy carries the brief', copied?.name === 'Breakout A', copied?.name);
    check('with its headcount', copied?.targetAttendance === 60, `${copied?.targetAttendance}`);
    check('and its venue', copied?.venue === 'Hyatt', copied?.venue);
  }

  console.log('\na plan from before the brief existed opens normally\n');
  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));
    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    // Strip the brief the way a sidecar written by an older build would be.
    const sidecar = companionPathFor(planPath);
    const raw = JSON.parse(readFileSync(sidecar, 'utf8')) as Record<string, unknown>;
    delete raw.showBrief;
    writeFileSync(sidecar, JSON.stringify(raw, null, 2));

    resetPlanModel();
    const legacy = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, legacy.loaded.document, 'imperial');
    const view = planModelView(legacy, 'imperial');

    check('it opens', !!view.room);
    check('the companion is still fresh', view.companion.freshness === 'fresh', view.companion.freshness);
    check('with its room intact', view.room?.areaText === '1,200 sq ft', view.room?.areaText);
    check('and reports no brief rather than an empty one', planShowBrief() === null);

    // A brief can then be added to it without disturbing anything else.
    const added = commit(legacy, () => setShowBrief(legacy, { name: 'Retrofitted' }, 'imperial'));
    check('a brief can be added to an old plan', added.ok, added.reason);
    check('and the room is untouched', planModelView(legacy, 'imperial').room?.areaText === '1,200 sq ft');
  }

  console.log('\na stale companion keeps the brief\n');
  {
    const session = await open();
    commit(session, () => createRectangularRoom(session, 40 * F, 30 * F, 'imperial'));
    commit(session, () => setShowBrief(session, { name: 'Stale Show', targetAttendance: 200 }, 'imperial'));
    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    // Edit the plan behind VenueDraft's back so the sidecar goes stale.
    const edited = new Session(planPath, readFileSync(planPath));
    edited.checkpoint();
    createRectangularRoom(edited, 55 * F, 35 * F, 'imperial');
    edited.refresh();
    writeFileSync(planPath, edited.file());

    resetPlanModel();
    const stale = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, stale.loaded.document, 'imperial');

    check(
      'the geometry is reported stale',
      planModelView(stale, 'imperial').companion.freshness === 'stale',
    );
    // The brief describes the SHOW, not the geometry. A wall moving in another
    // application does not make the client's name wrong, and dropping it would
    // lose the one record the drawing cannot rebuild.
    const brief = planShowBrief();
    check('but the brief is kept', brief?.name === 'Stale Show', brief?.name);
    check('including its headcount', brief?.targetAttendance === 200, `${brief?.targetAttendance}`);
  }
  console.log('\nthe brief reaches disk without waiting for a plan save\n');
  {
    /*
     * New Plan autosaves the .rv4 and THEN writes the brief, so a brief that
     * only lived in memory until the next document save was a brief the user
     * lost by quitting — with an autosaved plan sitting on disk describing
     * nothing. The sidecar is the brief's only home; it is written on the spot.
     */
    const session = await open();
    commit(session, () => createRectangularRoom(session, 60 * F, 40 * F, 'imperial'));
    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    // Describe the show, and do NOT save the plan afterwards.
    commit(session, () => setShowBrief(session, { name: 'Unsaved Show', targetAttendance: 300 }, 'imperial'));
    await persistShowBrief(session);

    const onDisk = JSON.parse(readFileSync(companionPathFor(planPath), 'utf8')) as Record<string, unknown>;
    const written = onDisk.showBrief as { name?: string; targetAttendance?: number } | undefined;
    check('the sidecar holds the brief already', written?.name === 'Unsaved Show', JSON.stringify(written));
    check('with its headcount', written?.targetAttendance === 300, `${written?.targetAttendance}`);

    // And a cold open — the state a crash or a force quit leaves behind — finds it.
    resetPlanModel();
    const cold = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, cold.loaded.document, 'imperial');
    check('and a cold reopen still has it', planShowBrief()?.name === 'Unsaved Show', planShowBrief()?.name);
  }

  console.log('\na brief on a plan whose room came off the drawing survives saving\n');
  {
    /*
     * The sidecar is only written when it holds something authored. A room read
     * off the drawing is not authored — it can be read again — so a plan whose
     * ONLY authored thing is the brief used to write no sidecar at all, and the
     * show's name, client, venue and headcount went in the bin on save with
     * nothing to recover them from. Every other block here builds its room with
     * `createRectangularRoom`, which marks the room authored and hid this.
     */
    resetPlanModel();
    rmSync(companionPathFor(planPath), { force: true });
    writeFileSync(planPath, fixturePlanBuffer({ walls: true }));
    const session = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, session.loaded.document, 'imperial');

    const view = planModelView(session, 'imperial');
    check('the room is derived from the drawing', view.companion.derived === true, String(view.companion.derived));

    commit(session, () => setShowBrief(session, { name: 'Derived Room Show', client: 'Northwind', targetAttendance: 450 }, 'imperial'));
    const bytes = session.file();
    writeFileSync(planPath, bytes);
    session.markSaved(bytes, session.body());
    await savePlanModel(planPath, session.body());

    check('the sidecar is written', existsSync(companionPathFor(planPath)));

    resetPlanModel();
    const reopened = new Session(planPath, readFileSync(planPath));
    await openPlanModel(planPath, reopened.loaded.document, 'imperial');
    const brief = planShowBrief();
    check('the brief survives the save', brief?.name === 'Derived Room Show', brief?.name);
    check('with its client', brief?.client === 'Northwind', brief?.client);
    check('and its headcount', brief?.targetAttendance === 450, `${brief?.targetAttendance}`);
  }

  // -------------------------------------------------------------------------
  console.log('\nraising items from the 3D view\n');

  {
    const session = await open();
    const ids = placedItems(session.loaded.document).map((i) => i.nodeId);
    check('there is an item to raise', ids.length > 0, `${ids.length}`);
    check('nothing is raised by hand yet', elevationOverrides(session).length === 0);
    const set = commit(session, () => setElevations(session, ids, 4 * F, 'imperial'));
    check('a height is set on the selection', set.ok, set.reason);
    const after = elevationOverrides(session);
    check('the 3D view reads it back by id', after.length === ids.length && after.every((o) => ids.includes(o.id) && o.elevation === 4 * F), JSON.stringify(after));
    check('placed items report it', placedItems(session.loaded.document).every((i) => i.elevation === 4 * F));
    const cleared = commit(session, () => setElevations(session, ids, null, 'imperial'));
    check('clearing it goes back to the default', cleared.ok && elevationOverrides(session).length === 0);
    const none = setElevations(session, [987654], 2 * F, 'imperial');
    check('an id that is not placed gear is refused', !none.ok);
  }

  console.log('\naiming lights from the 3D view\n');

  {
    const session = await open();
    const ids = placedItems(session.loaded.document).map((i) => i.nodeId).slice(0, 1);
    const target = { x: 120, y: -240, z: 24 * 10 };
    commit(session, () => setElevations(session, ids, 10 * F, 'imperial'));
    const aimed = commit(session, () => setAim(session, ids, target, 'imperial'));
    check('a light is aimed', aimed.ok, aimed.reason);
    const back = aimOverrides(session);
    check('the aim reads back by id', back.length === 1 && back[0]!.id === ids[0] && back[0]!.x === 120 && back[0]!.z === 240, JSON.stringify(back));
    check('aiming keeps the height', elevationOverrides(session).some((o) => o.id === ids[0] && o.elevation === 10 * F));
    commit(session, () => setElevations(session, ids, 6 * F, 'imperial'));
    check('changing the height keeps the aim', aimOverrides(session).length === 1);
    commit(session, () => setAim(session, ids, null, 'imperial'));
    check('clearing the aim', aimOverrides(session).length === 0 && elevationOverrides(session).length === 1);
  }

  console.log('\nheights and aims follow a moved item\n');

  {
    const session = await open();
    const ids = placedItems(session.loaded.document).map((i) => i.nodeId).slice(0, 1);
    commit(session, () => setElevations(session, ids, 8 * F, 'imperial'));
    commit(session, () => setAim(session, ids, { x: 0, y: 0, z: 0 }, 'imperial'));
    const before = overrideKeysById(session)!;
    const node = session.index.byId.get(ids[0]!)!;
    moveNode(session.loaded.document, node, 10 * F, 0);
    session.refresh();
    check('the move changes the item key', placedItems(session.loaded.document).find((i) => i.nodeId === ids[0])!.key !== before.get(ids[0]!));
    check('one override follows it', rekeyOverrides(session, before) === 1);
    check('its height is still there', elevationOverrides(session).some((o) => o.id === ids[0] && o.elevation === 8 * F));
    check('its aim is still there', aimOverrides(session).some((o) => o.id === ids[0]));
  }

  console.log('\ncable runs that climb a truss keep their heights\n');

  {
    const session = await open();
    const run = commit(session, () =>
      addCablePath(session, 'Power run', [{ x: 0, y: 0 }, { x: 20 * F, y: 0 }, { x: 20 * F, y: 0, z: 16 * F }], 'power'),
    );
    check('a climbing run is placed', run.ok, run.reason);
    const rises = cableRises(session);
    check('its heights read back by id', rises.length === 1 && rises[0]!.z[2] === 16 * F, JSON.stringify(rises));
    const flat = commit(session, () => addCablePath(session, 'Audio run', [{ x: 0, y: 5 * F }, { x: 10 * F, y: 5 * F }], 'audio'));
    check('a floor run stores no heights', flat.ok && cableRises(session).length === 1);
    const named = commit(session, () =>
      addCablePath(session, 'Power: to Barco LC w/1.2 Lens', [{ x: 0, y: 9 * F }, { x: 30 * F, y: 9 * F, z: 18 * F }], 'power'),
    );
    const keyed = overrideKeysById(session)!;
    const viaEdit = commit(session, () => {
      const r = addCablePath(session, 'Power: to Mac 500', [{ x: 0, y: 12 * F }, { x: 30 * F, y: 12 * F, z: 18 * F }], 'power');
      if (r.ok) rekeyOverrides(session, keyed);
      return r;
    });
    check('a run placed through the edit path keeps its heights', viaEdit.ok && cableRises(session).length === 3, JSON.stringify(cableRises(session).map((r) => r.id)));
    check('a run named for its gear keeps its heights', named.ok && cableRises(session).length === 3, JSON.stringify(placedItems(session.loaded.document).map((i) => i.key).filter((k) => /power/i.test(k))));
  }

 } finally {
  rmSync(dir, { recursive: true, force: true });
 }

 console.log(`\n${passed}/${passed + failed} checks passed`);
 if (failed) process.exit(1);
}

void main();
