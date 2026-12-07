/** `import process from 'process'` for libraries that ask for it; see process.ts. */
import './process.js';

const proc = (globalThis as unknown as { process: Record<string, unknown> }).process;
export default proc;
export const env = proc.env;
export const platform = proc.platform;
export const nextTick = proc.nextTick;
export const cwd = proc.cwd;
