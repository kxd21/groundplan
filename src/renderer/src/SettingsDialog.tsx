import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import {
  IconClose,
  IconDrawLine,
  IconExport,
  IconGrid,
  IconMagnet,
  IconMoon,
  IconPointer,
  IconPrint,
  IconSearch,
  IconSidebarLeft,
  IconStageDeck,
  IconStar,
  IconSun,
} from './icons.js';
import { SnappySlider } from './SnappySlider.js';
import { AiAssistantSettings } from './AiAssistantSettings.js';
import { ControlSurfaceSettings } from './ControlSurfaceSettings.js';
import { Select } from './ui/Select.js';
import {
  SETTINGS_PAGES,
  searchSettings,
  settingHint,
  settingsEntry,
  settingsPage,
  type SettingsPageId,
} from './settings-index.js';

const api = window.groundplan;
const FOOT = 120;

interface Settings {
  print: { scale: string; paper: string; landscape: boolean; subtitle: string };
  dxf: { includeSchedule: boolean; visibleLayersOnly: boolean };
  drawing: {
    units: 'imperial' | 'metric';
    snapStep: number;
    objectSnap: boolean;
    showGrid: boolean;
    paperSheet: boolean;
    sheet?: 'match' | 'paper' | 'dark';
    autoFitOnOpen: boolean;
    openPropertiesOnSelect: boolean;
    showStackPeek: boolean;
    showSightlineMarkers: boolean;
    nudgeStep: number;
    fineNudgeStep: number;
    bulkDeleteWarning: number;
    wheelPrimary: 'pan' | 'zoom';
    wheelInvertZoom: boolean;
  };
  catalog: {
    policy: 'automatic' | 'automatic-small' | 'notify' | 'manual';
    smallUpdateLimitMb: number;
    checkIntervalHours: number;
  };
  app: { checkOnLaunch: boolean };
  inventory: { autoAbsorbGear: boolean; autoMatchShapes: boolean };
  colors?: DefaultColors;
  assistants?: { allowLocalAgents: boolean };
}

/** `#rrggbb`, or `auto` to keep the plan's or the symbol's own colour. */
interface DefaultColors {
  measurements: string;
  screens: string;
  text: string;
  lines: string;
  drape: string;
}

const COLOR_DEFAULTS: DefaultColors = {
  measurements: '#ff0000',
  screens: '#ffcc00',
  text: 'auto',
  lines: '#000000',
  drape: 'auto',
};

/** The rows of Settings → Default colors, in the order they are listed. */
const COLOR_ROWS: Array<{ key: keyof DefaultColors; label: string; auto?: string }> = [
  { key: 'measurements', label: 'Measurements' },
  { key: 'screens', label: 'Projection screens' },
  { key: 'text', label: 'Text', auto: 'Match the plan' },
  { key: 'lines', label: 'Lines and shapes' },
  { key: 'drape', label: 'Drape and scenic', auto: "Symbol's own" },
];

export interface SettingsAppPreferences {
  appearance: 'light' | 'dark' | 'system';
  density: 'comfortable' | 'compact';
  showTooltips: boolean;
  railOpen: boolean;
  inspectorOpen: boolean;
  toolDockOpen: boolean;
  toolDockCompact: boolean;
  toolDockSide: 'left' | 'right' | 'floating';
  /** Interface size: 'auto' fits the display; a number is a fixed percentage. */
  uiScale: 'auto' | 90 | 100 | 110 | 125 | 140;
}

const SCALES = [
  ['1/16', '1/16" = 1\'-0"'],
  ['3/32', '3/32" = 1\'-0"'],
  ['1/8', '1/8" = 1\'-0"'],
  ['3/16', '3/16" = 1\'-0"'],
  ['1/4', '1/4" = 1\'-0"'],
  ['fit', 'Fit to page'],
] as const;

const PAPERS = ['Letter', 'Legal', 'Tabloid', 'A4', 'A3'] as const;

const SNAP_STEPS = [
  [0, 'Off'],
  [10, '1 inch'],
  [30, '3 inches'],
  [60, '6 inches'],
  [FOOT, '1 foot'],
  [FOOT * 5, '5 feet'],
] as const;

const PLAN_DEFAULTS: Pick<Settings, 'print' | 'dxf' | 'drawing' | 'colors'> = {
  colors: COLOR_DEFAULTS,
  print: { scale: '1/8', paper: 'Tabloid', landscape: true, subtitle: '' },
  dxf: { includeSchedule: true, visibleLayersOnly: true },
  drawing: {
    units: 'imperial',
    snapStep: 10,
    objectSnap: true,
    showGrid: true,
    paperSheet: true,
    sheet: 'match',
    autoFitOnOpen: true,
    openPropertiesOnSelect: true,
    showStackPeek: true,
    showSightlineMarkers: false,
    nudgeStep: 10,
    fineNudgeStep: 1,
    bulkDeleteWarning: 25,
    wheelPrimary: 'pan',
    wheelInvertZoom: false,
  },
};

const APP_DEFAULTS: SettingsAppPreferences = {
  appearance: 'system',
  density: 'comfortable',
  showTooltips: true,
  railOpen: true,
  inspectorOpen: true,
  toolDockOpen: true,
  toolDockCompact: false,
  toolDockSide: 'left',
  uiScale: 'auto',
};

interface Props {
  appPreferences: SettingsAppPreferences;
  /** The zoom in use now, and what Auto picks on this display. */
  uiZoom?: { zoom: number; auto: number };
  onAppPreferences: (patch: Partial<SettingsAppPreferences>) => void;
  onClose: () => void;
  onError: (message: string) => void;
  /** The section to open on. Canvas and units when absent. */
  initialSection?: SettingsPageId;
}

/**
 * The ⓘ beside a setting. Hover, focus or click shows the explanation, so the
 * page itself stays a short list of names and controls.
 */
function InfoTip({ text, label }: { text: string; label: string }) {
  const [at, setAt] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const pinned = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  if (!text) return null;

  const show = () => {
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    const width = 260;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, box.left + box.width / 2 - width / 2));
    const above = box.bottom + 120 > window.innerHeight;
    setAt({ left, top: above ? box.top - 8 : box.bottom + 8, above });
  };
  const hide = () => {
    if (!pinned.current) setAt(null);
  };

  return (
    <span className="settings-info" data-no-tooltip>
      <button
        ref={button}
        type="button"
        className="settings-info-button"
        aria-label={`About ${label}`}
        aria-describedby={at ? id : undefined}
        aria-expanded={at != null}
        onPointerEnter={show}
        onPointerLeave={hide}
        onFocus={show}
        onBlur={() => {
          pinned.current = false;
          setAt(null);
        }}
        onClick={(event) => {
          // Inside a checkbox label a click must not flip the box.
          event.preventDefault();
          event.stopPropagation();
          pinned.current = !pinned.current;
          if (pinned.current) show();
          else setAt(null);
        }}
      >
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="8" cy="5" r="0.95" fill="currentColor" />
          <path d="M8 7.3v4.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {at && (
        <span
          role="tooltip"
          id={id}
          className={`settings-info-bubble${at.above ? ' is-above' : ''}`}
          style={{ left: at.left, top: at.top }}
        >
          {text}
        </span>
      )}
    </span>
  );
}

/** A section title with its ⓘ. */
function CardTitle({ page, children }: { page: SettingsPageId; children?: ReactNode }) {
  const info = settingsPage(page);
  return (
    // The section heading above already shows the title and description, so
    // this only names the group for screen readers.
    <strong id={`settings-section-${page}`} className="sr-only">
      {children ?? info.label}
    </strong>
  );
}

/** The label above a dropdown or field, with its ⓘ. */
function FieldLabel({ id, htmlFor, children }: { id: string; htmlFor: string; children?: ReactNode }) {
  const entry = settingsEntry(id);
  return (
    <span className="settings-field-label">
      <label htmlFor={htmlFor}>{children ?? entry?.label}</label>
      <InfoTip text={settingHint(id)} label={entry?.label ?? id} />
    </span>
  );
}

/** A tick box row with its ⓘ. */
function Check({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const entry = settingsEntry(id);
  const text = label ?? entry?.label ?? id;
  return (
    <label className="setting-check settings-check-row" data-setting-id={id}>
      <span><strong>{text}</strong></span>
      <InfoTip text={settingHint(id)} label={text} />
      <input
        type="checkbox"
        role="switch"
        className="settings-switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** Small line icons for sections the shared icon set has nothing for. */
const lineIcon = (body: ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {body}
  </svg>
);

const SECTION_ICONS: Record<SettingsPageId, ReactNode> = {
  canvas: <IconGrid size={16} />,
  colours: lineIcon(
    <>
      <path d="M8 2a6 6 0 1 0 0 12c.9 0 1.3-.6 1.1-1.3-.3-.9.3-1.7 1.2-1.7H12a2 2 0 0 0 2-2C14 5 11.3 2 8 2z" />
      <circle cx="5.2" cy="7" r=".8" fill="currentColor" stroke="none" />
      <circle cx="7.6" cy="4.8" r=".8" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="5.8" r=".8" fill="currentColor" stroke="none" />
    </>,
  ),
  mouse: lineIcon(
    <>
      <rect x="4.5" y="1.8" width="7" height="12.4" rx="3.5" />
      <path d="M8 4.2v2.2" />
    </>,
  ),
  snap: <IconMagnet size={16} />,
  selection: <IconPointer size={16} />,
  print: <IconPrint size={16} />,
  cad: <IconExport size={16} />,
  appearance: lineIcon(
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 2.2a5.8 5.8 0 0 1 0 11.6z" fill="currentColor" />
    </>,
  ),
  panels: <IconSidebarLeft size={16} />,
  draw: <IconDrawLine size={16} />,
  gear: <IconStageDeck size={16} />,
  ai: <IconStar size={16} />,
  controls: lineIcon(
    <>
      <rect x="1.8" y="3" width="12.4" height="10" rx="2" />
      <path d="M5 6.3h.01M8 6.3h.01M11 6.3h.01M5 9.7h.01M8 9.7h.01M11 9.7h.01" strokeWidth="2" />
    </>,
  ),
  'app-updates': lineIcon(
    <>
      <path d="M13.2 8A5.2 5.2 0 1 1 11.6 4.3" />
      <path d="M13.4 2.6v2.9h-2.9" />
    </>,
  ),
  'catalog-updates': lineIcon(
    <>
      <path d="M2.5 4.8 8 2.2l5.5 2.6v6.4L8 13.8l-5.5-2.6z" />
      <path d="M2.5 4.8 8 7.4l5.5-2.6M8 7.4v6.4" />
    </>,
  ),
};

const PLAN_PAGES = SETTINGS_PAGES.filter((page) => page.level === 'plan');
const APP_PAGES = SETTINGS_PAGES.filter((page) => page.level === 'app');

/** Settings: sections down the left, a search that jumps to any setting. */
const themeIcon = (value: string) =>
  value === 'light' ? (
    <IconSun size={13} />
  ) : value === 'dark' ? (
    <IconMoon size={13} />
  ) : (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" />
    </svg>
  );

export function SettingsDialog({ appPreferences, uiZoom, onAppPreferences, onClose, onError, initialSection }: Props) {
  const [section, setSection] = useState<SettingsPageId>(initialSection ?? 'canvas');
  const [query, setQuery] = useState('');
  const [activeResult, setActiveResult] = useState(0);
  /** The setting the search just jumped to; it is scrolled to and highlighted. */
  const [found, setFound] = useState<{ id: string; at: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const queryRef = useRef('');
  queryRef.current = query;
  /*
   * Whether the last update can still be undone, and to what.
   *
   * Asked when the panel mounts rather than stored in settings: the answer
   * depends on the running version still matching what the note says was
   * installed, which only the main process can judge.
   */
  const [revert, setRevert] = useState<
    { available: false } | { available: true; from: string; to: string; at: string } | null
  >(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    let live = true;
    void api
      .revertInfo()
      .then((info) => {
        if (live) setRevert(info);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  // After a jump, bring the setting into view, highlight it and focus its control.
  useLayoutEffect(() => {
    if (!found) return;
    const panel = panelRef.current;
    const target = panel?.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(found.id)}"]`);
    if (!panel || !target) return;
    target.scrollIntoView({ block: 'center', behavior: 'auto' });
    target.classList.remove('settings-found');
    // Restart the highlight even when the same setting is picked twice.
    void target.offsetWidth;
    target.classList.add('settings-found');
    const timer = window.setTimeout(() => target.classList.remove('settings-found'), 2600);
    return () => {
      window.clearTimeout(timer);
      target.classList.remove('settings-found');
    };
  }, [found, section]);

  const results = searchSettings(query);

  const goTo = (id: string, focusControl: boolean) => {
    const entry = settingsEntry(id);
    if (!entry) return;
    setSection(entry.page);
    setFound({ id, at: Date.now() });
    if (focusControl) {
      window.requestAnimationFrame(() => {
        const control = panelRef.current?.querySelector<HTMLElement>(
          `[data-setting-id="${CSS.escape(id)}"] :is(input, button, select, [tabindex]):not(:disabled):not(.settings-info-button)`,
        );
        control?.focus({ preventScroll: true });
      });
    }
  };

  const openSection = (page: SettingsPageId) => {
    setSection(page);
    setFound(null);
    panelRef.current?.scrollTo({ top: 0 });
  };

  const saveSequence = useRef(0);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .settingsGet()
      .then((value) => live && setSettings(value as Settings))
      .catch(() => onError('Settings could not be loaded.'));
    return () => {
      live = false;
      if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    };
  }, [onError]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      // The first Escape clears a search; the next one closes Settings.
      if (queryRef.current) {
        setQuery('');
        searchRef.current?.focus();
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const settleSaveState = (state: 'saved' | 'error') => {
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    setSaveState(state);
    saveTimer.current = window.setTimeout(() => setSaveState('idle'), state === 'saved' ? 1400 : 3200);
  };

  /** Update UI immediately without waiting on IPC (slider drag). */
  const applyLocal = (change: Partial<Settings>) => {
    setSettings((current) => {
      if (!current) return current;
      const next = { ...current } as Settings;
      for (const key of Object.keys(change) as Array<keyof Settings>) {
        next[key] = { ...(current[key] as object), ...(change[key] as object) } as never;
      }
      return next;
    });
  };

  const patch = async (change: Partial<Settings>) => {
    if (!settings) return;
    applyLocal(change);
    const sequence = ++saveSequence.current;
    setSaveState('saving');
    try {
      const reply = await api.settingsPatch(change);
      if (sequence !== saveSequence.current) return;
      if (reply.ok) settleSaveState('saved');
      else {
        settleSaveState('error');
        onError('That setting could not be saved.');
      }
    } catch {
      if (sequence !== saveSequence.current) return;
      settleSaveState('error');
      onError('That setting could not be saved.');
    }
  };

  const patchApp = (change: Partial<SettingsAppPreferences>) => {
    onAppPreferences(change);
    settleSaveState('saved');
  };

  if (!settings) {
    return (
      <div className="sheet-backdrop" onClick={onClose}>
        <div className="sheet settings-sheet settings-sheet-expanded" onClick={(event) => event.stopPropagation()}>
          <p className="hint settings-loading">Loading settings…</p>
        </div>
      </div>
    );
  }

  const drawing = settings.drawing;
  const colors: DefaultColors = { ...COLOR_DEFAULTS, ...(settings.colors ?? {}) };
  const snapLabel = SNAP_STEPS.find(([value]) => value === drawing.snapStep)?.[1] ?? 'Custom';
  const page = settingsPage(section);
  const searching = query.trim().length > 0;

  const restorePlan = () => void patch(PLAN_DEFAULTS);
  const restoreApp = () => {
    patchApp(APP_DEFAULTS);
    void patch({
      app: { checkOnLaunch: true },
      catalog: { policy: 'notify', smallUpdateLimitMb: 5, checkIntervalHours: 12 },
      inventory: { autoAbsorbGear: false, autoMatchShapes: false },
    });
  };

  const navButton = (item: (typeof SETTINGS_PAGES)[number]) => (
    <button
      key={item.id}
      type="button"
      className={section === item.id ? 'active' : ''}
      aria-current={section === item.id ? 'page' : undefined}
      onClick={() => openSection(item.id)}
    >
      <span className="settings-tab-icon">{SECTION_ICONS[item.id]}</span>
      <span className="settings-tab-label">{item.label}</span>
    </button>
  );

  const sectionBody = (() => {
    switch (section) {
      case 'canvas':
        return (
          <>
            <div className="settings-health-strip" aria-label="Current plan settings summary">
              <span><small>Units</small><strong>{drawing.units === 'metric' ? 'Metric' : 'Imperial'}</strong></span>
              <span><small>Grid snap</small><strong>{snapLabel}</strong></span>
              <span><small>Scroll</small><strong>{drawing.wheelPrimary === 'zoom' ? 'Zoom' : 'Pan'}</strong></span>
              <span><small>Delete warning</small><strong>{drawing.bulkDeleteWarning ? `${drawing.bulkDeleteWarning}+ items` : 'Off'}</strong></span>
            </div>
            <section className="settings-card" aria-labelledby="settings-section-canvas">
              <CardTitle page="canvas" />
              <div className="settings-grid two">
                <div className="setting" data-setting-id="units">
                  <FieldLabel id="units" htmlFor="s-units" />
                  <Select
                    id="s-units"
                    value={drawing.units}
                    onChange={(event) => void patch({ drawing: { ...drawing, units: event.target.value === 'metric' ? 'metric' : 'imperial' } })}
                  >
                    <option value="imperial" data-description="Lengths read 12′ 6″, the US venue standard">Feet and inches</option>
                    <option value="metric" data-description="Lengths read 3.81 m">Meters and centimeters</option>
                  </Select>
                </div>
                <div className="setting" data-setting-id="sheet">
                  <FieldLabel id="sheet" htmlFor="s-sheet" />
                  <Select
                    id="s-sheet"
                    value={drawing.sheet ?? 'match'}
                    onChange={(event) => {
                      const sheet = event.target.value === 'paper' ? 'paper' : event.target.value === 'dark' ? 'dark' : 'match';
                      void patch({ drawing: { ...drawing, sheet, paperSheet: sheet === 'paper' } });
                    }}
                  >
                    <option value="match" data-description="White in light mode, black in dark mode">Match the interface (black in dark mode)</option>
                    <option value="paper" data-description="Always white, like the printed sheet">White paper</option>
                    <option value="dark" data-description="Always dark, easy on the eyes at night">Dark drafting sheet</option>
                  </Select>
                </div>
              </div>
              <div className="settings-check-grid">
                <Check id="show-grid" checked={drawing.showGrid} onChange={(on) => void patch({ drawing: { ...drawing, showGrid: on } })} />
                <Check id="auto-fit" checked={drawing.autoFitOnOpen} onChange={(on) => void patch({ drawing: { ...drawing, autoFitOnOpen: on } })} />
              </div>
            </section>
          </>
        );
      case 'colours':
        return (
          <section className="settings-card" aria-labelledby="settings-section-colours">
            <CardTitle page="colours" />
            <div className="default-colors">
              {COLOR_ROWS.map((row) => {
                const value = colors[row.key];
                const isAuto = value === 'auto';
                const changed = value !== COLOR_DEFAULTS[row.key];
                const inputId = `s-color-${row.key}`;
                const settingId = `color-${row.key}`;
                return (
                  <div className="default-color-row" key={row.key} data-setting-id={settingId}>
                    <span className="default-color-copy">
                      <FieldLabel id={settingId} htmlFor={inputId}><strong>{row.label}</strong></FieldLabel>
                    </span>
                    {row.auto ? (
                      <Select
                        aria-label={`${row.label} color source`}
                        value={isAuto ? 'auto' : 'custom'}
                        onChange={(event) =>
                          void patch({
                            colors: {
                              ...colors,
                              [row.key]: event.target.value === 'auto' ? 'auto' : isAuto ? '#000000' : value,
                            },
                          })
                        }
                      >
                        <option value="auto">{row.auto}</option>
                        <option value="custom">Pick a color</option>
                      </Select>
                    ) : (
                      <span />
                    )}
                    <input
                      id={inputId}
                      type="color"
                      className="default-color-swatch"
                      value={isAuto ? '#808080' : value}
                      disabled={isAuto}
                      aria-label={`${row.label} color`}
                      onChange={(event) => void patch({ colors: { ...colors, [row.key]: event.target.value } })}
                    />
                    <button
                      type="button"
                      className="default-color-reset"
                      disabled={!changed}
                      onClick={() => void patch({ colors: { ...colors, [row.key]: COLOR_DEFAULTS[row.key] } })}
                    >
                      Reset
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      case 'mouse':
        return (
          <section className="settings-card" aria-labelledby="settings-section-mouse">
            <CardTitle page="mouse" />
            <div className="settings-grid">
              <div className="setting" data-setting-id="wheel-primary">
                <FieldLabel id="wheel-primary" htmlFor="s-wheel-primary" />
                <Select
                  id="s-wheel-primary"
                  value={drawing.wheelPrimary === 'zoom' ? 'zoom' : 'pan'}
                  onChange={(event) =>
                    void patch({ drawing: { ...drawing, wheelPrimary: event.target.value === 'zoom' ? 'zoom' : 'pan' } })
                  }
                >
                  <option value="pan" data-description="Two-finger scroll moves the plan; pinch or ⌘ zooms">Pan the plan (trackpad default)</option>
                  <option value="zoom" data-description="The wheel zooms at the pointer, like CAD apps">Zoom in and out (CAD / mouse default)</option>
                </Select>
              </div>
            </div>
            <Check id="wheel-invert" checked={drawing.wheelInvertZoom === true} onChange={(on) => void patch({ drawing: { ...drawing, wheelInvertZoom: on } })} />
          </section>
        );
      case 'snap':
        return (
          <section className="settings-card" aria-labelledby="settings-section-snap">
            <CardTitle page="snap" />
            <div className="settings-slider-stack">
              <div data-setting-id="grid-snap" className="settings-slider-row">
                <SnappySlider
                  label="Grid snap"
                  values={SNAP_STEPS.map(([value]) => value)}
                  defaultValue={FOOT}
                  min={0}
                  max={FOOT * 5}
                  step={10}
                  compact
                  value={drawing.snapStep}
                  config={{
                    snappingThreshold: 8,
                    labelFormatter: (value) => SNAP_STEPS.find(([step]) => step === value)?.[1] ?? `${value}`,
                  }}
                  onChange={(next) => applyLocal({ drawing: { ...drawing, snapStep: next } })}
                  onChangeEnd={(next) => void patch({ drawing: { ...drawing, snapStep: next } })}
                />
                <InfoTip text={settingHint('grid-snap')} label="Grid snap" />
              </div>
              <div data-setting-id="nudge" className="settings-slider-row">
                <SnappySlider
                  label="Arrow-key nudge"
                  values={SNAP_STEPS.slice(1).map(([value]) => value)}
                  defaultValue={FOOT}
                  min={10}
                  max={FOOT * 5}
                  step={10}
                  compact
                  value={drawing.nudgeStep}
                  config={{
                    snappingThreshold: 8,
                    labelFormatter: (value) => SNAP_STEPS.find(([step]) => step === value)?.[1] ?? `${value}`,
                  }}
                  onChange={(next) => applyLocal({ drawing: { ...drawing, nudgeStep: next } })}
                  onChangeEnd={(next) => void patch({ drawing: { ...drawing, nudgeStep: next } })}
                />
                <InfoTip text={settingHint('nudge')} label="Arrow-key nudge" />
              </div>
              <div data-setting-id="fine-nudge" className="settings-slider-row">
                <SnappySlider
                  label="Shift + arrow nudge"
                  values={[1, 10, 30, 60, 120]}
                  defaultValue={1}
                  min={1}
                  max={FOOT}
                  step={1}
                  compact
                  value={drawing.fineNudgeStep}
                  config={{
                    snappingThreshold: 4,
                    labelFormatter: (value) =>
                      SNAP_STEPS.find(([step]) => step === value)?.[1] ?? (value === 1 ? '1″' : `${value}`),
                  }}
                  onChange={(next) => applyLocal({ drawing: { ...drawing, fineNudgeStep: next } })}
                  onChangeEnd={(next) => void patch({ drawing: { ...drawing, fineNudgeStep: next } })}
                />
                <InfoTip text={settingHint('fine-nudge')} label="Shift + arrow nudge" />
              </div>
            </div>
            <div className="settings-check-grid">
              <Check id="object-snap" checked={drawing.objectSnap} onChange={(on) => void patch({ drawing: { ...drawing, objectSnap: on } })} />
            </div>
          </section>
        );
      case 'selection':
        return (
          <section className="settings-card" aria-labelledby="settings-section-selection">
            <CardTitle page="selection" />
            <div className="settings-check-grid">
              <Check id="open-properties" checked={drawing.openPropertiesOnSelect} onChange={(on) => void patch({ drawing: { ...drawing, openPropertiesOnSelect: on } })} />
              <Check id="stack-markers" checked={drawing.showStackPeek !== false} onChange={(on) => void patch({ drawing: { ...drawing, showStackPeek: on } })} />
              <Check id="sightlines" checked={drawing.showSightlineMarkers === true} onChange={(on) => void patch({ drawing: { ...drawing, showSightlineMarkers: on } })} />
            </div>
            <div className="settings-slider-stack settings-slider-after">
              <div data-setting-id="bulk-delete" className="settings-slider-row">
                <SnappySlider
                  label="Warn before bulk delete"
                  values={[0, 10, 25, 50, 100]}
                  defaultValue={25}
                  min={0}
                  max={100}
                  step={1}
                  suffix=" items"
                  compact
                  value={drawing.bulkDeleteWarning}
                  onChange={(next) => applyLocal({ drawing: { ...drawing, bulkDeleteWarning: next } })}
                  onChangeEnd={(next) => void patch({ drawing: { ...drawing, bulkDeleteWarning: next } })}
                />
                <InfoTip text={settingHint('bulk-delete')} label="Warn before bulk delete" />
              </div>
            </div>
          </section>
        );
      case 'print':
        return (
          <section className="settings-card" aria-labelledby="settings-section-print">
            <CardTitle page="print" />
            <div className="settings-grid three">
              <div className="setting" data-setting-id="print-scale">
                <FieldLabel id="print-scale" htmlFor="s-scale">Scale</FieldLabel>
                <Select id="s-scale" value={settings.print.scale} onChange={(event) => void patch({ print: { ...settings.print, scale: event.target.value } })}>
                  {SCALES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </Select>
              </div>
              <div className="setting" data-setting-id="print-paper">
                <FieldLabel id="print-paper" htmlFor="s-paper">Paper</FieldLabel>
                <Select id="s-paper" value={settings.print.paper} onChange={(event) => void patch({ print: { ...settings.print, paper: event.target.value } })}>
                  {PAPERS.map((value) => <option key={value} value={value}>{value}</option>)}
                </Select>
              </div>
              <div className="setting" data-setting-id="print-orientation">
                <FieldLabel id="print-orientation" htmlFor="s-orientation" />
                <Select id="s-orientation" value={settings.print.landscape ? 'landscape' : 'portrait'} onChange={(event) => void patch({ print: { ...settings.print, landscape: event.target.value === 'landscape' } })}>
                  <option value="landscape">Landscape</option>
                  <option value="portrait">Portrait</option>
                </Select>
              </div>
            </div>
            <div className="setting" data-setting-id="print-subtitle">
              <FieldLabel id="print-subtitle" htmlFor="s-subtitle" />
              <input id="s-subtitle" value={settings.print.subtitle} placeholder="Company, client, or project line" onChange={(event) => void patch({ print: { ...settings.print, subtitle: event.target.value } })} />
            </div>
          </section>
        );
      case 'cad':
        return (
          <section className="settings-card" aria-labelledby="settings-section-cad">
            <CardTitle page="cad" />
            <div className="settings-check-grid">
              <Check id="dxf-schedule" checked={settings.dxf.includeSchedule} onChange={(on) => void patch({ dxf: { ...settings.dxf, includeSchedule: on } })} />
              <Check id="dxf-visible" checked={settings.dxf.visibleLayersOnly} onChange={(on) => void patch({ dxf: { ...settings.dxf, visibleLayersOnly: on } })} />
            </div>
          </section>
        );
      case 'appearance':
        return (
          <>
            <div className="settings-health-strip" aria-label="Current application settings summary">
              <span><small>Theme</small><strong>{appPreferences.appearance === 'system' ? 'System' : appPreferences.appearance === 'dark' ? 'Dark' : 'Light'}</strong></span>
              <span><small>Size</small><strong>{appPreferences.uiScale === 'auto' || appPreferences.uiScale == null ? `Auto (${Math.round((uiZoom?.auto ?? 1) * 100)}%)` : `${appPreferences.uiScale}%`}</strong></span>
              <span><small>Density</small><strong>{appPreferences.density === 'compact' ? 'Compact' : 'Comfortable'}</strong></span>
            </div>
            <section className="settings-card" aria-labelledby="settings-section-appearance">
              <CardTitle page="appearance" />
              <div className="settings-grid two">
                <div className="setting" data-setting-id="theme">
                  <FieldLabel id="theme" htmlFor="s-theme" />
                  <Select id="s-theme" optionIcon={themeIcon} value={appPreferences.appearance} onChange={(event) => patchApp({ appearance: event.target.value as SettingsAppPreferences['appearance'] })}>
                    <option value="system" data-description="Switches with your computer’s appearance">Follow system</option>
                    <option value="light" data-description="Light panels and menus">Light</option>
                    <option value="dark" data-description="Black panels and menus">Dark</option>
                  </Select>
                </div>
                <div className="setting" data-setting-id="ui-scale">
                  <FieldLabel id="ui-scale" htmlFor="s-ui-scale" />
                  <Select
                    id="s-ui-scale"
                    value={String(appPreferences.uiScale ?? 'auto')}
                    onChange={(event) =>
                      patchApp({
                        uiScale:
                          event.target.value === 'auto'
                            ? 'auto'
                            : (Number(event.target.value) as SettingsAppPreferences['uiScale']),
                      })
                    }
                  >
                    <option value="auto" data-description={`Fits this display: ${Math.round((uiZoom?.auto ?? 1) * 100)}%. Bigger screens get bigger text and buttons.`}>Auto</option>
                    <option value="90" data-description="More of the plan on a small screen">90%</option>
                    <option value="100" data-description="The size VenueDraft was drawn at">100%</option>
                    <option value="110" data-description="A little larger">110%</option>
                    <option value="125" data-description="Easier to read across a desk">125%</option>
                    <option value="140" data-description="Large monitors and TVs">140%</option>
                  </Select>
                </div>
                <div className="setting" data-setting-id="density">
                  <FieldLabel id="density" htmlFor="s-density" />
                  <Select id="s-density" value={appPreferences.density} onChange={(event) => patchApp({ density: event.target.value === 'compact' ? 'compact' : 'comfortable' })}>
                    <option value="comfortable" data-description="Roomier rows, easier to hit">Comfortable</option>
                    <option value="compact" data-description="Tighter rows, more on screen">Compact</option>
                  </Select>
                </div>
              </div>
              <Check id="tooltips" checked={appPreferences.showTooltips} onChange={(on) => patchApp({ showTooltips: on })} />
            </section>
          </>
        );
      case 'panels':
        return (
          <section className="settings-card" aria-labelledby="settings-section-panels">
            <CardTitle page="panels" />
            <div className="settings-check-grid three">
              <Check id="panel-assets" label="Add gear" checked={appPreferences.railOpen} onChange={(on) => patchApp({ railOpen: on })} />
              <Check id="panel-properties" label="Properties" checked={appPreferences.inspectorOpen} onChange={(on) => patchApp({ inspectorOpen: on })} />
              <Check id="panel-draw" label="Draw" checked={appPreferences.toolDockOpen} onChange={(on) => patchApp({ toolDockOpen: on })} />
            </div>
          </section>
        );
      case 'draw':
        return (
          <section className="settings-card" aria-labelledby="settings-section-draw">
            <CardTitle page="draw" />
            <div className="settings-grid two">
              <div className="setting" data-setting-id="dock-side">
                <FieldLabel id="dock-side" htmlFor="s-dock-side">Dock position</FieldLabel>
                <Select id="s-dock-side" value={appPreferences.toolDockSide} disabled={!appPreferences.toolDockOpen} onChange={(event) => patchApp({ toolDockSide: event.target.value as SettingsAppPreferences['toolDockSide'] })}>
                  <option value="left" data-description="Docked on the left edge">Left</option>
                  <option value="right" data-description="Docked on the right edge">Right</option>
                  <option value="floating" data-description="A panel you can drag anywhere">Floating</option>
                </Select>
              </div>
              <div className="setting" data-setting-id="dock-size">
                <FieldLabel id="dock-size" htmlFor="s-dock-size" />
                <Select id="s-dock-size" value={appPreferences.toolDockCompact ? 'compact' : 'standard'} disabled={!appPreferences.toolDockOpen} onChange={(event) => patchApp({ toolDockCompact: event.target.value === 'compact' })}>
                  <option value="standard">Standard</option>
                  <option value="compact">Compact</option>
                </Select>
              </div>
            </div>
            {!appPreferences.toolDockOpen && (
              <p className="settings-note is-dependency-warning">
                The Draw panel is off. Turn it on in{' '}
                <button type="button" className="settings-inline-link" onClick={() => goTo('panel-draw', true)}>Side panels</button>{' '}
                to change these.
              </p>
            )}
          </section>
        );
      case 'gear':
        return (
          <section className="settings-card" aria-labelledby="settings-section-gear">
            <CardTitle page="gear" />
            <div className="settings-check-grid">
              <Check id="absorb-gear" checked={settings.inventory.autoAbsorbGear} onChange={(on) => void patch({ inventory: { ...settings.inventory, autoAbsorbGear: on } })} />
              <Check id="match-shapes" checked={settings.inventory.autoMatchShapes} onChange={(on) => void patch({ inventory: { ...settings.inventory, autoMatchShapes: on } })} />
            </div>
          </section>
        );
      case 'ai':
        return (
          <div data-setting-id="ai-assistants" className="settings-embedded">
            <AiAssistantSettings
              enabled={settings.assistants?.allowLocalAgents === true}
              onChange={(allowLocalAgents) => void patch({ assistants: { allowLocalAgents } })}
            />
          </div>
        );
      case 'controls':
        return (
          <div data-setting-id="control-surfaces" className="settings-embedded">
            <ControlSurfaceSettings />
          </div>
        );
      case 'app-updates':
        return (
          <section className="settings-card" aria-labelledby="settings-section-app-updates">
            <CardTitle page="app-updates" />
            <div className="settings-actions-row" data-setting-id="check-on-launch">
              <Check id="check-on-launch" checked={settings.app.checkOnLaunch} onChange={(on) => void patch({ app: { checkOnLaunch: on } })} />
              <button type="button" onClick={() => void api.checkAppUpdate()}>Check now</button>
            </div>
            <div className="settings-actions-row" data-setting-id="revert-update">
              {revert?.available ? (
                <>
                  <span>
                    <strong>Go back to {revert.from}</strong>
                    <small>
                      Updated to {revert.to} on {new Date(revert.at).toLocaleDateString()}; plans and gear stay as they are.
                    </small>
                  </span>
                  <button type="button" onClick={() => void api.revertAppUpdate()}>Go back…</button>
                </>
              ) : (
                <span className="settings-note settings-note-inline">
                  Going back to an earlier version appears here after VenueDraft updates itself.
                </span>
              )}
            </div>
          </section>
        );
      case 'catalog-updates':
        return (
          <section className="settings-card" aria-labelledby="settings-section-catalog-updates">
            <CardTitle page="catalog-updates" />
            <div className="settings-grid two">
              <div className="setting" data-setting-id="catalog-policy">
                <FieldLabel id="catalog-policy" htmlFor="s-policy" />
                <Select id="s-policy" value={settings.catalog.policy} onChange={(event) => void patch({ catalog: { ...settings.catalog, policy: event.target.value as Settings['catalog']['policy'] } })}>
                  <option value="automatic" data-description="New gear arrives without asking">Install automatically</option>
                  <option value="automatic-small" data-description="Small updates install, big ones ask first">Install small updates</option>
                  <option value="notify" data-description="Tell me, and I decide">Notify and ask</option>
                  <option value="manual" data-description="Only when I check myself">Manual only</option>
                </Select>
              </div>
            </div>
            <div className="settings-slider-stack">
              <div data-setting-id="catalog-limit" className="settings-slider-row">
                <SnappySlider
                  label="Small update limit"
                  values={[1, 5, 10, 25, 50]}
                  defaultValue={5}
                  min={1}
                  max={50}
                  step={1}
                  suffix=" MB"
                  compact
                  disabled={settings.catalog.policy !== 'automatic-small'}
                  value={settings.catalog.smallUpdateLimitMb}
                  onChange={(next) => applyLocal({ catalog: { ...settings.catalog, smallUpdateLimitMb: next } })}
                  onChangeEnd={(next) => void patch({ catalog: { ...settings.catalog, smallUpdateLimitMb: next } })}
                />
                <InfoTip text={settingHint('catalog-limit')} label="Small update limit" />
              </div>
              <div data-setting-id="catalog-interval" className="settings-slider-row">
                <SnappySlider
                  label="Check interval"
                  values={[1, 6, 12, 24, 48, 72]}
                  defaultValue={12}
                  min={1}
                  max={72}
                  step={1}
                  suffix=" h"
                  compact
                  value={settings.catalog.checkIntervalHours}
                  onChange={(next) => applyLocal({ catalog: { ...settings.catalog, checkIntervalHours: next } })}
                  onChangeEnd={(next) => void patch({ catalog: { ...settings.catalog, checkIntervalHours: next } })}
                />
                <InfoTip text={settingHint('catalog-interval')} label="Check interval" />
              </div>
            </div>
          </section>
        );
    }
  })();

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet settings-sheet settings-sheet-expanded"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="settings-header">
          <span>
            <small>VenueDraft preferences</small>
            <strong id="settings-title">Settings</strong>
          </span>
          <span
            className={`settings-saved is-${saveState}${saveState !== 'idle' ? ' is-on' : ''}`}
            role="status"
            aria-live="polite"
          >
            {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save issue' : 'Saved'}
          </span>
          <button type="button" className="sheet-header-close" onClick={onClose} aria-label="Close settings">
            <IconClose size={14} />
          </button>
        </header>

        <div className="settings-body settings-body-expanded">
          <nav className="settings-nav settings-primary-nav settings-sections-nav" aria-label="Settings sections">
            <div className="settings-search">
              <IconSearch size={13} />
              <input
                ref={searchRef}
                type="search"
                autoFocus
                value={query}
                placeholder="Search settings"
                aria-label="Search settings"
                aria-controls="settings-search-results"
                aria-activedescendant={searching && results[activeResult] ? `settings-result-${results[activeResult].entry.id}` : undefined}
                aria-keyshortcuts="Meta+F Control+F"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveResult(0);
                }}
                onKeyDown={(event) => {
                  if (!searching) return;
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    const step = event.key === 'ArrowDown' ? 1 : -1;
                    setActiveResult((index) => (results.length ? (index + step + results.length) % results.length : 0));
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    const pick = results[activeResult] ?? results[0];
                    if (pick) goTo(pick.entry.id, false);
                  }
                }}
              />
            </div>

            {searching ? (
              <div className="settings-results" id="settings-search-results" role="listbox" aria-label="Matching settings">
                {results.length === 0 ? (
                  <p className="settings-results-empty">
                    Nothing matches “{query.trim()}”. Try a word like snap, color, print or theme.
                  </p>
                ) : (
                  results.map((result, index) => (
                    <button
                      key={result.entry.id}
                      id={`settings-result-${result.entry.id}`}
                      type="button"
                      role="option"
                      aria-selected={index === activeResult}
                      className={`settings-result${index === activeResult ? ' is-active' : ''}${found?.id === result.entry.id ? ' is-shown' : ''}`}
                      onPointerEnter={() => setActiveResult(index)}
                      onClick={() => goTo(result.entry.id, true)}
                    >
                      <strong>{result.entry.label}</strong>
                      <small>{result.page.level === 'plan' ? 'Plan' : 'App'} · {result.page.label}</small>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="settings-sections">
                <p className="settings-nav-group">Plan</p>
                {PLAN_PAGES.map(navButton)}
                <p className="settings-nav-group">App</p>
                {APP_PAGES.map(navButton)}
              </div>
            )}
          </nav>

          <main ref={panelRef} className="settings-panel settings-panel-expanded" aria-label={page.label}>
            <div className="settings-level-heading settings-section-heading">
              <span>
                <strong>{page.label}</strong>
                <span className="settings-section-desc">{page.hint}</span>
              </span>
              <button type="button" onClick={page.level === 'plan' ? restorePlan : restoreApp}>
                {page.level === 'plan' ? 'Restore plan defaults' : 'Restore app defaults'}
              </button>
            </div>
            <hr className="settings-section-rule" />
            {sectionBody}
          </main>
        </div>

        <footer className="sheet-actions settings-footer">
          <span>Changes save automatically</span>
          <button className="btn-primary" onClick={onClose}>Done</button>
        </footer>
      </section>
    </div>
  );
}
