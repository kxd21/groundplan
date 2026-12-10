/**
 * The 3D view's seat view and measuring controls (seat-view.ts does the work).
 *
 * Outside seat view: a bar at the top right with Measure, Show distances (with a
 * menu of which distances), Present and "Sit in a seat" (the main action,
 * solid). Seated: a bar at the bottom with previous / next seat, which seat
 * this is, the same tools, Face stage and Done. While measuring, a banner
 * says what the next click does and offers Undo and Clear all. "?" opens a
 * card of the keys, for a quick look in the middle of a meeting.
 */
import { useEffect, useRef, useState } from 'react';
import type { DistanceKinds, SeatState } from './seat-view.js';
import './seat-view.css';

export interface SeatActions {
  enter: () => void;
  exit: () => void;
  step: (dir: 1 | -1) => void;
  lookAhead: () => void;
  distances: (on: boolean) => void;
  show: (patch: Partial<DistanceKinds>) => void;
  measuring: (on: boolean) => void;
  undo: () => void;
  clear: () => void;
  present: () => void;
  help: (on: boolean) => void;
}

interface Props {
  state: SeatState;
  act: SeatActions;
}

export function SeatViewHud({ state, act }: Props) {
  const tools = (
    <>
      <button
        type="button"
        className={`seat-toggle${state.measuring ? ' is-on' : ''}`}
        aria-pressed={state.measuring}
        aria-keyshortcuts="M"
        title="Click two spots to measure between them (M)"
        onClick={() => act.measuring(!state.measuring)}
      >
        <RulerIcon />
        Measure
      </button>
      <DistancesButton state={state} act={act} />
      <button
        type="button"
        className="seat-outline"
        aria-pressed={state.presenting}
        aria-keyshortcuts="F"
        title={state.presenting ? 'Leave full screen (F or Esc)' : 'Fill the screen for a meeting (F)'}
        onClick={act.present}
      >
        <PresentIcon />
        {state.presenting ? 'Exit full screen' : 'Present'}
      </button>
      <button type="button" className="seat-icon-btn" title="Keys (?)" aria-label="Show the keys" aria-keyshortcuts="?" onClick={() => act.help(!state.help)}>
        ?
      </button>
    </>
  );

  return (
    <>
      {state.mode === 'seated' ? (
        <div className="seat-bar is-seated" role="toolbar" aria-label="Seat view">
          <div className="seat-row">
            <button type="button" className="seat-icon-btn" title="Previous seat ([)" aria-label="Previous seat" onClick={() => act.step(-1)}>
              <Chevron dir="left" />
            </button>
            <div className="seat-where" aria-live="polite">
              <strong>
                Seat {state.seat} of {state.seats}
              </strong>
              <span>{state.seatName}</span>
            </div>
            <button type="button" className="seat-icon-btn" title="Next seat (])" aria-label="Next seat" onClick={() => act.step(1)}>
              <Chevron dir="right" />
            </button>
            <span className="seat-sep" aria-hidden="true" />
            {tools}
            <span className="seat-sep" aria-hidden="true" />
            <button type="button" className="seat-outline" title="Turn back to the stage (R, or double-click)" onClick={act.lookAhead}>
              Face stage
            </button>
            <button type="button" className="seat-primary" title="Back to the overview (Esc)" onClick={act.exit}>
              Done
            </button>
          </div>
          <p className="seat-hint">Drag to look around, pinch to zoom, or click another chair to move.</p>
        </div>
      ) : (
        <div className="seat-bar is-top" role="toolbar" aria-label="Seat view and measuring">
          {tools}
          {state.mode === 'pick' ? (
            <button type="button" className="seat-outline" title="Stop picking a seat (Esc)" onClick={act.exit}>
              Cancel
            </button>
          ) : (
            <button type="button" className="seat-primary" title="See the room from any chair" onClick={act.enter}>
              <SeatIcon />
              Sit in a seat
            </button>
          )}
        </div>
      )}

      {state.measuring ? (
        <div className="seat-banner is-measure" role="status">
          <span>{state.pending ? 'Click the second spot.' : state.pins ? 'Click two spots for another measurement.' : 'Click two spots to measure between them.'}</span>
          {state.pins || state.pending ? (
            <button type="button" className="seat-link" title="Take off the last one (Backspace)" onClick={act.undo}>
              Undo
            </button>
          ) : null}
          {state.pins ? (
            <button type="button" className="seat-link" onClick={act.clear}>
              Clear all
            </button>
          ) : null}
          <button type="button" className="seat-link is-strong" title="Stop measuring and keep the measurements (Esc)" onClick={() => act.measuring(false)}>
            Done
          </button>
        </div>
      ) : state.mode === 'pick' ? (
        <div className="seat-banner is-pick" role="status">
          {state.hint || 'Click a chair to sit in it.'}
        </div>
      ) : state.pins ? (
        <div className={`seat-banner${state.mode === 'seated' ? ' is-quiet' : ''}`} role="status">
          <span>
            {state.pins} measurement{state.pins === 1 ? '' : 's'}
          </span>
          <button type="button" className="seat-link" onClick={act.clear}>
            Clear all
          </button>
        </div>
      ) : state.hint && state.mode !== 'seated' ? (
        <div className="seat-banner" role="status">
          {state.hint}
        </div>
      ) : null}

      {state.help ? <KeysCard seated={state.mode === 'seated'} onClose={() => act.help(false)} /> : null}
    </>
  );
}

function DistancesButton({ state, act }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [open]);
  const kinds: Array<[keyof DistanceKinds, string, string]> = [
    ['screens', 'Screens', 'Seat to the middle of each picture'],
    ['stage', 'Stage edge', 'Seat to the nearest stage edge'],
    ['selected', 'Selected items', 'Seat to each; in the overview, the gaps between them'],
  ];
  return (
    <div className="seat-split" ref={ref}>
      <button
        type="button"
        className={`seat-toggle is-left${state.distances ? ' is-on' : ''}`}
        aria-pressed={state.distances}
        aria-keyshortcuts="D"
        title="Show distances to screens, the stage edge and selected items (D)"
        onClick={() => act.distances(!state.distances)}
      >
        <DistanceIcon />
        Show distances
      </button>
      <button
        type="button"
        className={`seat-toggle is-right${state.distances ? ' is-on' : ''}`}
        aria-label="Which distances"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Chevron dir="down" />
      </button>
      {open ? (
        <div className="seat-menu" role="menu" aria-label="Which distances">
          {kinds.map(([key, label, about]) => (
            <label key={key} className="seat-menu-item">
              <input
                type="checkbox"
                role="menuitemcheckbox"
                checked={state.show[key]}
                onChange={(e) => {
                  act.show({ [key]: e.target.checked });
                  if (e.target.checked && !state.distances) act.distances(true);
                }}
              />
              <span>
                <strong>{label}</strong>
                <small>{about}</small>
              </span>
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function KeysCard({ seated, onClose }: { seated: boolean; onClose: () => void }) {
  const rows: Array<[string, string]> = [
    ['M', 'Measure: click two spots'],
    ['Backspace', 'Take off the last measurement'],
    ['D', 'Show or hide distances'],
    ['F', 'Present full screen'],
    ...(seated
      ? ([
          ['Drag', 'Look around'],
          ['Pinch', 'Zoom'],
          ['[  ]', 'Previous / next seat'],
          ['R', 'Face the stage'],
        ] as Array<[string, string]>)
      : ([['Shift-click', 'Pick items to see the gaps']] as Array<[string, string]>)),
    ['Esc', 'Go back one step'],
  ];
  return (
    <div className="seat-keys" role="dialog" aria-label="Keys">
      <div className="seat-keys-head">
        <strong>Keys</strong>
        <button type="button" className="seat-icon-btn" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Chevron({ dir }: { dir: 'left' | 'right' | 'down' }) {
  const d = dir === 'left' ? 'M10 3.5 5.5 8l4.5 4.5' : dir === 'right' ? 'M6 3.5 10.5 8 6 12.5' : 'M4 6l4 4 4-4';
  const size = dir === 'down' ? 12 : 16;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SeatIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.5 2.5v6.5h7M4.5 9v4.5M11.5 9v4.5M6.5 9l.4-3.5h4.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RulerIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="5" width="13" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.5 5v2.5M7 5v1.6M9.5 5v2.5M12 5v1.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function DistanceIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="3" cy="12" r="1.6" fill="currentColor" />
      <circle cx="13" cy="4" r="1.6" fill="currentColor" />
      <path d="M4.3 11 11.7 5" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 1.6" />
    </svg>
  );
}

function PresentIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 5.5V2.5h3M14 5.5V2.5h-3M2 10.5v3h3M14 10.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
