/**
 * Every renderer stylesheet must parse on its own.
 *
 * A merge once dropped a single closing brace in styles.css. Browsers do not
 * fail on that: they quietly fold every later rule into the unclosed one, so
 * the light-theme fixes and the gear tiles' sizing all vanished from 1.3.6
 * while typecheck, tests and the UI gate stayed green.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// postcss ships with Vite, which already parses these same files for the build.
import postcss from 'postcss';

const dir = 'src/renderer/src';
let failed = 0;
for (const name of readdirSync(dir).filter((f) => f.endsWith('.css')).sort()) {
  const css = readFileSync(join(dir, name), 'utf8');
  try {
    postcss.parse(css, { from: name });
    console.log(`  pass  ${name} parses`);
  } catch (error) {
    failed++;
    const e = error as { reason?: string; line?: number };
    console.log(`  FAIL  ${name}: ${e.reason ?? String(error)} at line ${e.line ?? '?'}`);
  }
}
console.log(failed ? `\n${failed} stylesheet(s) failed to parse` : '\nall stylesheets parse');
process.exit(failed ? 1 : 0);
