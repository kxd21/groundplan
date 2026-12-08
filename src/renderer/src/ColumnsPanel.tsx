/**
 * Columns: every column on the plan with its exact size, position, turn and
 * the clear floor it leaves to the nearest wall — and the fields to change any
 * of them, add one, or set out a whole structural grid at a bay spacing.
 *
 * Positions are given from the room's left and top walls, the way a venue spec
 * sheet locates columns ("C-3, 30' from the north wall"), and fall back to plan
 * coordinates when the plan has no room outline. Every field is typed text
 * (`2'`, `24"`, `61cm`) and is applied exactly; nothing here is rounded to a
 * grid.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ColumnShape } from '../../format/columns.js';
import type { ColumnView, ColumnsView } from '../../main/columns-view.js';
import { formatArea, formatLength, parseLength, type UnitSystem } from '../../format/units.js';
import type { Doc } from './App.js';
import { IconPlus, IconTrash } from './icons.js';

const api = window.groundplan;

const FT = 120;
const IN = 10;

interface Props {
  doc: Doc;
  onDoc: (doc: Doc) => void;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
  onSelect: (ids: number[]) => void;
}

type ShapeChoice = ColumnShape;

const SHAPES: Array<[ShapeChoice, string, string]> = [
  ['rect', 'Square / rect', 'Square or rectangular column'],
  ['round', 'Round', 'Circular column'],
  ['polygon', 'Polygon', 'Octagonal or other regular polygon'],
];

function describe(column: ColumnView, units: UnitSystem): string {
  const size =
    column.shape === 'round'
      ? `${formatLength(column.width, units)} round`
      : column.shape === 'polygon'
        ? `${formatLength(column.width, units)} ${column.sides}-sided`
        : `${formatLength(column.width, units)} × ${formatLength(column.depth, units)}`;
  const turn = column.rotation && column.shape !== 'round' ? ` · ${round(column.rotation)}°` : '';
  return `${size}${turn}`;
}

function round(value: number, places = 2): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

/** A typed length that keeps its text while it is mid-edit. */
function useLengthText(units: UnitSystem): {
  text: string;
  setText: (text: string) => void;
  setValue: (value: number) => void;
  value: number | null;
} {
  const [text, setText] = useState('');
  const value = text.trim() ? parseLength(text, units) : null;
  return {
    text,
    setText,
    setValue: (v: number) => setText(formatLength(v, units)),
    value,
  };
}

function LengthInput({
  id,
  label,
  field,
  units,
  disabled,
  hint,
}: {
  id: string;
  label: string;
  field: ReturnType<typeof useLengthText>;
  units: UnitSystem;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={field.text}
        disabled={disabled}
        placeholder={units === 'metric' ? 'e.g. 60cm' : 'e.g. 2\' or 24"'}
        aria-invalid={field.text.trim() !== '' && field.value == null}
        onChange={(event) => field.setText(event.target.value)}
      />
      {hint ? <small className="field-hint">{hint}</small> : null}
    </div>
  );
}

export default function ColumnsPanel({ doc, onDoc, onStatus, onError, onSelect }: Props) {
  const [view, setView] = useState<ColumnsView | null>(null);
  const [units, setUnits] = useState<UnitSystem>('imperial');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = doc.editable;

  const refresh = useCallback(async () => {
    try {
      const [next, model] = await Promise.all([api.columns(), api.planModel()]);
      setView(next);
      if (model?.units) setUnits(model.units);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  }, [onError]);

  useEffect(() => {
    void refresh();
  }, [refresh, doc.revision, doc.path]);

  const columns = view?.columns ?? [];
  const room = view?.room ?? null;
  const selected = columns.find((c) => c.id === selectedId) ?? null;

  // Positions are offered from the room's left and top walls when there is a
  // room, otherwise as plan coordinates. Plan y grows upward, so "from top" is
  // measured down from the room's highest edge.
  const fromLeft = useCallback((x: number) => (room ? x - room.minX : x), [room]);
  const fromTop = useCallback((y: number) => (room ? room.maxY - y : y), [room]);
  const toX = useCallback((left: number) => (room ? room.minX + left : left), [room]);
  const toY = useCallback((top: number) => (room ? room.maxY - top : top), [room]);
  const xLabel = room ? 'From left wall' : 'X';
  const yLabel = room ? 'From top wall' : 'Y';

  // ---- Editing the selected column ----------------------------------------
  const [editName, setEditName] = useState('');
  const [editShape, setEditShape] = useState<ShapeChoice>('rect');
  const [editSides, setEditSides] = useState('8');
  const [editRotation, setEditRotation] = useState('0');
  const editWidth = useLengthText(units);
  const editDepth = useLengthText(units);
  const editX = useLengthText(units);
  const editY = useLengthText(units);

  const loadEditor = useCallback(
    (column: ColumnView) => {
      setEditName(column.name);
      setEditShape(column.shape === 'custom' ? 'rect' : column.shape);
      setEditSides(String(column.sides ?? 8));
      setEditRotation(String(round(column.rotation, 4)));
      editWidth.setValue(column.width);
      editDepth.setValue(column.depth);
      editX.setValue(fromLeft(column.x));
      editY.setValue(fromTop(column.y));
    },
    // The setters are stable in effect; their identities are not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fromLeft, fromTop, units],
  );

  const selectedKey = selected
    ? `${selected.id}:${selected.width}:${selected.depth}:${selected.x}:${selected.y}:${selected.rotation}:${selected.shape}:${selected.name}`
    : '';
  useEffect(() => {
    if (selected) loadEditor(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, units]);

  const pick = (column: ColumnView) => {
    setSelectedId(column.id);
    onSelect([column.id]);
  };

  const apply = async (label: string, call: () => Promise<{ ok: boolean; reason?: string; created?: number[]; doc?: unknown }>) => {
    if (!editable) return;
    setBusy(true);
    try {
      const reply = await call();
      if (!reply.ok) {
        onError(reply.reason ?? `${label} failed`);
        return;
      }
      if (reply.doc) onDoc(reply.doc as Doc);
      if (reply.created?.length) {
        if (reply.created.length === 1) setSelectedId(reply.created[0]!);
        onSelect(reply.created);
      }
      onStatus(label);
      await refresh();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const editPatch = () => {
    if (!selected) return null;
    const rotation = Number(editRotation);
    const sides = Math.round(Number(editSides));
    if (editWidth.value == null || !(editWidth.value > 0)) return 'Enter the column width';
    if (editShape === 'rect' && (editDepth.value == null || !(editDepth.value > 0))) return 'Enter the column depth';
    if (editX.value == null || editY.value == null) return `Enter the ${room ? 'distances from the walls' : 'position'}`;
    if (!Number.isFinite(rotation)) return 'Enter the rotation in degrees';
    if (editShape === 'polygon' && !(sides >= 3 && sides <= 24)) return 'A polygon column has 3 to 24 sides';
    return {
      name: editName.trim() || selected.name,
      shape: editShape,
      width: editWidth.value,
      depth: editShape === 'rect' ? editDepth.value! : editWidth.value,
      sides: editShape === 'polygon' ? sides : undefined,
      x: toX(editX.value),
      y: toY(editY.value),
      rotation: editShape === 'round' ? 0 : rotation,
    };
  };

  const applyEdit = () => {
    const patch = editPatch();
    if (!patch) return;
    if (typeof patch === 'string') {
      onError(patch);
      return;
    }
    // A shape a custom column never had is only sent when the user changed it.
    const sendShape = selected!.shape !== 'custom' || editShape !== 'rect' ? patch.shape : undefined;
    void apply(`${patch.name} updated`, () => api.columnUpdate([selected!.id], { ...patch, shape: sendShape }));
  };

  const sameName = selected ? columns.filter((c) => c.name === selected.name) : [];
  const applySizeToAll = (scope: 'same-name' | 'all') => {
    const patch = editPatch();
    if (!patch || typeof patch === 'string') {
      if (patch) onError(patch);
      return;
    }
    const targets = (scope === 'all' ? columns : sameName).map((c) => c.id);
    // Size, shape and turn only: each column stays where it is.
    void apply(`Resized ${targets.length} column${targets.length === 1 ? '' : 's'}`, () =>
      api.columnUpdate(targets, {
        shape: patch.shape,
        width: patch.width,
        depth: patch.depth,
        sides: patch.sides,
        rotation: patch.rotation,
      }),
    );
  };

  // ---- Adding ---------------------------------------------------------------
  const [addShape, setAddShape] = useState<ShapeChoice>('round');
  const [addName, setAddName] = useState('Column');
  const [addSides, setAddSides] = useState('8');
  const [addRotation, setAddRotation] = useState('0');
  const addWidth = useLengthText(units);
  const addDepth = useLengthText(units);
  const addX = useLengthText(units);
  const addY = useLengthText(units);
  const [gridOn, setGridOn] = useState(false);
  const [gridCols, setGridCols] = useState('4');
  const [gridRows, setGridRows] = useState('2');
  const gridSpacingX = useLengthText(units);
  const gridSpacingY = useLengthText(units);

  // Sensible starting values the first time the panel has a room to measure.
  const roomKey = !view ? 'loading' : room ? `${room.minX}:${room.minY}:${room.maxX}:${room.maxY}` : 'none';
  useEffect(() => {
    // Wait for the first measurement, or the position fields start at 0 and
    // never learn where the room's middle is.
    if (!view) return;
    if (!addWidth.text) addWidth.setValue(24 * IN);
    if (!addDepth.text) addDepth.setValue(24 * IN);
    if (!gridSpacingX.text) gridSpacingX.setValue(30 * FT);
    if (!gridSpacingY.text) gridSpacingY.setValue(30 * FT);
    if (room && !addX.text) addX.setValue((room.maxX - room.minX) / 2);
    if (room && !addY.text) addY.setValue((room.maxY - room.minY) / 2);
    if (!room && !addX.text) addX.setValue(0);
    if (!room && !addY.text) addY.setValue(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomKey, units]);

  const addSpec = () => {
    const rotation = Number(addRotation);
    const sides = Math.round(Number(addSides));
    if (addWidth.value == null || !(addWidth.value > 0)) return 'Enter the column width';
    if (addShape === 'rect' && (addDepth.value == null || !(addDepth.value > 0))) return 'Enter the column depth';
    if (addX.value == null || addY.value == null) return `Enter the ${room ? 'distances from the walls' : 'position'}`;
    if (!Number.isFinite(rotation)) return 'Enter the rotation in degrees';
    if (addShape === 'polygon' && !(sides >= 3 && sides <= 24)) return 'A polygon column has 3 to 24 sides';
    return {
      name: addName.trim() || 'Column',
      shape: addShape,
      width: addWidth.value,
      depth: addShape === 'rect' ? addDepth.value! : undefined,
      sides: addShape === 'polygon' ? sides : undefined,
      x: toX(addX.value),
      y: toY(addY.value),
      rotation: addShape === 'round' ? 0 : rotation,
    };
  };

  const add = () => {
    const spec = addSpec();
    if (typeof spec === 'string') {
      onError(spec);
      return;
    }
    if (!gridOn) {
      void apply(`Added ${spec.name}`, () => api.columnAdd(spec));
      return;
    }
    const cols = Math.floor(Number(gridCols));
    const rows = Math.floor(Number(gridRows));
    if (!(cols >= 1 && rows >= 1)) {
      onError('Enter how many columns across and rows down');
      return;
    }
    if ((cols > 1 && gridSpacingX.value == null) || (rows > 1 && gridSpacingY.value == null)) {
      onError('Enter the bay spacing between column centres');
      return;
    }
    // Rows run down the sheet, which is toward smaller y.
    void apply(`Added a ${cols} × ${rows} column grid`, () =>
      api.columnGrid({
        ...spec,
        columns: cols,
        rows,
        spacingX: gridSpacingX.value ?? 0,
        spacingY: -(gridSpacingY.value ?? 0),
      }),
    );
  };

  const summary = useMemo(() => {
    if (!columns.length) return 'No columns on this plan yet.';
    const tightest = columns.reduce<ColumnView | null>(
      (best, c) => (c.clearance != null && (!best || (best.clearance ?? Infinity) > c.clearance) ? c : best),
      null,
    );
    return `${columns.length} column${columns.length === 1 ? '' : 's'}${
      tightest?.clearance != null ? ` · tightest ${formatLength(tightest.clearance, units)} to a wall` : ''
    }`;
  }, [columns, units]);

  const shapeTabs = (value: ShapeChoice, set: (shape: ShapeChoice) => void, name: string) => (
    <div className="seg tabs" role="radiogroup" aria-label={name}>
      {SHAPES.map(([id, label, title]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          className={value === id ? 'active' : ''}
          title={title}
          disabled={!editable}
          onClick={() => set(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="columns-panel" aria-label="Columns">
      <div className="room-edit-card">
        <div className="room-edit-card-title">
          <strong>Columns on this plan</strong>
          <small>{summary}</small>
        </div>
        {columns.length > 0 && (
          <ul className="columns-list" aria-label="Columns">
            {columns.map((column, index) => (
              <li key={column.id}>
                <button
                  type="button"
                  className={column.id === selectedId ? 'active' : ''}
                  aria-pressed={column.id === selectedId}
                  onClick={() => pick(column)}
                >
                  <span className="columns-list-name">
                    {index + 1}. {column.name}
                  </span>
                  <span className="columns-list-meta">
                    {describe(column, units)}
                    {column.clearance != null
                      ? ` · ${formatLength(column.clearance, units)} clear to wall ${column.nearestWall}`
                      : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected && (
        <div className="room-edit-card is-prominent">
          <div className="room-edit-card-title">
            <strong>Edit {selected.name}</strong>
            <small>
              Area {formatArea(selected.area, units)}
              {selected.clearance != null ? ` · ${formatLength(selected.clearance, units)} clear to wall ${selected.nearestWall}` : ''}
              {selected.shape === 'custom' ? ' · custom outline: size and turn keep it, a shape redraws it' : ''}
            </small>
          </div>
          <div className="field">
            <label htmlFor="column-edit-name">Name</label>
            <input
              id="column-edit-name"
              type="text"
              value={editName}
              disabled={!editable}
              onChange={(event) => setEditName(event.target.value)}
            />
          </div>
          {shapeTabs(editShape, setEditShape, 'Column shape')}
          <div className="field-row">
            <LengthInput
              id="column-edit-width"
              label={editShape === 'round' ? 'Diameter' : editShape === 'polygon' ? 'Across flats' : 'Width'}
              field={editWidth}
              units={units}
              disabled={!editable}
            />
            {editShape === 'rect' && (
              <LengthInput id="column-edit-depth" label="Depth" field={editDepth} units={units} disabled={!editable} />
            )}
            {editShape === 'polygon' && (
              <div className="field">
                <label htmlFor="column-edit-sides">Sides</label>
                <input
                  id="column-edit-sides"
                  type="number"
                  min={3}
                  max={24}
                  value={editSides}
                  disabled={!editable}
                  onChange={(event) => setEditSides(event.target.value)}
                />
              </div>
            )}
          </div>
          <div className="field-row">
            <LengthInput id="column-edit-x" label={`${xLabel} (to centre)`} field={editX} units={units} disabled={!editable} />
            <LengthInput id="column-edit-y" label={`${yLabel} (to centre)`} field={editY} units={units} disabled={!editable} />
          </div>
          {editShape !== 'round' && (
            <div className="field">
              <label htmlFor="column-edit-rotation">Rotation (degrees)</label>
              <input
                id="column-edit-rotation"
                type="number"
                step="any"
                value={editRotation}
                disabled={!editable}
                onChange={(event) => setEditRotation(event.target.value)}
              />
            </div>
          )}
          <div className="actions-row room-edit-actions">
            <button type="button" className="btn-solid" disabled={!editable || busy} onClick={applyEdit}>
              Apply
            </button>
            <button
              type="button"
              className="btn-outline"
              disabled={!editable || busy}
              onClick={() =>
                void apply(`${selected.name} removed`, () => api.columnDelete([selected.id])).then(() =>
                  setSelectedId(null),
                )
              }
              title="Delete this column"
            >
              <IconTrash size={13} /> Delete
            </button>
          </div>
          {columns.length > 1 && (
            <div className="actions-row room-edit-actions">
              {sameName.length > 1 && sameName.length < columns.length && (
                <button type="button" disabled={!editable || busy} onClick={() => applySizeToAll('same-name')}>
                  Size all {sameName.length} “{selected.name}”
                </button>
              )}
              <button type="button" disabled={!editable || busy} onClick={() => applySizeToAll('all')}>
                Size all {columns.length} columns like this
              </button>
            </div>
          )}
        </div>
      )}

      <div className="room-edit-card">
        <div className="room-edit-card-title">
          <strong>{gridOn ? 'Add a column grid' : 'Add a column'}</strong>
          <small>
            {room
              ? 'Measured from the room’s left and top walls to the column centre.'
              : 'This plan has no room outline, so positions are plan coordinates.'}
          </small>
        </div>
        <div className="field">
          <label htmlFor="column-add-name">Name</label>
          <input
            id="column-add-name"
            type="text"
            value={addName}
            disabled={!editable}
            onChange={(event) => setAddName(event.target.value)}
          />
        </div>
        {shapeTabs(addShape, setAddShape, 'New column shape')}
        <div className="field-row">
          <LengthInput
            id="column-add-width"
            label={addShape === 'round' ? 'Diameter' : addShape === 'polygon' ? 'Across flats' : 'Width'}
            field={addWidth}
            units={units}
            disabled={!editable}
          />
          {addShape === 'rect' && (
            <LengthInput id="column-add-depth" label="Depth" field={addDepth} units={units} disabled={!editable} />
          )}
          {addShape === 'polygon' && (
            <div className="field">
              <label htmlFor="column-add-sides">Sides</label>
              <input
                id="column-add-sides"
                type="number"
                min={3}
                max={24}
                value={addSides}
                disabled={!editable}
                onChange={(event) => setAddSides(event.target.value)}
              />
            </div>
          )}
        </div>
        <div className="field-row">
          <LengthInput
            id="column-add-x"
            label={gridOn ? `${xLabel} (first column)` : `${xLabel} (to centre)`}
            field={addX}
            units={units}
            disabled={!editable}
          />
          <LengthInput
            id="column-add-y"
            label={gridOn ? `${yLabel} (first column)` : `${yLabel} (to centre)`}
            field={addY}
            units={units}
            disabled={!editable}
          />
        </div>
        {addShape !== 'round' && (
          <div className="field">
            <label htmlFor="column-add-rotation">Rotation (degrees)</label>
            <input
              id="column-add-rotation"
              type="number"
              step="any"
              value={addRotation}
              disabled={!editable}
              onChange={(event) => setAddRotation(event.target.value)}
            />
          </div>
        )}
        <label className="check-row">
          <input type="checkbox" checked={gridOn} disabled={!editable} onChange={(event) => setGridOn(event.target.checked)} />
          <span>Set out a grid of columns at a bay spacing</span>
        </label>
        {gridOn && (
          <>
            <div className="field-row">
              <div className="field">
                <label htmlFor="column-grid-cols">Across</label>
                <input
                  id="column-grid-cols"
                  type="number"
                  min={1}
                  max={40}
                  value={gridCols}
                  disabled={!editable}
                  onChange={(event) => setGridCols(event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="column-grid-rows">Down</label>
                <input
                  id="column-grid-rows"
                  type="number"
                  min={1}
                  max={40}
                  value={gridRows}
                  disabled={!editable}
                  onChange={(event) => setGridRows(event.target.value)}
                />
              </div>
            </div>
            <div className="field-row">
              <LengthInput id="column-grid-spacing-x" label="Bay across (centres)" field={gridSpacingX} units={units} disabled={!editable} />
              <LengthInput id="column-grid-spacing-y" label="Bay down (centres)" field={gridSpacingY} units={units} disabled={!editable} />
            </div>
          </>
        )}
        <div className="actions-row room-edit-actions">
          <button type="button" className="btn-solid" disabled={!editable || busy} onClick={add}>
            <IconPlus size={13} /> {gridOn ? 'Add grid' : 'Add column'}
          </button>
        </div>
      </div>
    </div>
  );
}
