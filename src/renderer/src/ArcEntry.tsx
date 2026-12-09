/**
 * Exact entry for the Arc tool.
 *
 * Once both ends of a curve are clicked, the third click sets the bow by eye.
 * This card is the other way to finish it: type the radius, the bow depth at
 * the middle, the finished length along the curve, or the included angle, and
 * the curve is drawn to that number exactly.
 */

import { useMemo, useState } from 'react';

import { bulgeFromEntry, describeArc, type CurveEntry } from '../../format/curve.js';
import { formatLength, parseLength, type UnitSystem } from '../../format/units.js';
import { Select } from './ui/Select.js';

interface Props {
  start: { x: number; y: number };
  end: { x: number; y: number };
  units: UnitSystem;
  onPlace: (bulge: number) => void;
}

const METHODS: Array<[CurveEntry, string]> = [
  ['radius', 'Radius'],
  ['sagitta', 'Bow depth'],
  ['arc-length', 'Arc length'],
  ['angle', 'Angle (°)'],
];

/** Screen words for the two sides of a chord: up/down for a level one, left/right for a plumb one. */
function sideWords(start: Props['start'], end: Props['end']): { right: string; left: string } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  // The right of the directed chord is (dy, -dx) in plan space, where y grows up.
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? { right: 'down', left: 'up' } : { right: 'up', left: 'down' };
  return dy > 0 ? { right: 'right', left: 'left' } : { right: 'left', left: 'right' };
}

export default function ArcEntry({ start, end, units, onPlace }: Props) {
  const [method, setMethod] = useState<CurveEntry>('radius');
  const [text, setText] = useState('');
  const [side, setSide] = useState<1 | -1>(1);
  const [major, setMajor] = useState(false);
  const words = sideWords(start, end);
  const chord = Math.hypot(end.x - start.x, end.y - start.y);

  const value = method === 'angle' ? Number(text) : parseLength(text, units);
  const bulge = useMemo(
    () => (text.trim() && value != null ? bulgeFromEntry(start, end, method, value, side, major) : null),
    [text, value, start, end, method, side, major],
  );
  const read = bulge != null ? describeArc(start, end, bulge) : null;
  const invalid = text.trim() !== '' && bulge == null;

  const place = () => {
    if (bulge != null) onPlace(bulge);
  };

  return (
    <form
      className="arc-entry"
      aria-label="Exact curve size"
      onSubmit={(event) => {
        event.preventDefault();
        place();
      }}
    >
      <span className="arc-entry-chord">Chord {formatLength(chord, units)}</span>
      <Select aria-label="Size the curve by" value={method} onChange={(event) => setMethod(event.target.value as CurveEntry)}>
        {METHODS.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </Select>
      <input
        aria-label="Curve size"
        aria-invalid={invalid}
        placeholder={method === 'angle' ? '90' : units === 'metric' ? '12 m' : "40'"}
        type="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        autoFocus
      />
      <Select aria-label="Bow direction" value={String(side)} onChange={(event) => setSide(Number(event.target.value) as 1 | -1)}>
        <option value="1">Bow {words.right}</option>
        <option value="-1">Bow {words.left}</option>
      </Select>
      {method === 'radius' && (
        <label>
          <input type="checkbox" checked={major} onChange={(event) => setMajor(event.target.checked)} /> Long way
        </label>
      )}
      <button type="submit" className="btn-primary" disabled={bulge == null}>
        Draw
      </button>
      <span className="arc-entry-readout" role="status">
        {invalid
          ? method === 'radius'
            ? `Radius must be at least ${formatLength(chord / 2, units)}`
            : 'That size cannot make this curve'
          : read?.radius
            ? `R ${formatLength(read.radius, units)} · bow ${formatLength(Math.abs(read.sagitta), units)} · arc ${formatLength(read.length, units)}`
            : 'or click on the plan to set the bow'}
      </span>
    </form>
  );
}
