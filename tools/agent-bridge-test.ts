/**
 * The "bring your own AI" path, end to end without a window.
 *
 *   npx tsx tools/agent-bridge-test.ts
 *
 * 1. The tool catalog an assistant sees is well formed.
 * 2. The stdio MCP server finds the app through the bridge file, relays calls
 *    with the token, and says plainly when Groundplan is not listening.
 * 3. The bridge refuses browsers, wrong tokens and unknown tools.
 * 4. The dispatcher turns feet-from-the-room-corner into the logical units the
 *    window's handlers take, and reads a real plan back in feet.
 */

import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AGENT_TOOLS, BRIDGE_FILE_NAME, NOT_LISTENING, readBridgeInfo } from '../src/agent/protocol.js';
import { handleMcpMessage } from '../src/agent/mcp-stdio.js';
import { startAgentBridge, stopAgentBridge } from '../src/main/agent-bridge.js';
import { createAgentDispatcher } from '../src/main/agent-tools.js';
import { createBlankPlan } from '../src/format/blank.js';
import { Session } from '../src/main/session.js';

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    console.log(` FAIL ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 300)}`}`);
  }
};

function rawPost(port: number, headers: Record<string, string>, body: string): Promise<number> {
  return new Promise((resolve) => {
    const req = request({ host: '127.0.0.1', port, path: '/call', method: 'POST', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', () => resolve(-1));
    req.end(body);
  });
}

type ToolResult = { result: { content: Array<{ type: string; text?: string; data?: string }>; isError: boolean } };

async function main() {
  // --- 1. catalog ---------------------------------------------------------
  check('tool names are unique', new Set(AGENT_TOOLS.map((t) => t.name)).size === AGENT_TOOLS.length);
  check(
    'every required field is declared',
    AGENT_TOOLS.every((tool) => {
      const schema = tool.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
      return (schema.required ?? []).every((key) => key in (schema.properties ?? {}));
    }),
  );
  check('descriptions say what to do', AGENT_TOOLS.every((t) => t.description.length > 30));

  // --- 2 & 3. bridge + stdio server --------------------------------------
  const userData = mkdtempSync(join(tmpdir(), 'gp-agent-'));
  const bridgeFile = join(userData, BRIDGE_FILE_NAME);
  const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];

  const before = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_plan', arguments: {} } },
    { bridgeFiles: [bridgeFile] },
  )) as ToolResult;
  check(
    'with the switch off the assistant is told how to turn it on',
    before.result.isError && before.result.content[0]?.text === NOT_LISTENING,
    before,
  );

  const status = await startAgentBridge(userData, 'test', async (tool, args) => {
    calls.push({ tool, args });
    if (tool === 'get_plan_image') return { ok: true, imagePng: 'iVBORw0KGgo=', result: { ok: true } };
    return { ok: true, result: { echoed: tool } };
  });
  check('bridge listens on a port', status.listening && (status.port ?? 0) > 0, status);
  check('bridge file is written', existsSync(bridgeFile));
  if (process.platform !== 'win32') {
    check('bridge file is private to the user', (statSync(bridgeFile).mode & 0o077) === 0);
  }
  const info = readBridgeInfo([bridgeFile]);
  check('bridge file parses', info?.port === status.port && (info?.token.length ?? 0) >= 32, info);

  const init = (await handleMcpMessage({ jsonrpc: '2.0', id: 0, method: 'initialize' })) as {
    result: { serverInfo: { name: string } };
  };
  check('initialize names the server', init.result.serverInfo.name === 'groundplan');
  const listed = (await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' })) as {
    result: { tools: unknown[] };
  };
  check('tools/list returns the catalog', listed.result.tools.length === AGENT_TOOLS.length);
  check(
    'notifications get no reply',
    (await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' })) === null,
  );

  const relayed = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_label', arguments: { text: 'Hi', xFt: 1, yFt: 2 } } },
    { bridgeFiles: [bridgeFile] },
  )) as ToolResult;
  check('tools/call relays to the app', !relayed.result.isError && calls.at(-1)?.tool === 'add_label', relayed);
  check('arguments arrive intact', calls.at(-1)?.args.text === 'Hi' && calls.at(-1)?.args.yFt === 2);

  const picture = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_plan_image', arguments: {} } },
    { bridgeFiles: [bridgeFile] },
  )) as ToolResult;
  check('screenshots come back as an image block', picture.result.content[0]?.type === 'image', picture);

  const stranger = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'rm_rf', arguments: {} } },
    { bridgeFiles: [bridgeFile] },
  )) as ToolResult;
  check('unknown tools are refused before reaching the app', stranger.result.isError && calls.length === 2);

  const port = status.port!;
  const body = JSON.stringify({ tool: 'get_plan', args: {} });
  const good = { authorization: `Bearer ${info!.token}`, 'content-type': 'application/json' };
  check('a wrong token is refused', (await rawPost(port, { ...good, authorization: 'Bearer nope' }, body)) === 401);
  check('a browser origin is refused', (await rawPost(port, { ...good, origin: 'https://evil.example' }, body)) === 403);
  check('the right token is accepted', (await rawPost(port, good, body)) === 200);

  await stopAgentBridge();
  check('switching off removes the bridge file', !existsSync(bridgeFile));
  const after = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_plan', arguments: {} } },
    { bridgeFiles: [bridgeFile] },
  )) as ToolResult;
  check('after switching off the assistant is told again', after.result.content[0]?.text === NOT_LISTENING);

  writeFileSync(bridgeFile, '{"format":"groundplan-agent-bridge","port":1,"token":"x"}');
  const stale = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'get_plan', arguments: {} } },
    { bridgeFiles: [bridgeFile] },
  )) as ToolResult;
  check('a stale file left by a crash reads as not listening', stale.result.isError, stale);

  // --- 4. dispatcher on a real plan ---------------------------------------
  const blank = createBlankPlan({ room: { width: 100 * 120, depth: 50 * 120 }, roomName: 'Test Hall' });
  check('blank plan builds', blank.ok && !!blank.file, blank.reason);
  const planPath = join(userData, 'Test Hall.rv4');
  writeFileSync(planPath, blank.file!);
  const session = new Session(planPath, blank.file!);
  const extent = session.scene.roomExtent!;

  const invoked: Array<{ channel: string; args: unknown[] }> = [];
  const shown: Array<{ opened: boolean }> = [];
  const dispatch = createAgentDispatcher({
    invoke: async (channel, ...args) => {
      invoked.push({ channel, args });
      if (channel === 'plan:place-gear') return { ok: true, created: [9001], method: 'library', doc: { fake: true } };
      if (channel === 'edit:undo') return invoked.filter((c) => c.channel === 'edit:undo').length <= 2 ? { fake: true } : null;
      return { ok: true, doc: { fake: true } };
    },
    session: () => session,
    capturePng: async () => null,
    showDoc: (_doc, opened) => shown.push({ opened }),
    openPlan: async () => null,
  });

  const plan = await dispatch('get_plan', {});
  const room = (plan.result as { room: { widthFt: number; depthFt: number } }).room;
  check('get_plan reports the room in feet', Math.abs(room.widthFt - 100) < 1 && Math.abs(room.depthFt - 50) < 1, room);

  const placed = await dispatch('place_items', {
    items: [{ name: 'Double Door', xFt: 10, yFt: 0, rotationDeg: 90 }],
  });
  const gear = invoked.find((c) => c.channel === 'plan:place-gear');
  check('place_items succeeds', placed.ok, placed);
  check(
    'feet from the room corner become sheet units',
    // Stored y points up the sheet, so the on-screen top edge is maxY.
    gear?.args[1] === extent.minX + 1200 && gear?.args[2] === extent.maxY,
    { args: gear?.args, extent },
  );
  check(
    'a rotation follows the placement',
    invoked.some((c) => c.channel === 'plan:rotate' && c.args[0] === 9001 && c.args[1] === 90),
  );
  check('the window is shown the result', shown.length > 0 && shown.every((s) => !s.opened));

  await dispatch('move_objects', { ids: [5, 6], dxFt: 2.5, dyFt: -1 });
  const moved = invoked.at(-1)!;
  check(
    'moves go through the batch handler in units',
    moved.channel === 'edit:batch' && moved.args[0] === 'move' && moved.args[2] === 300 && moved.args[3] === 120,
    moved,
  );
  await dispatch('move_objects', { id: 5, dxFt: 1, dyFt: 0 });
  check('a lone "id" is taken where "ids" is wanted', JSON.stringify(invoked.at(-1)!.args[1]) === '[5]', invoked.at(-1));

  await dispatch('fill_seating', { style: 'banquet', chair: 'Chair', table: '60in Round', seatsPerTable: 10, maxSeats: 200 });
  const seating = invoked.at(-1)!;
  const req = seating.args[0] as { focusY: number; maxSeats: number; seatsPerTable: number };
  check(
    'seating faces the front wall like the Room panel',
    seating.channel === 'plan:seating-apply' && req.focusY === extent.minY - 720 && req.maxSeats === 200,
    req,
  );

  const depthFt = (extent.maxY - extent.minY) / 120;
  await dispatch('add_stage', { xFt: 50, yFt: depthFt - 6, widthFt: 24, depthFt: 12, heightIn: 32 });
  const stage = invoked.at(-1)!;
  check(
    'a stage centred 6 ft off the bottom wall sits on it, centred on x',
    stage.channel === 'plan:stage-add' &&
      Math.abs(Number(stage.args[1]) - extent.minY) < 1 &&
      Math.abs(Number(stage.args[0]) - (extent.minX + 50 * 120 - 12 * 120)) < 1 &&
      JSON.stringify(stage.args[6]) === '["front"]',
    { args: stage.args, extent },
  );
  await dispatch('add_stage', { xFt: 30, yFt: 20, widthFt: 24, depthFt: 12, facing: 'bottom', stairs: ['front', 'left'] });
  const flipped = invoked.at(-1)!;
  check(
    'a stage facing an audience below it puts its front stairs on the lower edge',
    JSON.stringify(flipped.args[6]) === '["back","left"]',
    flipped.args,
  );
  check('stage height is in inches, size in feet', stage.args[2] === 24 * 120 && stage.args[4] === 320, stage.args);

  const missing = await dispatch('set_object', { id: 9001, xFt: 20 });
  check('set_object refuses an id that is not on the plan', !missing.ok && /get_plan/.test(missing.reason ?? ''), missing);
  const realId = [...session.index.byId.values()].find((n) => n.cls === 'RVShape' || n.cls === 'RVLabel')?.id;
  if (realId != null) {
    invoked.length = 0;
    const set = await dispatch('set_object', { id: realId, xFt: 20, rotationDeg: 45, widthFt: 6, depthFt: 3, name: 'Bar' });
    const channels = invoked.map((c) => c.channel);
    check('set_object resizes, orients, positions and renames', set.ok && channels.join() === 'plan:resize,edit:batch,edit:move-to,edit:relabel', { channels, set });
    const moveTo = invoked.find((c) => c.channel === 'edit:move-to');
    check('set_object leaves the untouched axis alone', moveTo?.args[1] === extent.minX + 2400 && moveTo?.args[2] === null, moveTo?.args);
    const orient = invoked.find((c) => c.channel === 'edit:batch');
    check('rotation is absolute (orient), not a turn', orient?.args[0] === 'orient' && orient?.args[2] === 45, orient?.args);
  }

  invoked.length = 0;
  const run = await dispatch('add_cable_run', { kind: 'audio', points: [{ xFt: 0, yFt: 10 }, { xFt: 20, yFt: 10 }, { xFt: 20, yFt: 30 }] });
  const cable = invoked.at(-1)!;
  check(
    'a cable run goes through every point, named for its kind',
    run.ok && cable.channel === 'plan:add-cable-path' && cable.args[0] === 'Signal run' &&
      (cable.args[1] as unknown[]).length === 3 && cable.args[2] === 'audio',
    cable,
  );
  const shortRun = await dispatch('add_cable_run', { points: [{ xFt: 1, yFt: 1 }] });
  check('a one-point run is refused with a reason', !shortRun.ok && /two points/.test(shortRun.reason ?? ''), shortRun);

  const notText = await dispatch('edit_text', { id: 123456, text: 'x' });
  check('edit_text refuses things that are not labels', !notText.ok && /not a text label/.test(notText.reason ?? ''), notText);

  // Every edit says what it changed. Wire one handler to really edit the plan.
  const { createLabel } = await import('../src/format/annotate.js');
  const live = createAgentDispatcher({
    invoke: async (channel, ...args) => {
      if (channel === 'plan:add-label') {
        const made = createLabel(session.loaded.document, session.index, String(args[0]), Number(args[1]), Number(args[2]));
        session.refresh();
        return made;
      }
      return { ok: true };
    },
    session: () => session,
    capturePng: async () => null,
    showDoc: () => undefined,
    openPlan: async () => null,
  });
  const labelled = await live('add_label', { text: 'REGISTRATION', xFt: 10, yFt: 5 });
  const changes = (labelled.result as { changes?: { added?: Record<string, number>; newObjects?: Array<{ name: string; xFt: number; yFt: number }> } }).changes;
  check('an edit reports what it added, by name', labelled.ok && changes?.added?.REGISTRATION === 1, labelled);
  check(
    'and where the new object landed, in feet',
    changes?.newObjects?.[0]?.name === 'REGISTRATION' && Math.abs(changes.newObjects[0].xFt - 10) < 0.5 && Math.abs(changes.newObjects[0].yFt - 5) < 0.5,
    changes?.newObjects,
  );
  const near = await live('get_plan', { nearXFt: 10, nearYFt: 5, radiusFt: 1 });
  const nearby = (near.result as { objects: Array<{ name: string }> }).objects;
  check('get_plan can list what is near a point', nearby.some((o) => o.name === 'REGISTRATION'), nearby);

  const undone = await dispatch('undo', { steps: 5 });
  check('undo stops when there is nothing left', undone.ok && (undone.result as { steps: number }).steps === 2, undone);

  const bad = await dispatch('move_objects', { ids: [], dxFt: 1, dyFt: 1 });
  check('bad input comes back as a reason, not a crash', !bad.ok && /ids/.test(bad.reason ?? ''), bad);

  // --- the tools added so an assistant can do everything a person can ----
  await dispatch('fill_seating', { style: 'crescent', chair: 'Chair', table: 'Round 60"', seatsPerTable: 6, front: 'top' });
  const crescent = invoked.at(-1)!.args[0] as { seatsPerTable: number; focusY: number };
  check('"crescent rounds of 6" asks the solver for six chairs a table', crescent.seatsPerTable === 10, crescent);
  check('front: top faces the audience the other way', crescent.focusY === extent.maxY + 720, crescent);

  const catalog = [
    { id: 'a', name: 'Round 60"', category: 'table-round', width: 600, height: 600 },
    { id: 'b', name: 'Door - Double (In)', category: 'door', width: 600, height: 400 },
    { id: 'c', name: '6\' x 30"', category: 'table-rect', width: 720, height: 300 },
    { id: 'd', name: 'Round 72"', category: 'table-round', width: 720, height: 720 },
  ];
  const searching = createAgentDispatcher({
    invoke: async (channel) => (channel === 'inventory:list' ? { items: catalog, total: catalog.length } : { ok: true }),
    session: () => session,
    capturePng: async () => null,
    showDoc: () => undefined,
    openPlan: async () => null,
  });
  const names = async (query: string) =>
    ((await searching('search_library', { query })).result as { items: Array<{ name: string }> }).items.map((i) => i.name);
  check('"60in round" finds Round 60"', (await names('60in round'))[0] === 'Round 60"');
  check('"double door" finds the double door', (await names('double door'))[0] === 'Door - Double (In)');
  check('"6ft x 30 table" finds the 6\' x 30" table', (await names('6ft x 30 table'))[0] === '6\' x 30"');

  const aligned = await dispatch('align_objects', { ids: [5, 6], mode: 'left' });
  check('align goes to the arrange handler', aligned.ok && invoked.at(-1)!.channel === 'edit:arrange' && invoked.at(-1)!.args[0] === 'align-left');
  await dispatch('set_color', { ids: [5], color: '#ff0000' });
  check('colours become COLORREF (0x00BBGGRR)', invoked.at(-1)!.args[0] === 'recolor' && invoked.at(-1)!.args[2] === 0x0000ff);
  const badColor = await dispatch('set_color', { ids: [5], color: 'red' });
  check('a colour that is not #rrggbb says so', !badColor.ok && /#rrggbb/.test(badColor.reason ?? ''));

  const calc = await dispatch('calculate_projection', { screenWidthFt: 16, projector: 'UDX' });
  const lenses = (calc.result as { lenses?: Array<{ throwFt: { nearest: number } }> }).lenses ?? [];
  check('the lens calculator gives throws in feet for a named projector', lenses.length > 0 && lenses.every((l) => l.throwFt.nearest > 0), calc);
  const projectorList = await dispatch('calculate_projection', {});
  check('with nothing given it lists the projectors', ((projectorList.result as { projectors?: unknown[] }).projectors ?? []).length > 0);

  const help = await dispatch('help', {});
  check('help returns the guide', /# Driving Groundplan/.test(String((help.result as { guide: string }).guide)));
  const { aiQuickStart } = await import('./build-ai-quick-start.js');
  check(
    'docs/ai-quick-start.md is up to date (npx tsx tools/build-ai-quick-start.ts)',
    // Windows checkouts turn line ends into CRLF.
    readFileSync(join(import.meta.dirname, '..', 'docs', 'ai-quick-start.md'), 'utf8').replace(/\r\n/g, '\n') === aiQuickStart(),
  );
  check(
    'every tool says whether it only reads',
    AGENT_TOOLS.every((t) => typeof t.annotations?.readOnlyHint === 'boolean'),
  );
  const windowless = await dispatch('list_layers', {});
  check('window-only tools say so when there is no window', !windowless.ok && /window/.test(windowless.reason ?? ''), windowless);

  const noPlan = createAgentDispatcher({
    invoke: async () => ({ ok: true }),
    session: () => null,
    capturePng: async () => null,
    showDoc: () => undefined,
    openPlan: async () => null,
  });
  const refused = await noPlan('add_label', { text: 'x', xFt: 0, yFt: 0 });
  check('drawing with no plan open says what to do', !refused.ok && /new_plan/.test(refused.reason ?? ''), refused);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

void main();
