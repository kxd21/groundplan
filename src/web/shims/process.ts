/**
 * The few `process` fields the desktop code reads, for the browser build.
 *
 * Imported first by the web entry so it exists before any module that touches
 * `process` at load time. `linux` keeps the menus and shortcuts on the
 * Ctrl-key layout, which matches what a browser on any machine expects.
 */
import { Buffer } from 'buffer';

type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Set<Listener>>();

const webProcess = {
  platform: 'linux',
  arch: 'x64',
  env: { GROUNDPLAN_WEB: '1' } as Record<string, string | undefined>,
  argv: ['groundplan'],
  // Libraries bundled for the browser (readable-stream, process-nextick-args)
  // read these two at load time; without `version` they throw on `.slice`.
  version: 'v22.0.0',
  browser: true,
  versions: { node: '22.0.0', electron: 'web', chrome: 'web' } as Record<string, string>,
  resourcesPath: '/app/resources',
  execPath: '/app/Groundplan',
  pid: 1,
  cwd: () => '/',
  exit: () => undefined,
  nextTick: (fn: (...a: unknown[]) => void, ...args: unknown[]) => queueMicrotask(() => fn(...args)),
  on(event: string, fn: Listener) {
    let set = listeners.get(event);
    if (!set) listeners.set(event, (set = new Set()));
    set.add(fn);
    return webProcess;
  },
  off(event: string, fn: Listener) {
    listeners.get(event)?.delete(fn);
    return webProcess;
  },
  emitWarning: (warning: unknown) => console.warn(warning),
  stdout: { write: (s: string) => (console.log(s), true) },
  stderr: { write: (s: string) => (console.error(s), true) },
};

const g = globalThis as unknown as { process?: unknown; Buffer?: unknown; global?: unknown };
g.process = webProcess;
g.Buffer = Buffer;
g.global = globalThis;

export default webProcess;
