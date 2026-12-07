/**
 * "Draw it for me": the one place an AI drawing assistant plugs into the UI.
 *
 * The Guide's "Ask AI" box and the `ai.draw` command both send the user's
 * request here. Whatever assistant is registered handles it:
 *
 *   import { registerDrawAssistant } from './guide/draw-assist.js';
 *   const off = registerDrawAssistant({
 *     id: 'claude',
 *     label: 'Claude',
 *     async draw(request, helpers) {
 *       // call the model, edit the plan through window.groundplan / plan tools,
 *       // use helpers.runCommand('view.fit') etc. for UI steps
 *       return { ok: true, summary: 'Drew 8 sections and 12 doors.' };
 *     },
 *   });
 *
 * Code outside the bundle (a dev tool, a preload script) can do the same
 * through `window.groundplanDrawAssist.register(...)`.
 *
 * Groundplan ships no AI and holds no API key: users bring their own
 * assistant through Settings → AI assistants (a local MCP bridge). This
 * registry stays for an in-renderer assistant should one ever be wanted; by
 * default the built-in one below maps plain requests ("dimension the room",
 * "seating for 200", "build a stage") onto the app's own automation commands
 * and points anything bigger at the user's own AI.
 */

import type { CommandId } from '../commands.js';
import type { GuideContext } from './guide-content.js';

export interface DrawAssistRequest {
  prompt: string;
  context: GuideContext;
  /** Where the request came from, for the assistant's own logging. */
  source: 'guide' | 'palette' | 'automation';
}

export interface DrawAssistHelpers {
  runCommand: (id: CommandId) => void;
  notify: (message: string) => void;
}

export interface DrawAssistResult {
  ok: boolean;
  /** One or two sentences shown to the user under their request. */
  summary: string;
  /** Optional follow-ups the user can do by hand. */
  next?: string[];
}

export interface DrawAssistant {
  id: string;
  label: string;
  /** True for a model-backed assistant; the UI labels the built-in one plainly. */
  ai?: boolean;
  draw: (request: DrawAssistRequest, helpers: DrawAssistHelpers) => Promise<DrawAssistResult>;
}

interface PlannedAction {
  command: CommandId;
  says: string;
  needs?: 'doc' | 'room';
}

const RULES: Array<{ test: RegExp; action: PlannedAction }> = [
  { test: /\b(new|start|blank)\b.*\b(plan|room|ballroom|diagram)\b|\bnew plan\b/, action: { command: 'plan.new', says: 'Opened New plan: pick a shape and type the room size.' } },
  { test: /\b(outline|room shape|draw (the )?(room|walls))\b/, action: { command: 'room.outline', says: 'Picked the room outline tool: click each corner, then press Enter.', needs: 'doc' } },
  { test: /\bdimension/, action: { command: 'plan.dimension-room', says: 'Added a dimension to every wall.', needs: 'room' } },
  { test: /\b(seat|seating|chairs?|rounds?|tables?|banquet|theatre|theater|classroom|guests?)\b/, action: { command: 'seating.planner', says: 'Opened the Seating planner: enter a head count and style.', needs: 'room' } },
  { test: /\bstage|riser|deck\b/, action: { command: 'stage.build', says: 'Opened Build stage: choose the deck size and position.', needs: 'room' } },
  { test: /\b(door|column|pillar|asset|equipment|speaker|screen|projector)\b/, action: { command: 'insert.open', says: 'Opened the asset library: search for the item, then click the plan.', needs: 'doc' } },
  { test: /\b(label|text|note|name)\b/, action: { command: 'tool.text', says: 'Picked Text: click where the label goes.', needs: 'doc' } },
  { test: /\b(print|pdf)\b/, action: { command: 'plan.print', says: 'Opened Print.', needs: 'doc' } },
  { test: /\b(fit|whole plan|zoom out)\b/, action: { command: 'view.fit', says: 'Zoomed to fit the plan.', needs: 'doc' } },
];

/** Pure: which app commands a plain-language request maps onto, in order. */
export function planFromPrompt(prompt: string): PlannedAction[] {
  const text = prompt.toLowerCase();
  const out: PlannedAction[] = [];
  for (const rule of RULES) {
    if (rule.test.test(text) && !out.some((a) => a.command === rule.action.command)) out.push(rule.action);
  }
  return out;
}

export const BUILT_IN_ASSISTANT: DrawAssistant = {
  id: 'built-in',
  label: 'Quick actions',
  ai: false,
  async draw({ prompt, context }, { runCommand }) {
    const planned = planFromPrompt(prompt);
    if (!planned.length) {
      return {
        ok: false,
        summary:
          'That needs an AI. Turn on AI assistants in Settings and ask your own assistant (Claude, ChatGPT, Cursor) to draw it. Quick actions here understand "dimension the room", "seating for 200 guests", "build a stage" or "add a door".',
      };
    }
    const done: string[] = [];
    const blocked: string[] = [];
    // Dialogs and tools are one-at-a-time, so run the first action that can
    // run now and offer the rest as next steps.
    for (const action of planned) {
      const ready =
        !action.needs ||
        (action.needs === 'doc' && context.hasDoc) ||
        (action.needs === 'room' && context.hasDoc && context.hasRoom);
      if (ready && !done.length) {
        runCommand(action.command);
        done.push(action.says);
      } else {
        blocked.push(
          ready
            ? action.says.replace(/^(Opened|Picked|Added|Zoomed)/, (verb) => `Next: ${verb.toLowerCase()}`)
            : `${action.says.split(':')[0]} needs ${action.needs === 'room' ? 'a room outline' : 'an open plan'} first.`,
        );
      }
    }
    return {
      ok: done.length > 0,
      summary: done.length ? done.join(' ') : 'Nothing could run yet.',
      next: blocked,
    };
  },
};

let registered: DrawAssistant | null = null;
const listeners = new Set<() => void>();

/** Install an assistant. Returns a function that removes it again. */
export function registerDrawAssistant(assistant: DrawAssistant): () => void {
  registered = assistant;
  listeners.forEach((fn) => fn());
  return () => {
    if (registered === assistant) {
      registered = null;
      listeners.forEach((fn) => fn());
    }
  };
}

export function activeDrawAssistant(): DrawAssistant {
  return registered ?? BUILT_IN_ASSISTANT;
}

export function subscribeDrawAssistant(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

declare global {
  interface Window {
    groundplanDrawAssist?: {
      version: 1;
      register: typeof registerDrawAssistant;
      active: typeof activeDrawAssistant;
    };
  }
}

if (typeof window !== 'undefined') {
  window.groundplanDrawAssist = {
    version: 1,
    register: registerDrawAssistant,
    active: activeDrawAssistant,
  };
}
