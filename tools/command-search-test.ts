import { COMMAND_CATALOG as COMMANDS, filterCommands, formatShortcut } from '../src/renderer/src/commands.js';

const ctx = { hasDoc: true, editable: true, workspace: 'plan', welcome: false, shellMode: 'none' } as const;
let failed = 0;
const first = (q: string) => filterCommands(COMMANDS, ctx, q)[0]?.title ?? '(none)';
const check = (name: string, got: string, want: string | RegExp) => {
  const ok = typeof want === 'string' ? got === want : want.test(got);
  if (!ok) failed++;
  console.log(`${ok ? 'ok ' : 'FAIL'} ${name} — ${got}`);
};
check('"rect" finds the Rectangle tool first', first('rect'), /Rectangle/);
check('"dark" finds Settings', first('dark'), 'Settings');
check('"theme" finds Settings', first('theme'), 'Settings');
check('"undo" finds Undo', first('undo'), 'Undo');
check('"rotate" finds a rotate command', first('rotate'), /Rotate|Turn/);
check('Windows writes ⇧⌘O as Ctrl+Shift+O', formatShortcut('⇧⌘O', 'win32'), 'Ctrl+Shift+O');
check('Windows writes ⌥[ as Alt+[', formatShortcut('⌥[', 'win32'), 'Alt+[');
check('Mac keeps glyphs', formatShortcut('⇧⌘O', 'darwin'), '⇧⌘O');
check('plain keys stay plain', formatShortcut('R', 'win32'), 'R');
console.log(failed ? `${failed} failed` : 'all command search checks passed');
process.exit(failed ? 1 : 0);
