/**
 * What each assistant tool does inside the running app.
 *
 * Nothing here edits a document directly. Every change goes through the same
 * IPC handler a click in the window uses (`invoke`), so an assistant gets the
 * app's door-to-wall snapping, inventory symbols, seating solver, round-trip
 * gate and Undo for free, and cannot do anything the user could not.
 *
 * The only job of this file is translation: feet measured from the room's
 * top-left corner in, logical units (tenths of an inch, sheet origin) out, and
 * short, plain results back that a model can reason about.
 */

import type { Session } from './session.js';
import type { RVNode } from '../format/rv.js';
import { measureNode, nodeCentre } from '../format/edit.js';
import { buildSchedule } from '../format/schedule.js';
import { feetToUnits, unitsToFeet, type BridgeCallReply } from '../agent/protocol.js';

export interface AgentHostContext {
  /** Runs a registered IPC handler as if the window had called it. */
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  session(): Session | null;
  capturePng(): Promise<Buffer | null>;
  /** Shows a document the handlers returned; `opened` means a different plan. */
  showDoc(doc: unknown, opened: boolean): void;
  /**
   * Opens a plan file the assistant named. The window's own `file:open` only
   * accepts paths the user picked in a dialog, so this is its own door: it
   * still asks before discarding unsaved work, and only opens plan files.
   */
  openPlan(path: string): Promise<{ path?: string } | null>;
}

interface EditReply {
  ok: boolean;
  reason?: string;
  created?: number[];
  placed?: number;
  note?: string;
  text?: string;
  method?: string;
  warnings?: string[];
  buildList?: unknown;
  path?: string;
  cancelled?: boolean;
  doc?: unknown;
}

/**
 * The room as the user sees it on screen.
 *
 * Plans store y pointing UP the sheet (the canvas flips it), so the top-left
 * corner on screen is (minX, maxY) and feet "down" are negative logical y.
 */
interface Frame {
  originX: number;
  originY: number;
  widthFt: number | null;
  depthFt: number | null;
}

function frameOf(session: Session | null): Frame {
  const extent = session?.scene.roomExtent;
  if (!extent) return { originX: 0, originY: 0, widthFt: null, depthFt: null };
  return {
    originX: extent.minX,
    originY: extent.maxY,
    widthFt: unitsToFeet(extent.maxX - extent.minX),
    depthFt: unitsToFeet(extent.maxY - extent.minY),
  };
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function requireNumbers(args: Record<string, unknown>, keys: string[]): void {
  const missing = keys.filter((key) => !finite(args[key]));
  if (missing.length) throw new Error(`${missing.join(', ')} must be numbers (feet)`);
}

function idList(raw: unknown): number[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error('ids must be a non-empty list of object ids from get_plan');
  return raw.map((value) => {
    const id = Number(value);
    if (!Number.isSafeInteger(id)) throw new Error(`not an object id: ${String(value)}`);
    return id;
  });
}

function nameOf(node: RVNode): string | undefined {
  if (node.cls === 'RVLabel' && node.labels.length >= 2) return node.labels[1];
  return node.labels.find((s) => !/^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(s));
}

const optionalFeet = (value: unknown): number | undefined => (finite(value) ? feetToUnits(value) : undefined);

function roomSpec(args: Record<string, unknown>): Record<string, unknown> {
  const shape = typeof args.shape === 'string' ? args.shape : 'rectangle';
  const spec: Record<string, unknown> = { shape };
  if (shape === 'circle') {
    const diameter = finite(args.diameterFt) ? args.diameterFt : finite(args.widthFt) ? args.widthFt : undefined;
    if (!finite(diameter)) throw new Error('a circle room needs diameterFt');
    spec.diameter = feetToUnits(diameter);
    return spec;
  }
  requireNumbers(args, ['widthFt', 'depthFt']);
  spec.width = feetToUnits(args.widthFt);
  spec.depth = feetToUnits(args.depthFt);
  if (finite(args.cornerRadiusFt)) spec.cornerRadius = feetToUnits(args.cornerRadiusFt);
  if (finite(args.notchWidthFt)) spec.notchWidth = feetToUnits(args.notchWidthFt);
  if (finite(args.notchDepthFt)) spec.notchDepth = feetToUnits(args.notchDepthFt);
  return spec;
}

/** The plan as an assistant needs to see it: compact, in feet. */
function describePlan(session: Session, args: Record<string, unknown>) {
  const frame = frameOf(session);
  const needle = typeof args.nameContains === 'string' ? args.nameContains.toLowerCase() : null;
  const limit = finite(args.limit) && args.limit >= 0 ? Math.min(1000, Math.floor(args.limit)) : 150;

  const seen = new Set<number>();
  const objects: Array<Record<string, unknown>> = [];
  let total = 0;
  for (const primitive of session.scene.primitives) {
    if (seen.has(primitive.selectId)) continue;
    seen.add(primitive.selectId);
    const node = session.index.byId.get(primitive.selectId);
    if (!node) continue;
    total++;
    const name = nameOf(node);
    if (needle && !(name ?? '').toLowerCase().includes(needle)) continue;
    if (objects.length >= limit) continue;
    const size = measureNode(node);
    const centre = nodeCentre(node) ?? {
      x: (node.bounds.left + node.bounds.right) / 2,
      y: (node.bounds.top + node.bounds.bottom) / 2,
    };
    objects.push({
      id: node.id,
      name,
      layer: String(primitive.layer),
      xFt: unitsToFeet(centre.x - frame.originX),
      yFt: unitsToFeet(frame.originY - centre.y),
      widthFt: unitsToFeet(size.width),
      depthFt: unitsToFeet(size.height),
      rotationDeg:
        node.angle != null && Number.isFinite(node.angle) ? Math.round((node.angle * 180) / Math.PI) : undefined,
    });
  }
  const schedule = buildSchedule(session.loaded.document);
  return {
    file: session.path,
    name: session.loaded.name,
    unsavedChanges: session.dirty,
    canUndo: session.canUndo(),
    room:
      frame.widthFt == null
        ? null
        : { widthFt: frame.widthFt, depthFt: frame.depthFt, note: 'bounding box of the walls' },
    coordinates:
      'feet from the top-left corner of the room as drawn on screen; x right, y down. ' +
      'The front of the room (stage end, where seating faces) is the bottom wall, y = room depth.',
    counts: schedule.groups.map((group) => ({ name: group.name, count: group.count })),
    objectsOnPlan: total,
    listed: objects.length,
    objects,
  };
}

export function createAgentDispatcher(ctx: AgentHostContext) {
  const call = async (channel: string, ...args: unknown[]): Promise<EditReply> => {
    try {
      const reply = (await ctx.invoke(channel, ...args)) as EditReply | null | undefined;
      return reply ?? { ok: false, reason: 'nothing changed' };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  };

  /** Feet from the on-screen top-left of the room → logical units on the sheet. */
  const at = (xFt: unknown, yFt: unknown) => {
    const frame = frameOf(ctx.session());
    return { x: frame.originX + feetToUnits(xFt), y: frame.originY - feetToUnits(yFt) };
  };

  const finish = (reply: EditReply, extra?: Record<string, unknown>): BridgeCallReply => {
    if (reply.doc) ctx.showDoc(reply.doc, false);
    if (!reply.ok) return { ok: false, reason: reply.reason ?? (reply.cancelled ? 'the user cancelled' : 'refused') };
    return {
      ok: true,
      result: {
        ok: true,
        // A seating fill creates hundreds of ids; the count is what matters.
        created: reply.created && reply.created.length > 20 ? undefined : reply.created,
        createdCount: reply.created?.length,
        note: reply.note ?? reply.text,
        warnings: reply.warnings,
        ...extra,
      },
    };
  };

  const needPlan = (): Session => {
    const session = ctx.session();
    if (!session) throw new Error('no plan is open. Use new_plan or open_plan first');
    return session;
  };

  async function dispatch(tool: string, args: Record<string, unknown>): Promise<BridgeCallReply> {
    try {
      switch (tool) {
        case 'get_plan': {
          const session = ctx.session();
          if (!session) return { ok: true, result: { open: false, note: 'no plan is open; use new_plan or open_plan' } };
          return { ok: true, result: describePlan(session, args) };
        }

        case 'get_plan_image': {
          const png = await ctx.capturePng();
          if (!png) return { ok: false, reason: 'the Groundplan window is not showing' };
          return { ok: true, imagePng: png.toString('base64'), result: { ok: true } };
        }

        case 'new_plan': {
          const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Untitled plan';
          const reply = await call('file:new', {
            name,
            room: roomSpec(args),
            ceilingHeight: optionalFeet(args.ceilingFt),
            autosave: true,
          });
          if (reply.ok && reply.doc) ctx.showDoc(reply.doc, true);
          if (!reply.ok) return finish(reply);
          return { ok: true, result: { ok: true, file: (reply.doc as { path?: string })?.path, ...describeRoom(ctx) } };
        }

        case 'open_plan': {
          if (typeof args.path !== 'string' || !args.path) throw new Error('path is required');
          const doc = await ctx.openPlan(args.path);
          if (!doc) return { ok: false, reason: 'that file could not be opened' };
          ctx.showDoc(doc, true);
          return { ok: true, result: { ok: true, file: doc.path, ...describeRoom(ctx) } };
        }

        case 'set_room': {
          needPlan();
          const reply = await call('plan:room-create-from-spec', roomSpec(args));
          return finish(reply, reply.ok ? describeRoom(ctx) : undefined);
        }

        case 'set_room_outline': {
          needPlan();
          const raw = Array.isArray(args.points) ? (args.points as Array<Record<string, unknown>>) : [];
          if (raw.length < 3) throw new Error('give at least three corners');
          raw.forEach((point) => requireNumbers(point, ['xFt', 'yFt']));
          const xs = raw.map((p) => Number(p.xFt));
          const ys = raw.map((p) => Number(p.yFt));
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
          const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
          const points = raw.map((p) => ({ x: feetToUnits(Number(p.xFt) - cx), y: feetToUnits(cy - Number(p.yFt)) }));
          const reply = await call('plan:room-create-polygon', points);
          return finish(reply, reply.ok ? describeRoom(ctx) : undefined);
        }

        case 'search_library': {
          const query = typeof args.query === 'string' ? args.query : '';
          const limit = finite(args.limit) && args.limit > 0 ? Math.min(100, Math.floor(args.limit)) : 25;
          const state = (await ctx.invoke('inventory:list', query, null, null)) as {
            items?: Array<{
              id: string;
              name: string;
              department?: string;
              category?: string;
              view?: string;
              width?: number;
              height?: number;
            }>;
            total?: number;
          };
          const items = (state?.items ?? [])
            // Elevations are drawings of the side of a thing; a top-down plan wants the plan view.
            .filter((item) => !item.view || item.view === 'plan' || item.view === 'top')
            .slice(0, limit)
            .map((item) => ({
              name: item.name,
              department: item.department,
              category: item.category,
              widthFt: finite(item.width) ? unitsToFeet(item.width) : undefined,
              depthFt: finite(item.height) ? unitsToFeet(item.height) : undefined,
            }));
          return { ok: true, result: { query, found: items.length, libraryTotal: state?.total, items } };
        }

        case 'place_items': {
          needPlan();
          const list = Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>) : [];
          if (!list.length) throw new Error('items must list at least one thing to place');
          if (list.length > 200) throw new Error('place at most 200 items per call');
          const results: Array<Record<string, unknown>> = [];
          let lastDoc: unknown;
          for (const item of list) {
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            if (!name || !finite(item.xFt) || !finite(item.yFt)) {
              results.push({ name, ok: false, reason: 'needs name, xFt and yFt' });
              continue;
            }
            const point = at(item.xFt, item.yFt);
            const placed = await call('plan:place-gear', name, point.x, point.y);
            if (placed.doc) lastDoc = placed.doc;
            if (!placed.ok) {
              results.push({ name, ok: false, reason: placed.reason });
              continue;
            }
            const id = placed.created?.[0];
            if (id != null && finite(item.rotationDeg) && item.rotationDeg % 360 !== 0) {
              const turned = await call('plan:rotate', id, item.rotationDeg);
              if (turned.doc) lastDoc = turned.doc;
            }
            results.push({ name, ok: true, id, how: placed.method });
          }
          if (lastDoc) ctx.showDoc(lastDoc, false);
          const placedCount = results.filter((r) => r.ok).length;
          return {
            ok: placedCount > 0,
            reason: placedCount ? undefined : 'nothing was placed: ' + JSON.stringify(results),
            result: { placed: placedCount, of: list.length, results },
          };
        }

        case 'fill_seating': {
          const session = needPlan();
          if (typeof args.chair !== 'string' || !args.chair.trim()) throw new Error('chair is required (use search_library)');
          const extent = session.scene.roomExtent;
          if (!extent) return { ok: false, reason: 'draw a room first (set_room)' };
          const request = {
            style: typeof args.style === 'string' ? args.style : 'theatre',
            // As the Room panel: everyone faces a point just beyond the front
            // wall, which is the bottom of the room on screen (lowest stored y).
            focusX: (extent.minX + extent.maxX) / 2,
            focusY: extent.minY - 6 * 120,
            chairName: args.chair,
            tableName: typeof args.table === 'string' ? args.table : undefined,
            seatsPerTable: finite(args.seatsPerTable) ? args.seatsPerTable : undefined,
            maxSeats: finite(args.maxSeats) ? args.maxSeats : undefined,
            front: optionalFeet(args.frontClearanceFt),
            side: optionalFeet(args.sideClearanceFt),
            rear: optionalFeet(args.rearClearanceFt),
            aisle: optionalFeet(args.aisleFt),
            centreAisle: optionalFeet(args.centreAisleFt) ?? 0,
            append: args.add === true,
          };
          const reply = await call(
            'plan:seating-apply',
            request,
            args.chair,
            typeof args.table === 'string' && args.table.trim() ? args.table : undefined,
          );
          return finish(reply, { placed: reply.placed });
        }

        case 'add_stage': {
          needPlan();
          requireNumbers(args, ['xFt', 'yFt', 'widthFt', 'depthFt']);
          const point = at(args.xFt, args.yFt);
          const height = finite(args.heightIn) ? Math.round(args.heightIn * 10) : 240;
          const stairs = Array.isArray(args.stairs) ? args.stairs.filter((s) => typeof s === 'string') : undefined;
          const reply = await call(
            'plan:stage-add',
            point.x,
            point.y,
            feetToUnits(args.widthFt),
            feetToUnits(args.depthFt),
            height,
            undefined,
            stairs,
          );
          return finish(reply, { buildList: reply.buildList });
        }

        case 'add_label': {
          needPlan();
          requireNumbers(args, ['xFt', 'yFt']);
          if (typeof args.text !== 'string' || !args.text.trim()) throw new Error('text is required');
          const point = at(args.xFt, args.yFt);
          return finish(await call('plan:add-label', args.text, point.x, point.y));
        }

        case 'draw': {
          needPlan();
          requireNumbers(args, ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft']);
          const shape = args.shape === 'rect' || args.shape === 'ellipse' ? args.shape : 'line';
          const a = at(args.x1Ft, args.y1Ft);
          const b = at(args.x2Ft, args.y2Ft);
          return finish(await call('plan:draw', shape, a.x, a.y, b.x, b.y));
        }

        case 'add_dimension': {
          needPlan();
          requireNumbers(args, ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft']);
          const a = at(args.x1Ft, args.y1Ft);
          const b = at(args.x2Ft, args.y2Ft);
          return finish(await call('plan:add-dimension', a.x, a.y, b.x, b.y));
        }

        case 'move_objects': {
          needPlan();
          requireNumbers(args, ['dxFt', 'dyFt']);
          return finish(await call('edit:batch', 'move', idList(args.ids), feetToUnits(args.dxFt), -feetToUnits(args.dyFt)));
        }

        case 'rotate_objects': {
          needPlan();
          requireNumbers(args, ['degrees']);
          return finish(await call('edit:batch', 'rotate-each', idList(args.ids), args.degrees));
        }

        case 'duplicate_objects': {
          needPlan();
          requireNumbers(args, ['dxFt', 'dyFt']);
          return finish(
            await call('edit:batch', 'duplicate', idList(args.ids), feetToUnits(args.dxFt), -feetToUnits(args.dyFt)),
          );
        }

        case 'array_grid': {
          needPlan();
          requireNumbers(args, ['id', 'columns', 'rows']);
          return finish(
            await call(
              'edit:array-grid',
              Number(args.id),
              Math.max(1, Math.floor(Number(args.columns))),
              Math.max(1, Math.floor(Number(args.rows))),
              optionalFeet(args.gapXFt) ?? null,
              optionalFeet(args.gapYFt) ?? null,
            ),
          );
        }

        case 'copy_objects': {
          needPlan();
          const reply = await call('edit:clipboard-copy', idList(args.ids));
          return finish(reply, reply.ok ? { copied: (reply as { count?: number }).count } : undefined);
        }

        case 'paste_objects': {
          needPlan();
          const point = finite(args.xFt) && finite(args.yFt) ? at(args.xFt, args.yFt) : undefined;
          return finish(point ? await call('edit:clipboard-paste', point) : await call('edit:clipboard-paste'));
        }

        case 'delete_objects': {
          needPlan();
          return finish(await call('edit:batch', 'delete', idList(args.ids)));
        }

        case 'undo':
        case 'redo': {
          needPlan();
          const steps = tool === 'undo' && finite(args.steps) ? Math.max(1, Math.min(50, Math.floor(args.steps))) : 1;
          let done = 0;
          let doc: unknown = null;
          for (let i = 0; i < steps; i++) {
            const next = await ctx.invoke(tool === 'undo' ? 'edit:undo' : 'edit:redo');
            if (!next) break;
            doc = next;
            done++;
          }
          if (doc) ctx.showDoc(doc, false);
          return done
            ? { ok: true, result: { ok: true, steps: done } }
            : { ok: false, reason: `nothing to ${tool}` };
        }

        case 'save_plan': {
          needPlan();
          const reply = await call('file:save', false);
          return finish(reply, { file: reply.path });
        }

        default:
          return { ok: false, reason: `unknown tool: ${tool}` };
      }
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  return dispatch;
}

function describeRoom(ctx: AgentHostContext): Record<string, unknown> {
  const frame = frameOf(ctx.session());
  return frame.widthFt == null
    ? { room: null }
    : { room: { widthFt: frame.widthFt, depthFt: frame.depthFt } };
}
