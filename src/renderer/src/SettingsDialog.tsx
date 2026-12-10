import { useEffect, useRef, useState } from 'react';

import { IconClose, IconMoon, IconSun } from './icons.js';
import { SnappySlider } from './SnappySlider.js';
import { AiAssistantSettings } from './AiAssistantSettings.js';
import { ControlSurfaceSettings } from './ControlSurfaceSettings.js';
import { Select } from './ui/Select.js';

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

/** The rows of Settings → Default colours, in the order they are listed. */
const COLOR_ROWS: Array<{ key: keyof DefaultColors; label: string; hint: string; auto?: string }> = [
  { key: 'measurements', label: 'Measurements', hint: 'Dimension lines, saved measurements and their lengths' },
  { key: 'screens', label: 'Projection screens', hint: 'Screens placed from the gear list' },
  { key: 'text', label: 'Text', hint: 'New text labels', auto: 'Match the plan' },
  { key: 'lines', label: 'Lines and shapes', hint: 'Lines, rectangles and ellipses you draw' },
  { key: 'drape', label: 'Drape and scenic', hint: 'Drape, pipe and scenic placed from the gear list', auto: "Symbol's own" },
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

type Section = 'plan' | 'app';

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
}

/** Two-level settings hub: plan behaviour and application behaviour. */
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

export function SettingsDialog({ appPreferences, uiZoom, onAppPreferences, onClose, onError }: Props) {
  const [section, setSection] = useState<Section>('plan');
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
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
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
          <nav className="settings-nav settings-primary-nav" aria-label="Settings level">
            <button className={section === 'plan' ? 'active' : ''} onClick={() => setSection('plan')}>
              <strong>Plan</strong>
              <small>Drawing, print, CAD</small>
            </button>
            <button className={section === 'app' ? 'active' : ''} onClick={() => setSection('app')}>
              <strong>App</strong>
              <small>Theme, panels, updates</small>
            </button>
          </nav>

          <main className="settings-panel settings-panel-expanded">
            {section === 'plan' ? (
              <>
                <div className="settings-level-heading">
                  <span><small>Plan level</small><strong>Drawing and document defaults</strong></span>
                  <button type="button" onClick={() => void patch(PLAN_DEFAULTS)}>Restore plan defaults</button>
                </div>

                <div className="settings-health-strip" aria-label="Current plan settings summary">
                  <span><small>Units</small><strong>{drawing.units === 'metric' ? 'Metric' : 'Imperial'}</strong></span>
                  <span><small>Grid snap</small><strong>{snapLabel}</strong></span>
                  <span>
                    <small>Scroll</small>
                    <strong>{drawing.wheelPrimary === 'zoom' ? 'Zoom' : 'Pan'}</strong>
                  </span>
                  <span><small>Bulk safety</small><strong>{drawing.bulkDeleteWarning ? `${drawing.bulkDeleteWarning}+ items` : 'Off'}</strong></span>
                </div>

                <section className="settings-card">
                  <div className="settings-card-title">
                    <strong>Canvas and measurements</strong>
                    <span>How every plan looks and reads when it opens.</span>
                  </div>
                  <div className="settings-grid two">
                    <div className="setting">
                      <label htmlFor="s-units">Measurement system</label>
                      <Select
                        id="s-units"
                        value={drawing.units}
                        onChange={(event) => void patch({ drawing: { ...drawing, units: event.target.value === 'metric' ? 'metric' : 'imperial' } })}
                      >
                        <option value="imperial" data-description="Lengths read 12′ 6″, the US venue standard">Feet and inches</option>
                        <option value="metric" data-description="Lengths read 3.81 m">Metres and centimetres</option>
                      </Select>
                    </div>
                    <div className="setting">
                      <label htmlFor="s-sheet">Default sheet</label>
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
                    <label className="setting-check">
                      <input type="checkbox" checked={drawing.showGrid} onChange={(event) => void patch({ drawing: { ...drawing, showGrid: event.target.checked } })} />
                      <span><strong>Show grid</strong><small>Display the drafting grid when a plan opens.</small></span>
                    </label>
                    <label className="setting-check">
                      <input type="checkbox" checked={drawing.autoFitOnOpen} onChange={(event) => void patch({ drawing: { ...drawing, autoFitOnOpen: event.target.checked } })} />
                      <span><strong>Zoom to fit on open</strong><small>Frame the room automatically after loading.</small></span>
                    </label>
                  </div>
                </section>

                <section className="settings-card" aria-labelledby="s-colors-title">
                  <div className="settings-card-title">
                    <strong id="s-colors-title">Default colours</strong>
                    <span>The colour new things are drawn in. Anything already in a plan keeps its colour, and you can recolour any item after.</span>
                  </div>
                  <div className="default-colors">
                    {COLOR_ROWS.map((row) => {
                      const value = colors[row.key];
                      const isAuto = value === 'auto';
                      const changed = value !== COLOR_DEFAULTS[row.key];
                      const inputId = `s-color-${row.key}`;
                      return (
                        <div className="default-color-row" key={row.key}>
                          <span className="default-color-copy">
                            <label htmlFor={inputId}><strong>{row.label}</strong></label>
                            <small>{row.hint}</small>
                          </span>
                          {row.auto ? (
                            <Select
                              aria-label={`${row.label} colour source`}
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
                              <option value="custom">Pick a colour</option>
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
                            aria-label={`${row.label} colour`}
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

                <section className="settings-card">
                  <div className="settings-card-title">
                    <strong>Scroll wheel</strong>
                    <span>Map the mouse wheel or trackpad swipe on the plan.</span>
                  </div>
                  <div className="settings-grid">
                    <div className="setting">
                      <label htmlFor="s-wheel-primary">Scroll does</label>
                      <Select
                        id="s-wheel-primary"
                        value={drawing.wheelPrimary === 'zoom' ? 'zoom' : 'pan'}
                        onChange={(event) =>
                          void patch({
                            drawing: {
                              ...drawing,
                              wheelPrimary: event.target.value === 'zoom' ? 'zoom' : 'pan',
                            },
                          })
                        }
                      >
                        <option value="pan" data-description="Two-finger scroll moves the plan; pinch or ⌘ zooms">Pan the plan (trackpad default)</option>
                        <option value="zoom" data-description="The wheel zooms at the pointer, like CAD apps">Zoom in and out (CAD / mouse default)</option>
                      </Select>
                    </div>
                  </div>
                  <label className="setting-check">
                    <input
                      type="checkbox"
                      checked={drawing.wheelInvertZoom === true}
                      onChange={(event) =>
                        void patch({ drawing: { ...drawing, wheelInvertZoom: event.target.checked } })
                      }
                    />
                    <span>
                      <strong>Invert zoom direction</strong>
                      <small>Scroll up zooms out. Pinch and Ctrl/⌘+wheel still zoom.</small>
                    </span>
                  </label>
                  <p className="settings-note">
                    {drawing.wheelPrimary === 'zoom'
                      ? 'With zoom as primary, hold Alt while scrolling to pan. Shift still pans sideways.'
                      : 'With pan as primary, use Ctrl/⌘+wheel or pinch to zoom. Shift pans sideways.'}
                  </p>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title">
                    <strong>Snap, movement and selection</strong>
                    <span>Precision, keyboard movement and edit safety.</span>
                  </div>
                  <div className="settings-slider-stack">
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
                        labelFormatter: (value) =>
                          SNAP_STEPS.find(([step]) => step === value)?.[1] ?? `${value}`,
                      }}
                      onChange={(next) => applyLocal({ drawing: { ...drawing, snapStep: next } })}
                      onChangeEnd={(next) => void patch({ drawing: { ...drawing, snapStep: next } })}
                    />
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
                        labelFormatter: (value) =>
                          SNAP_STEPS.find(([step]) => step === value)?.[1] ?? `${value}`,
                      }}
                      onChange={(next) => applyLocal({ drawing: { ...drawing, nudgeStep: next } })}
                      onChangeEnd={(next) => void patch({ drawing: { ...drawing, nudgeStep: next } })}
                    />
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
                          SNAP_STEPS.find(([step]) => step === value)?.[1] ??
                          (value === 1 ? '1″' : `${value}`),
                      }}
                      onChange={(next) => applyLocal({ drawing: { ...drawing, fineNudgeStep: next } })}
                      onChangeEnd={(next) => void patch({ drawing: { ...drawing, fineNudgeStep: next } })}
                    />
                    <SnappySlider
                      label="Warn before bulk delete"
                      values={[0, 10, 25, 50, 100]}
                      defaultValue={25}
                      min={0}
                      max={100}
                      step={1}
                      suffix=" objs"
                      compact
                      value={drawing.bulkDeleteWarning}
                      onChange={(next) => applyLocal({ drawing: { ...drawing, bulkDeleteWarning: next } })}
                      onChangeEnd={(next) => void patch({ drawing: { ...drawing, bulkDeleteWarning: next } })}
                    />
                  </div>
                  <div className="settings-check-grid">
                    <label className="setting-check">
                      <input type="checkbox" checked={drawing.objectSnap} onChange={(event) => void patch({ drawing: { ...drawing, objectSnap: event.target.checked } })} />
                      <span><strong>Snap to nearby objects</strong><small>Align centres and edges while dragging.</small></span>
                    </label>
                    <label className="setting-check">
                      <input type="checkbox" checked={drawing.openPropertiesOnSelect} onChange={(event) => void patch({ drawing: { ...drawing, openPropertiesOnSelect: event.target.checked } })} />
                      <span><strong>Open Properties on selection</strong><small>Bring the inspector to the selected item.</small></span>
                    </label>
                    <label className="setting-check">
                      <input
                        type="checkbox"
                        checked={drawing.showStackPeek !== false}
                        onChange={(event) => void patch({ drawing: { ...drawing, showStackPeek: event.target.checked } })}
                      />
                      <span>
                        <strong>Stack markers</strong>
                        <small>Hover card and numbered height tags for stacked pieces.</small>
                      </span>
                    </label>
                    <label className="setting-check">
                      <input
                        type="checkbox"
                        checked={drawing.showSightlineMarkers === true}
                        onChange={(event) => void patch({ drawing: { ...drawing, showSightlineMarkers: event.target.checked } })}
                      />
                      <span>
                        <strong>Sightline grades on seats</strong>
                        <small>Colour every chair by A/V view of the screen. Off by default; very busy on large plans.</small>
                      </span>
                    </label>
                  </div>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title"><strong>Print defaults</strong><span>Starting values for Print to PDF.</span></div>
                  <div className="settings-grid three">
                    <div className="setting"><label htmlFor="s-scale">Scale</label><Select id="s-scale" value={settings.print.scale} onChange={(event) => void patch({ print: { ...settings.print, scale: event.target.value } })}>{SCALES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select></div>
                    <div className="setting"><label htmlFor="s-paper">Paper</label><Select id="s-paper" value={settings.print.paper} onChange={(event) => void patch({ print: { ...settings.print, paper: event.target.value } })}>{PAPERS.map((value) => <option key={value} value={value}>{value}</option>)}</Select></div>
                    <div className="setting"><label htmlFor="s-orientation">Orientation</label><Select id="s-orientation" value={settings.print.landscape ? 'landscape' : 'portrait'} onChange={(event) => void patch({ print: { ...settings.print, landscape: event.target.value === 'landscape' } })}><option value="landscape">Landscape</option><option value="portrait">Portrait</option></Select></div>
                  </div>
                  <div className="setting"><label htmlFor="s-subtitle">Default title-block job line</label><input id="s-subtitle" value={settings.print.subtitle} placeholder="Company, client, or project line" onChange={(event) => void patch({ print: { ...settings.print, subtitle: event.target.value } })} /></div>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title"><strong>CAD export defaults</strong><span>Control what accompanies DXF output.</span></div>
                  <div className="settings-check-grid">
                    <label className="setting-check"><input type="checkbox" checked={settings.dxf.includeSchedule} onChange={(event) => void patch({ dxf: { ...settings.dxf, includeSchedule: event.target.checked } })} /><span><strong>Write item schedule</strong><small>Export a schedule beside the DXF.</small></span></label>
                    <label className="setting-check"><input type="checkbox" checked={settings.dxf.visibleLayersOnly} onChange={(event) => void patch({ dxf: { ...settings.dxf, visibleLayersOnly: event.target.checked } })} /><span><strong>Visible layers only</strong><small>Leave hidden plan layers out of CAD exports.</small></span></label>
                  </div>
                </section>
              </>
            ) : (
              <>
                <div className="settings-level-heading">
                  <span><small>Application level</small><strong>Workspace and automation</strong></span>
                  <button type="button" onClick={() => { patchApp(APP_DEFAULTS); void patch({ app: { checkOnLaunch: true }, catalog: { policy: 'notify', smallUpdateLimitMb: 5, checkIntervalHours: 12 }, inventory: { autoAbsorbGear: false, autoMatchShapes: false } }); }}>Restore app defaults</button>
                </div>

                <div className="settings-health-strip" aria-label="Current application settings summary">
                  <span><small>Theme</small><strong>{appPreferences.appearance === 'system' ? 'System' : appPreferences.appearance === 'dark' ? 'Dark' : 'Light'}</strong></span>
                  <span><small>Density</small><strong>{appPreferences.density === 'compact' ? 'Compact' : 'Comfortable'}</strong></span>
                </div>

                <section className="settings-card">
                  <div className="settings-card-title"><strong>Appearance</strong><span>Theme, information density and help cues.</span></div>
                  <div className="settings-grid two">
                    <div className="setting"><label htmlFor="s-theme">Interface theme</label><Select id="s-theme" optionIcon={themeIcon} value={appPreferences.appearance} onChange={(event) => patchApp({ appearance: event.target.value as SettingsAppPreferences['appearance'] })}><option value="system" data-description="Switches with your computer’s appearance">Follow system</option><option value="light" data-description="Light panels and menus">Light</option><option value="dark" data-description="Black panels and menus">Dark</option></Select></div>
                    <div className="setting"><label htmlFor="s-ui-scale">Interface size</label><Select id="s-ui-scale" value={String(appPreferences.uiScale ?? 'auto')} onChange={(event) => patchApp({ uiScale: event.target.value === 'auto' ? 'auto' : (Number(event.target.value) as SettingsAppPreferences['uiScale']) })}><option value="auto" data-description={`Fits this display: ${Math.round((uiZoom?.auto ?? 1) * 100)}%. Bigger screens get bigger text and buttons.`}>Auto</option><option value="90" data-description="More of the plan on a small screen">90%</option><option value="100" data-description="The size VenueDraft was drawn at">100%</option><option value="110" data-description="A little larger">110%</option><option value="125" data-description="Easier to read across a desk">125%</option><option value="140" data-description="Large monitors and TVs">140%</option></Select></div><div className="setting"><label htmlFor="s-density">Panel density</label><Select id="s-density" value={appPreferences.density} onChange={(event) => patchApp({ density: event.target.value === 'compact' ? 'compact' : 'comfortable' })}><option value="comfortable" data-description="Roomier rows, easier to hit">Comfortable</option><option value="compact" data-description="Tighter rows, more on screen">Compact</option></Select></div>
                  </div>
                  <label className="setting-check"><input type="checkbox" checked={appPreferences.showTooltips} onChange={(event) => patchApp({ showTooltips: event.target.checked })} /><span><strong>Show tool names on hover</strong><small>Display toolbar and control explanations.</small></span></label>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title"><strong>Side panels</strong><span>The panels open beside the plan. The side rail opens and closes them too.</span></div>
                  <div className="settings-check-grid three">
                    <label className="setting-check"><input type="checkbox" checked={appPreferences.railOpen} onChange={(event) => patchApp({ railOpen: event.target.checked })} /><span><strong>Assets</strong><small>Gear library, lists and pull sheet.</small></span></label>
                    <label className="setting-check"><input type="checkbox" checked={appPreferences.inspectorOpen} onChange={(event) => patchApp({ inspectorOpen: event.target.checked })} /><span><strong>Properties</strong><small>Properties, Layers and Room tabs.</small></span></label>
                    <label className="setting-check"><input type="checkbox" checked={appPreferences.toolDockOpen} onChange={(event) => patchApp({ toolDockOpen: event.target.checked })} /><span><strong>Draw</strong><small>Every drawing tool with its shortcut key.</small></span></label>
                  </div>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title"><strong>Draw panel</strong><span>Where the Draw panel sits and how large it is.</span></div>
                  <div className="settings-grid two">
                    <div className="setting"><label htmlFor="s-dock-side">Dock position</label><Select id="s-dock-side" value={appPreferences.toolDockSide} disabled={!appPreferences.toolDockOpen} onChange={(event) => patchApp({ toolDockSide: event.target.value as SettingsAppPreferences['toolDockSide'] })}><option value="left" data-description="Docked on the left edge">Left</option><option value="right" data-description="Docked on the right edge">Right</option><option value="floating" data-description="A panel you can drag anywhere">Floating</option></Select></div>
                    <div className="setting"><label htmlFor="s-dock-size">Toolbar size</label><Select id="s-dock-size" value={appPreferences.toolDockCompact ? 'compact' : 'standard'} disabled={!appPreferences.toolDockOpen} onChange={(event) => patchApp({ toolDockCompact: event.target.value === 'compact' })}><option value="standard">Standard</option><option value="compact">Compact</option></Select></div>
                  </div>
                  <p className={`settings-note${appPreferences.toolDockOpen ? '' : ' is-dependency-warning'}`}>
                    {appPreferences.toolDockOpen
                      ? 'Tool order and hidden tools are on the gear button in the Draw panel.'
                      : 'Turn on Draw under Side panels to change its position or size.'}
                  </p>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title"><strong>Inventory automation</strong><span>Decide how imported gear becomes reusable plan objects.</span></div>
                  <div className="settings-check-grid">
                    <label className="setting-check"><input type="checkbox" checked={settings.inventory.autoAbsorbGear} onChange={(event) => void patch({ inventory: { ...settings.inventory, autoAbsorbGear: event.target.checked } })} /><span><strong>Absorb imported gear</strong><small>Add new gear-list items to this computer’s inventory.</small></span></label>
                    <label className="setting-check"><input type="checkbox" checked={settings.inventory.autoMatchShapes} onChange={(event) => void patch({ inventory: { ...settings.inventory, autoMatchShapes: event.target.checked } })} /><span><strong>Auto-match drawn shapes</strong><small>Give unshaped items the closest known symbol.</small></span></label>
                  </div>
                </section>

                <AiAssistantSettings
                  enabled={settings.assistants?.allowLocalAgents === true}
                  onChange={(allowLocalAgents) => void patch({ assistants: { allowLocalAgents } })}
                />

                <ControlSurfaceSettings />

                <section className="settings-card">
                  <div className="settings-card-title"><strong>Updates</strong><span>Application and equipment-catalog update behaviour.</span></div>
                  <div className="settings-grid three">
                    <div className="setting"><label htmlFor="s-policy">Catalog updates</label><Select id="s-policy" value={settings.catalog.policy} onChange={(event) => void patch({ catalog: { ...settings.catalog, policy: event.target.value as Settings['catalog']['policy'] } })}><option value="automatic" data-description="New gear arrives without asking">Install automatically</option><option value="automatic-small" data-description="Small updates install, big ones ask first">Install small updates</option><option value="notify" data-description="Tell me, and I decide">Notify and ask</option><option value="manual" data-description="Only when I check myself">Manual only</option></Select></div>
                  </div>
                  <div className="settings-slider-stack">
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
                      onChange={(next) =>
                        applyLocal({ catalog: { ...settings.catalog, smallUpdateLimitMb: next } })
                      }
                      onChangeEnd={(next) =>
                        void patch({ catalog: { ...settings.catalog, smallUpdateLimitMb: next } })
                      }
                    />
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
                      onChange={(next) =>
                        applyLocal({ catalog: { ...settings.catalog, checkIntervalHours: next } })
                      }
                      onChangeEnd={(next) =>
                        void patch({ catalog: { ...settings.catalog, checkIntervalHours: next } })
                      }
                    />
                  </div>
                  <div className="settings-actions-row">
                    <label className="setting-check"><input type="checkbox" checked={settings.app.checkOnLaunch} onChange={(event) => void patch({ app: { checkOnLaunch: event.target.checked } })} /><span><strong>Check at launch</strong><small>Look for a new VenueDraft build shortly after startup.</small></span></label>
                    <button type="button" onClick={() => void api.checkAppUpdate()}>Check now</button>
                  </div>
                  {revert?.available ? (
                    <div className="settings-actions-row">
                      <span>
                        <strong>Go back to {revert.from}</strong>
                        <small>
                          This copy updated to {revert.to} on{' '}
                          {new Date(revert.at).toLocaleDateString()}. If that build is causing
                          trouble, reinstall {revert.from} — plans, gear lists and inventory are
                          not touched.
                        </small>
                      </span>
                      <button type="button" onClick={() => void api.revertAppUpdate()}>Go back…</button>
                    </div>
                  ) : null}
                </section>
              </>
            )}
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
