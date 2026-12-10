/**
 * The 3D view's seat-view controls (seat-view.ts does the work).
 *
 * Outside seat view: a small bar at the top right with "Seat view" (the main
 * action, solid) and a "Distances" toggle. Picking a seat: a banner that says
 * what to do, with Cancel. Seated: a bar at the bottom with previous / next
 * seat, which seat this is, Distances, Look ahead and Done.
 */
import type { SeatState } from './seat-view.js';
import './seat-view.css';

interface Props {
  state: SeatState;
  onEnter: () => void;
  onExit: () => void;
  onStep: (dir: 1 | -1) => void;
  onDistances: (on: boolean) => void;
  onLookAhead: () => void;
}

export function SeatViewHud({ state, onEnter, onExit, onStep, onDistances, onLookAhead }: Props) {
  const distances = (
    <button
      type="button"
      className={`seat-toggle${state.distances ? ' is-on' : ''}`}
      aria-pressed={state.distances}
      title="Show distances (M): seat to screens, stage edge and selected items; or between selected items"
      onClick={() => onDistances(!state.distances)}
    >
      <RulerIcon />
      Distances
    </button>
  );

  if (state.mode === 'seated') {
    return (
      <div className="seat-bar is-seated" role="toolbar" aria-label="Seat view">
        <div className="seat-row">
          <button type="button" className="seat-icon-btn" title="Previous seat ([)" aria-label="Previous seat" onClick={() => onStep(-1)}>
            <Chevron dir="left" />
          </button>
          <div className="seat-where" aria-live="polite">
            <strong>
              Seat {state.seat} of {state.seats}
            </strong>
            <span>{state.seatName}</span>
          </div>
          <button type="button" className="seat-icon-btn" title="Next seat (])" aria-label="Next seat" onClick={() => onStep(1)}>
            <Chevron dir="right" />
          </button>
          <span className="seat-sep" aria-hidden="true" />
          {distances}
          <button type="button" className="seat-outline" title="Turn back to the stage (R, or double-click)" onClick={onLookAhead}>
            Face stage
          </button>
          <button type="button" className="seat-primary" title="Back to the overview (Esc)" onClick={onExit}>
            Done
          </button>
        </div>
        <p className="seat-hint">Drag or scroll to look around · pinch to zoom · click another chair to sit there</p>
      </div>
    );
  }

  return (
    <>
      <div className="seat-bar is-top" role="toolbar" aria-label="Seat view and distances">
        {distances}
        {state.mode === 'pick' ? (
          <button type="button" className="seat-outline" title="Stop picking a seat (Esc)" onClick={onExit}>
            Cancel
          </button>
        ) : (
          <button type="button" className="seat-primary" title="Sit in a chair and see the room from it" onClick={onEnter}>
            <SeatIcon />
            Seat view
          </button>
        )}
      </div>
      {state.mode === 'pick' || state.hint ? (
        <div className={`seat-banner${state.mode === 'pick' ? ' is-pick' : ''}`} role="status">
          {state.mode === 'pick' ? state.hint || 'Click a chair to sit in it.' : state.hint}
        </div>
      ) : null}
    </>
  );
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={dir === 'left' ? 'M10 3.5 5.5 8l4.5 4.5' : 'M6 3.5 10.5 8 6 12.5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SeatIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M4.5 2.5v6.5h7M4.5 9v4.5M11.5 9v4.5M6.5 9l.4-3.5h4.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function RulerIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2 11.5 11.5 2 14 4.5 4.5 14z M5 8.5l1.3 1.3M7 6.5l1.3 1.3M9 4.5l1.3 1.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}
