import { useState } from 'react';

import ColumnsPanel from './ColumnsPanel.js';
import RoomPanel from './RoomPanel.js';
import './curves-columns.css';
import type { Doc } from './App.js';
import { IconDrawPolygon, IconRuler } from './icons.js';
import type { WallEditGesture, WallEditSession } from './wall-edit.js';

export type RoomWorkspaceFocus = 'walls' | 'room';

interface Props {
  open: boolean;
  focus?: RoomWorkspaceFocus;
  doc: Doc;
  onDoc: (doc: Doc) => void;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
  onSelect: (ids: number[]) => void;
  drawingRoomOutline: boolean;
  onDrawRoomOutline: () => void;
  onRoomAuthored?: () => void | Promise<void>;
  onWallEditChange?: (session: WallEditSession | null) => void;
  wallPickIndex?: number | null;
  wallEditGesture?: WallEditGesture;
  onWallEditGestureChange?: (action: WallEditGesture) => void;
  onClose: () => void;
}

/**
 * Dedicated dock for room layout and wall editing while the plan stays
 * interactive — whole-room size/add-cut plus per-wall numeric edits.
 * Live gestures (Push / Curve / Length) live in the top toolbar.
 */
export default function RoomRefineWorkspace({
  open,
  focus = 'room',
  doc,
  onDoc,
  onStatus,
  onError,
  onSelect,
  drawingRoomOutline,
  onDrawRoomOutline,
  onRoomAuthored,
  onWallEditChange,
  wallPickIndex = null,
  wallEditGesture = 'push',
  onWallEditGestureChange,
  onClose,
}: Props) {
  // Columns get their own section: they are objects on the plan rather than
  // part of the room outline, and the wall tools above do not apply to them.
  const [section, setSection] = useState<'room' | 'columns'>('room');

  if (!open) return null;

  return (
    <aside className="room-refine-workspace has-sections" aria-label="Room layout workspace">
      <header className="room-refine-header">
        <span className="room-refine-mark" aria-hidden>
          <IconDrawPolygon size={18} />
        </span>
        <div className="room-refine-title">
          <small>Workspace</small>
          <strong>Room layout</strong>
          <span title={doc.name}>{doc.name.replace(/\.[^.]+$/, '')}</span>
        </div>
        <span className={`inspector-access${doc.editable ? '' : ' is-readonly'}`}>
          {doc.editable ? 'Editable' : 'Read only'}
        </span>
        <button
          type="button"
          className="room-refine-close"
          onClick={onClose}
          aria-label="Close room layout workspace"
          title="Close room layout workspace (Esc)"
        >
          ×
        </button>
      </header>

      <div className="room-refine-sections seg tabs" role="tablist" aria-label="Room layout sections">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'room'}
          className={section === 'room' ? 'active' : ''}
          onClick={() => setSection('room')}
        >
          Room &amp; walls
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'columns'}
          className={section === 'columns' ? 'active' : ''}
          onClick={() => setSection('columns')}
        >
          Columns
        </button>
      </div>

      <div className="room-refine-guide" role="note">
        <IconRuler size={14} />
        <p>
          {section === 'columns'
            ? 'Pick a column to see its exact size, position and clearance, or add one or a whole grid.'
            : focus === 'walls'
              ? 'Use Push / Curve / Length in the top bar, then drag the wall handle on the plan. Curve shows radius and arc length as you drag.'
              : 'Resize the whole room or add/cut area, then drag walls on the plan.'}
        </p>
      </div>

      <div className="room-refine-body">
        {section === 'columns' ? (
          <ColumnsPanel doc={doc} onDoc={onDoc} onStatus={onStatus} onError={onError} onSelect={onSelect} />
        ) : (
          <RoomPanel
            mode="refine"
            workspaceFocus={focus}
            doc={doc}
            onDoc={onDoc}
            onStatus={onStatus}
            onError={onError}
            onSelect={onSelect}
            drawingRoomOutline={drawingRoomOutline}
            onDrawRoomOutline={onDrawRoomOutline}
            onRoomAuthored={onRoomAuthored}
            onWallEditChange={onWallEditChange}
            wallPickIndex={wallPickIndex}
            preferredWallAction={wallEditGesture}
            onPreferredWallActionChange={onWallEditGestureChange}
          />
        )}
      </div>
    </aside>
  );
}
