/**
 * Settings search: every indexed setting is on the page, and common words
 * land on the setting people mean.
 */
import { readFileSync } from 'node:fs';
import { SETTINGS_ENTRIES, SETTINGS_PAGES, searchSettings } from '../src/renderer/src/settings-index.js';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const read = (file: string) => readFileSync(new URL(`../src/renderer/src/${file}`, import.meta.url), 'utf8');
// Sections that render another component count that component's markup too.
const page = read('SettingsDialog.tsx') + read('ControlSurfaceSettings.tsx');

const ids = new Set<string>();
for (const entry of SETTINGS_ENTRIES) {
  check(`id ${entry.id} is unique`, !ids.has(entry.id));
  ids.add(entry.id);
  const onPage =
    page.includes(`data-setting-id="${entry.id}"`) ||
    page.includes(`<Check id="${entry.id}"`) ||
    // Colour rows build their id from the row key.
    (entry.id.startsWith('color-') && page.includes('const settingId = `color-${row.key}`'));
  check(`${entry.id} has an element on the Settings page`, onPage);
  check(`${entry.id} has an explanation for its ⓘ`, entry.hint.trim().length > 0);
}

for (const section of SETTINGS_PAGES) {
  check(`section ${section.id} is drawn`, page.includes(`case '${section.id}':`));
  check(
    `section ${section.id} holds at least one setting`,
    SETTINGS_ENTRIES.some((entry) => entry.page === section.id),
  );
}

const first = (query: string) => searchSettings(query)[0]?.entry.id ?? '(none)';
const expect = (query: string, id: string) => check(`"${query}" finds ${id}`, first(query) === id, first(query));

expect('metric', 'units');
expect('units', 'units');
expect('grid snap', 'grid-snap');
{
  const top = searchSettings('snap').slice(0, 2).map((r) => r.entry.id).sort().join(',');
  check('"snap" finds both snap settings first', top === 'grid-snap,object-snap', top);
}
expect('nudge', 'nudge');
expect('shift arrow', 'fine-nudge');
expect('dark mode', 'theme');
expect('theme', 'theme');
expect('scroll', 'wheel-primary');
expect('invert', 'wheel-invert');
expect('stream deck', 'stream-deck');
expect('loupedeck', 'loupedeck');
expect('download profiles', 'deck-profiles');
expect('reimport', 'deck-profiles');
expect('companion', 'button-links');
expect('paper', 'print-paper');
expect('dxf', 'dxf-schedule');
expect('measurement colour', 'color-measurements');
expect('measurement color', 'color-measurements');
expect('centres', 'object-snap');
expect('metres', 'units');
expect('screen color', 'color-screens');
expect('tooltips', 'tooltips');
expect('interface size', 'ui-scale');
expect('text size', 'ui-scale');
expect('bigger', 'ui-scale');
expect('font size', 'ui-scale');
expect('claude', 'ai-assistants');
expect('rollback', 'revert-update');
expect('catalog', 'catalog-policy');
expect('dock', 'dock-side');
expect('sightline', 'sightlines');
expect('delete', 'bulk-delete');
check('nonsense finds nothing', searchSettings('zzqx').length === 0);
check('empty search finds nothing', searchSettings('   ').length === 0);

console.log(failed ? `${failed} failed` : 'all settings search checks passed');
process.exit(failed ? 1 : 0);
