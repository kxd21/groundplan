/**
 * What the VenueDraft Loupedeck profile puts on each control (Loupedeck Live
 * and CT): touch pages, knobs and round buttons. Shared by the profile writer
 * (src/main/loupedeck.ts), the Settings preview and AI assistants.
 *
 * No Electron, Node or DOM imports.
 */

import { CONTROL_SURFACE_ACTIONS } from './control-surface.js';

/**
 * The layout. Touch keys, 4 × 3, read like the Stream Deck XL rows:
 *   New plan   Open plan   Save          Export
 *   Hand       Select      Place gear    Quick calc
 *   Rotate L   Rotate      Undo          Redo
 * Knobs: 1 turns Undo / Redo, 2 rotates, presses zoom to fit, search, new asset…
 * Round buttons along the bottom: the starter set.
 */
export const LOUPEDECK_TOUCH_KEYS = [
  'new-plan', 'open-plan', 'save', 'export',
  'hand', 'select', 'place-gear', 'calculator',
  'rotate-left', 'rotate', 'undo', 'redo',
] as const;
/**
 * More touch pages, one per thing you do in VenueDraft. Swipe the Live's
 * screen left or right to reach them (Loupedeck can't be switched by the app
 * the way Stream Deck is, so these are a swipe away rather than automatic).
 */
export const LOUPEDECK_PAGES: ReadonlyArray<{ title: string; keys: readonly string[] }> = [
  { title: 'Main', keys: LOUPEDECK_TOUCH_KEYS },
  {
    title: 'Item',
    keys: [
      'rotate-left-15', 'rotate-15', 'to-front', 'to-back',
      'duplicate', 'nudge-up', 'flip-h', 'flip-v',
      'nudge-left', 'nudge-down', 'nudge-right', 'deselect',
    ],
  },
  {
    title: 'Wall',
    keys: [
      'wall-prev', 'wall-next', 'wall-out', 'wall-in',
      'wall-push', 'wall-length', 'wall-curve', 'edit-room',
      'undo', 'redo', 'select', 'deselect',
    ],
  },
  {
    title: 'View',
    keys: [
      'zoom-out', 'zoom-in', 'fit', 'hand',
      'view-left', 'view-right', 'view-north', 'view-3d',
      'view-top', 'grid', 'snap', 'select',
    ],
  },
  {
    title: 'Numbers',
    keys: [
      'num-7', 'num-8', 'num-9', 'num-backspace',
      'num-4', 'num-5', 'num-6', 'num-dot',
      'num-1', 'num-2', 'num-3', 'num-0',
    ],
  },
];
export const LOUPEDECK_KNOBS: ReadonlyArray<{ press: string | null; turn: [string, string, string] | null }> = [
  { press: 'fit', turn: ['undo-redo', 'undo', 'redo'] },
  { press: 'palette', turn: ['rotate-turn', 'rotate-left', 'rotate'] },
  { press: 'new-asset', turn: null },
  { press: 'export-dxf', turn: null },
  // Enter for the Numbers page (the 12 touch keys hold 0-9, the point and delete).
  { press: 'num-enter', turn: null },
  { press: 'fit', turn: ['zoom-turn', 'zoom-out', 'zoom-in'] },
];
export const LOUPEDECK_ROUND_BUTTONS = [
  'new-plan', 'hand', 'rotate', 'export', 'new-asset', 'calculator', 'undo', 'redo',
] as const;

/** Names for the knobs that turn: Loupedeck lists them, and draws them beside the knob. */
export const LOUPEDECK_KNOB_TITLES: Record<string, string> = {
  'undo-redo': 'Undo\nRedo',
  'rotate-turn': 'Rotate',
  'zoom-turn': 'Zoom',
};

const titleOf = (key: string | null) =>
  key ? (CONTROL_SURFACE_ACTIONS.find((action) => action.key === key)?.title ?? LOUPEDECK_KNOB_TITLES[key] ?? key).replace('\n', ' ') : null;

/** The layout in words: for AI assistants (control_surfaces "loupedeck-layout"). */
export function loupedeckLayout() {
  return {
    pages: LOUPEDECK_PAGES.map((page) => ({
      name: page.title,
      keys: page.keys.map((key) => ({ key, title: titleOf(key) })),
    })),
    knobs: LOUPEDECK_KNOBS.map((knob, index) => ({
      knob: index + 1,
      side: index < 3 ? 'left' : 'right',
      press: knob.press ? { key: knob.press, title: titleOf(knob.press) } : null,
      turn: knob.turn ? { name: titleOf(knob.turn[0]), left: titleOf(knob.turn[1]), right: titleOf(knob.turn[2]) } : null,
    })),
    roundButtons: LOUPEDECK_ROUND_BUTTONS.map((key, index) => ({ button: index + 1, key, title: titleOf(key) })),
    note: 'Touch keys are 4 across, 3 down. Swipe the touch screen for the other pages. Knob 5 press is Enter on the Numbers page.',
  };
}
