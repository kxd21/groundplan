/**
 * Everything Settings can find.
 *
 * Each entry is one setting (or one block of controls) on the Settings page.
 * The page marks the element with `data-setting-id="<id>"`, the search box
 * matches against the label, the explanation and the extra words, and picking
 * a result scrolls to that element and highlights it.
 *
 * The explanation (`hint`) is also what the ⓘ next to the setting shows, so
 * the text lives in one place. tools/settings-search-test.ts fails when an id
 * here has no element on the page, so add the entry with the control.
 */

export type SettingsPageId =
  | 'canvas'
  | 'colours'
  | 'mouse'
  | 'snap'
  | 'selection'
  | 'print'
  | 'cad'
  | 'appearance'
  | 'panels'
  | 'draw'
  | 'gear'
  | 'ai'
  | 'controls'
  | 'app-updates'
  | 'catalog-updates';

export interface SettingsPage {
  id: SettingsPageId;
  level: 'plan' | 'app';
  label: string;
  /** What the section is for, shown behind its ⓘ. */
  hint: string;
  terms?: string;
}

/** The sections down the left of Settings, in order. */
export const SETTINGS_PAGES: SettingsPage[] = [
  { id: 'canvas', level: 'plan', label: 'Canvas and units', hint: 'How every plan looks and reads when it opens.', terms: 'sheet grid units' },
  {
    id: 'colours',
    level: 'plan',
    label: 'Default colors',
    hint: 'The color new items are drawn in; items already in a plan keep theirs.',
    terms: 'color colour',
  },
  { id: 'mouse', level: 'plan', label: 'Mouse and trackpad', hint: 'Map the mouse wheel or trackpad swipe on the plan.', terms: 'scroll wheel trackpad mouse' },
  { id: 'snap', level: 'plan', label: 'Snap and nudge', hint: 'Precision while drawing and dragging, and how far the arrow keys move things.', terms: 'snap nudge arrow' },
  { id: 'selection', level: 'plan', label: 'Selection and markers', hint: 'What happens when you select, the markers drawn on the plan, and edit safety.', terms: 'select markers delete' },
  { id: 'print', level: 'plan', label: 'Print', hint: 'Starting values for Print to PDF.', terms: 'print pdf' },
  { id: 'cad', level: 'plan', label: 'CAD export', hint: 'What goes with a DXF export.', terms: 'dxf cad export' },
  { id: 'appearance', level: 'app', label: 'Appearance', hint: 'Theme, information density and help cues.', terms: 'theme look' },
  { id: 'panels', level: 'app', label: 'Side panels', hint: 'Which panels are open beside the plan.', terms: 'panel side rail' },
  { id: 'draw', level: 'app', label: 'Draw toolbar', hint: 'Where the Draw panel sits and how large it is.', terms: 'dock toolbar tools' },
  { id: 'gear', level: 'app', label: 'Gear and inventory', hint: 'How imported gear becomes reusable plan items.', terms: 'gear inventory assets equipment' },
  { id: 'ai', level: 'app', label: 'AI assistants', hint: 'Let the AI you already use draw for you, with nothing leaving this computer.', terms: 'ai claude chatgpt mcp' },
  {
    id: 'controls',
    level: 'app',
    label: 'Stream Deck and Loupedeck',
    hint: 'Put VenueDraft commands on hardware buttons.',
    terms: 'stream deck loupedeck buttons hardware profile elgato',
  },
  { id: 'app-updates', level: 'app', label: 'App updates', hint: 'New versions of VenueDraft itself.', terms: 'update version app' },
  { id: 'catalog-updates', level: 'app', label: 'Catalog updates', hint: 'New items in the gear catalog.', terms: 'update catalog gear library equipment' },
];

export interface SettingsEntry {
  id: string;
  page: SettingsPageId;
  label: string;
  hint: string;
  /** Other words people search with: synonyms, Room Viewer names, US/UK spellings. */
  terms?: string;
}

export const SETTINGS_ENTRIES: SettingsEntry[] = [
  // Plan → Canvas and units
  { id: 'units', page: 'canvas', label: 'Measurement system', hint: 'Feet and inches read 12′ 6″, the US venue standard. Metric reads 3.81 m.', terms: 'units metric imperial feet inches meters metres centimeters centimetres' },
  { id: 'sheet', page: 'canvas', label: 'Default sheet', hint: 'The color of the drawing sheet behind a plan: match the interface, always white paper, or always dark.', terms: 'background paper white black dark canvas color colour gray grey' },
  { id: 'show-grid', page: 'canvas', label: 'Show grid', hint: 'Display the drafting grid when a plan opens.', terms: 'grid lines' },
  { id: 'auto-fit', page: 'canvas', label: 'Zoom to fit on open', hint: 'Frame the room automatically after loading.', terms: 'zoom fit frame open' },

  // Plan → Default colors
  { id: 'color-measurements', page: 'colours', label: 'Measurements color', hint: 'Dimension lines, saved measurements and their lengths.', terms: 'dimension measure red arrow' },
  { id: 'color-screens', page: 'colours', label: 'Projection screens color', hint: 'Screens placed from the gear list.', terms: 'screen yellow projection' },
  { id: 'color-text', page: 'colours', label: 'Text color', hint: 'New text labels.', terms: 'label annotation' },
  { id: 'color-lines', page: 'colours', label: 'Lines and shapes color', hint: 'Lines, rectangles and ellipses you draw.', terms: 'rectangle ellipse shape line' },
  { id: 'color-drape', page: 'colours', label: 'Drape and scenic color', hint: 'Drape, pipe and scenic placed from the gear list.', terms: 'pipe drape scenic' },

  // Plan → Mouse and trackpad
  {
    id: 'wheel-primary',
    page: 'mouse',
    label: 'Scroll does',
    hint: 'Pan moves the plan with a two-finger scroll; pinch or ⌘/Ctrl + wheel zooms. Zoom makes the wheel zoom at the pointer, like CAD apps; hold Alt while scrolling to pan. Shift always pans sideways.',
    terms: 'scroll wheel mouse trackpad pan zoom',
  },
  { id: 'wheel-invert', page: 'mouse', label: 'Invert zoom direction', hint: 'Scroll up zooms out. Pinch and Ctrl/⌘ + wheel still zoom.', terms: 'reverse natural scroll zoom' },

  // Plan → Snap and nudge / Selection and markers
  { id: 'grid-snap', page: 'snap', label: 'Grid snap', hint: 'The step that drawing and dragging snap to. Off draws freely.', terms: 'snap grid step increment' },
  { id: 'nudge', page: 'snap', label: 'Arrow-key nudge', hint: 'How far one arrow-key press moves the selection.', terms: 'arrow keys move nudge keyboard' },
  { id: 'fine-nudge', page: 'snap', label: 'Shift + arrow nudge', hint: 'How far Shift + arrow moves the selection, for fine positioning.', terms: 'fine small arrow shift nudge' },
  { id: 'bulk-delete', page: 'selection', label: 'Warn before bulk delete', hint: 'Ask before deleting this many items or more at once. 0 turns the warning off.', terms: 'delete warning confirm safety' },
  { id: 'object-snap', page: 'snap', label: 'Snap to nearby objects', hint: 'Align centers and edges while dragging.', terms: 'smart guides align object snap centres' },
  { id: 'open-properties', page: 'selection', label: 'Open Properties on selection', hint: 'Bring the inspector to the selected item.', terms: 'inspector properties select' },
  { id: 'stack-markers', page: 'selection', label: 'Stack markers', hint: 'Hover card and numbered height tags for stacked items.', terms: 'stack height layers peek pieces' },
  { id: 'sightlines', page: 'selection', label: 'Sightline grades on seats', hint: 'Color every chair by its view of the screen. Off by default; very busy on large plans.', terms: 'sightline seats chairs view screen' },

  // Plan → Print / CAD export
  { id: 'print-scale', page: 'print', label: 'Print scale', hint: 'The drawing scale Print to PDF starts with.', terms: 'print pdf scale 1/8' },
  { id: 'print-paper', page: 'print', label: 'Paper size', hint: 'The paper Print to PDF starts with.', terms: 'print pdf paper letter tabloid a4 a3 legal' },
  { id: 'print-orientation', page: 'print', label: 'Orientation', hint: 'Landscape or portrait for Print to PDF.', terms: 'print landscape portrait' },
  { id: 'print-subtitle', page: 'print', label: 'Default title-block job line', hint: 'The company, client or project line printed in the title block.', terms: 'title block company client job subtitle print' },
  { id: 'dxf-schedule', page: 'cad', label: 'Write item schedule', hint: 'Export a schedule beside the DXF.', terms: 'dxf cad schedule export' },
  { id: 'dxf-visible', page: 'cad', label: 'Visible layers only', hint: 'Leave hidden plan layers out of CAD exports.', terms: 'dxf cad layers hidden export' },

  // App → Appearance
  { id: 'theme', page: 'appearance', label: 'Interface theme', hint: 'Follow your computer, or always light or dark.', terms: 'theme dark light mode appearance' },
  { id: 'ui-scale', page: 'appearance', label: 'Interface size', hint: 'How big text and buttons are. Auto fits this display.', terms: 'zoom scale text size font size bigger smaller larger display ui size magnify' },
  { id: 'density', page: 'appearance', label: 'Panel density', hint: 'Comfortable has roomier rows that are easier to hit. Compact fits more on screen.', terms: 'compact comfortable spacing size' },
  { id: 'tooltips', page: 'appearance', label: 'Show tool names on hover', hint: 'Display toolbar and control explanations.', terms: 'tooltips hover help tips' },

  // App → Side panels / Draw toolbar
  { id: 'panel-assets', page: 'panels', label: 'Add gear panel', hint: 'Your gear, lists and pull sheet.', terms: 'assets gear library inventory rail side panel' },
  { id: 'panel-properties', page: 'panels', label: 'Properties panel', hint: 'Properties, Layers and Room.', terms: 'inspector properties layers room side panel' },
  { id: 'panel-draw', page: 'panels', label: 'Draw panel', hint: 'Every drawing tool with its shortcut key.', terms: 'tools toolbar draw side panel' },
  { id: 'dock-side', page: 'draw', label: 'Draw panel position', hint: 'Docked on the left or right edge, or a floating panel you can drag anywhere. Tool order and hidden tools are on the gear button in the Draw panel.', terms: 'dock left right floating toolbar position' },
  { id: 'dock-size', page: 'draw', label: 'Toolbar size', hint: 'Standard or compact Draw panel.', terms: 'toolbar compact size draw' },

  // App → Gear and inventory
  { id: 'absorb-gear', page: 'gear', label: 'Add imported gear to inventory', hint: 'New items in a gear list you open join this computer’s inventory.', terms: 'absorb inventory import gear list' },
  { id: 'match-shapes', page: 'gear', label: 'Auto-match drawn shapes', hint: 'Give unshaped items the closest known symbol.', terms: 'symbol shape match' },

  // App → AI assistants
  { id: 'ai-assistants', page: 'ai', label: 'Set up your AI assistant', hint: 'Connect Claude, ChatGPT or another assistant so it can draw in VenueDraft.', terms: 'ai claude chatgpt codex cursor mcp assistant agent' },

  // App → Stream Deck and Loupedeck
  { id: 'control-surfaces', page: 'controls', label: 'Hardware button panels', hint: 'Stream Deck, Loupedeck and other button panels that run VenueDraft commands.', terms: 'stream deck loupedeck elgato buttons profile plugin hardware shortcuts' },
  { id: 'stream-deck', page: 'controls', label: 'Elgato Stream Deck', hint: 'Install the VenueDraft plugin and profiles into the Stream Deck app, or show the plugin file.', terms: 'stream deck elgato plugin install buttons xl mini' },
  { id: 'loupedeck', page: 'controls', label: 'Loupedeck Live and CT', hint: 'See every key and knob, then save the profile and import it in the Loupedeck app.', terms: 'loupedeck live ct logi profile import icons keys knobs preview' },
  { id: 'deck-profiles', page: 'controls', label: 'Download deck profiles', hint: 'VenueDraft keeps your deck profiles up to date. If a deck loses its profile, download them all here and import the one for your deck again.', terms: 'download reimport re-import reinstall restore profiles stream deck loupedeck backup' },
  { id: 'button-links', page: 'controls', label: 'Other button panels', hint: 'Copy a groundplan:// link for any other button panel (Logi Options+, Razer, X-keys, Companion).', terms: 'link url companion xkeys razer logi options copy buttons hardware shortcuts' },

  // App → Updates
  { id: 'catalog-policy', page: 'catalog-updates', label: 'Catalog updates', hint: 'Whether new items in the gear catalog install by themselves, ask first, or wait for you.', terms: 'catalog gear library download update equipment' },
  { id: 'catalog-limit', page: 'catalog-updates', label: 'Small update limit', hint: 'With “Install small updates”, catalog updates up to this size install by themselves.', terms: 'catalog size mb update' },
  { id: 'catalog-interval', page: 'catalog-updates', label: 'Check interval', hint: 'How often to look for catalog updates.', terms: 'hours catalog check update' },
  { id: 'check-on-launch', page: 'app-updates', label: 'Check at launch', hint: 'Look for a new VenueDraft build shortly after startup. Check now looks straight away.', terms: 'app version update launch check now' },
  { id: 'revert-update', page: 'app-updates', label: 'Go back to the previous version', hint: 'Reinstall the build this copy updated from. Plans, gear lists and inventory are not touched.', terms: 'rollback revert downgrade previous version' },
];

export const settingsPage = (id: SettingsPageId): SettingsPage =>
  SETTINGS_PAGES.find((page) => page.id === id) ?? SETTINGS_PAGES[0];

export const settingsEntry = (id: string): SettingsEntry | undefined =>
  SETTINGS_ENTRIES.find((entry) => entry.id === id);

/** The ⓘ text for a setting. */
export const settingHint = (id: string): string => settingsEntry(id)?.hint ?? '';

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/colour/g, 'color')
    .replace(/metre/g, 'meter')
    .replace(/centre/g, 'center')
    .replace(/grey/g, 'gray')
    .replace(/behaviour/g, 'behavior')
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();

const words = (text: string) => fold(text).split(' ').filter(Boolean);

export interface SettingsSearchResult {
  entry: SettingsEntry;
  page: SettingsPage;
  score: number;
}

/**
 * Settings matching a search, best first.
 *
 * Every word typed must match the start of a word somewhere in the entry
 * (label, its group, the explanation or the extra terms). Hits in the label
 * rank above hits in the group, which rank above hits in the explanation.
 */
export function searchSettings(query: string, limit = 12): SettingsSearchResult[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  const results: SettingsSearchResult[] = [];
  SETTINGS_ENTRIES.forEach((entry, order) => {
    const page = settingsPage(entry.page);
    const fields: Array<[string[], number]> = [
      [words(entry.label), 10],
      [words(`${page.label} ${page.terms ?? ''}`), 4],
      [words(entry.terms ?? ''), 5],
      [words(entry.hint), 2],
    ];
    const label = fold(entry.label);
    let score = 0;
    for (const word of typed) {
      let best = 0;
      for (const [list, weight] of fields) {
        for (const candidate of list) {
          if (candidate === word) best = Math.max(best, weight * 1.5);
          else if (candidate.startsWith(word)) best = Math.max(best, weight);
        }
      }
      if (best === 0) return;
      score += best;
    }
    const phrase = typed.join(' ');
    if (label === phrase) score += 40;
    else if (label.startsWith(phrase)) score += 20;
    else if (label.includes(phrase)) score += 8;
    // Earlier entries win ties, so results read in page order.
    results.push({ entry, page, score: score - order / 1000 });
  });
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
