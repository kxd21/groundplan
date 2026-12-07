/**
 * Stand-in for `node:http`, `node:https` and `node:child_process`.
 *
 * Only the desktop updater and the USB installer use them, and neither applies
 * to the browser build, so every call fails the way an offline machine would.
 */
type Handler = (...args: unknown[]) => void;

function failingRequest(): unknown {
  const handlers = new Map<string, Handler[]>();
  const request = {
    on(event: string, fn: Handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn]);
      return request;
    },
    once(event: string, fn: Handler) {
      return request.on(event, fn);
    },
    setTimeout() {
      return request;
    },
    write() {
      return true;
    },
    end() {
      queueMicrotask(() => {
        for (const fn of handlers.get('error') ?? []) {
          fn(new Error('updates are not available in the browser version of Groundplan'));
        }
      });
      return request;
    },
    destroy() {
      return request;
    },
    abort() {
      return request;
    },
  };
  return request;
}

export function request(): unknown {
  return failingRequest();
}

export function get(): unknown {
  return (failingRequest() as { end: () => unknown }).end();
}

const refuse = (): never => {
  throw new Error('running programs is not available in the browser version of Groundplan');
};
export const spawn = refuse;
export const execFile = refuse;
export const exec = refuse;
export const execFileSync = refuse;
export const spawnSync = refuse;

export class Agent {}

export default { request, get, spawn, execFile, exec, execFileSync, spawnSync, Agent };
