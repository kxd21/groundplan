/**
 * Projector lens / throw calculator.
 *
 * Self-contained: it takes the unit system and two optional hooks (a screen
 * size handed over from the screen calculator, and a way to place the result
 * on the plan) and owns everything else, so it works the same docked in the
 * Calculate panel or in a window of its own.
 */

import { useEffect, useMemo, useState } from 'react';

import { formatLength, type UnitSystem } from '../../../format/units.js';
import {
  SCREEN_ASPECTS,
  footLamberts,
  imageSize,
  lensFit,
  rasterAtDistance,
  rasterWidthFor,
  ratioOf,
  screenFromRaster,
  shiftNeeded,
  shiftWindow,
  throwRatioFor,
  zoomReach,
  type Aspect,
  type SizeBy,
} from '../../../format/projection.js';
import { CUSTOM_PROJECTOR_ID, PROJECTORS, shiftFor, type LensModel, type ProjectorModel } from '../../../format/projector-lenses.js';
import { Dual, LengthField, Segmented, lengthOr, ratio } from './shared.js';
import './calculators.css';
import { Select } from '../ui/Select.js';

export interface ProjectionPlacement {
  projectorName: string;
  gearId?: string;
  /** Projector footprint, logical units. */
  body: { width: number; depth: number };
  /** Lens to screen surface, logical units. */
  throwDistance: number;
  screenWidth: number;
  screenHeight: number;
  aspectLabel: string;
  lensName?: string;
}

export interface ScreenSeed {
  width: number;
  aspectId: string;
  /** Changes every time the screen calculator sends a size, so a repeat send still applies. */
  key: number;
}

interface Props {
  units: UnitSystem;
  seed?: ScreenSeed | null;
  /** When present, a "Place on plan" button appears. */
  onPlace?: (placement: ProjectionPlacement) => void;
  /** Explains where the projector will go (selected screen, or a new one). */
  placeHint?: string;
}

type Mode = 'throw' | 'image';

const NATIVE_CHOICES: Array<[string, string, Aspect]> = [
  ['16:10', '16:10', { w: 16, h: 10 }],
  ['16:9', '16:9', { w: 16, h: 9 }],
  ['4:3', '4:3', { w: 4, h: 3 }],
];

const DEFAULT_LENS_RATIO = 2;

export default function LensCalculator({ units, seed, onPlace, placeHint }: Props) {
  const metric = units === 'metric';
  const [mode, setMode] = useState<Mode>('throw');
  const [projectorId, setProjectorId] = useState(PROJECTORS[0]!.id);
  const [lensId, setLensId] = useState('auto');
  const [customMin, setCustomMin] = useState('1.5');
  const [customMax, setCustomMax] = useState('2.0');
  const [customNative, setCustomNative] = useState('16:10');
  const [customLumens, setCustomLumens] = useState('20000');
  const [aspectId, setAspectId] = useState('16:9');
  const [sizeBy, setSizeBy] = useState<SizeBy>('width');
  const [size, setSize] = useState(metric ? '5m' : "16'");
  const [distance, setDistance] = useState('');
  const [bottom, setBottom] = useState(metric ? '1.5m' : "5'");
  const [lensHeight, setLensHeight] = useState('');
  const [gain, setGain] = useState('1.0');

  useEffect(() => {
    if (!seed) return;
    setAspectId(seed.aspectId);
    setSizeBy('width');
    setSize(formatLength(seed.width, units));
    setMode('throw');
  }, [seed?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const projector: ProjectorModel = useMemo(() => {
    const found = PROJECTORS.find((p) => p.id === projectorId);
    if (found) return found;
    const min = Math.max(0.1, Number(customMin) || 1.5);
    const max = Math.max(min, Number(customMax) || min);
    return {
      id: CUSTOM_PROJECTOR_ID,
      name: 'Projector',
      native: NATIVE_CHOICES.find(([id]) => id === customNative)?.[2] ?? { w: 16, h: 10 },
      resolution: '',
      lumens: Math.max(0, Number(customLumens.replace(/,/g, '')) || 0),
      body: { width: 240, depth: 300 },
      shift: { up: 0.5, down: 0.5, side: 0.2 },
      lenses: [{ id: 'custom', name: min === max ? `${min.toFixed(2)}:1 fixed` : `${min.toFixed(2)}–${max.toFixed(2)}:1 zoom`, min, max }],
      source: 'Typed by you',
    };
  }, [projectorId, customMin, customMax, customNative, customLumens]);

  const aspect = SCREEN_ASPECTS.find((a) => a.id === aspectId)?.ratio ?? { w: 16, h: 9 };

  const calc = useMemo(() => {
    const image = imageSize(sizeBy, lengthOr(size, units), aspect);
    const rasterWidth = rasterWidthFor(image, projector.native);
    const rasterHeight = rasterWidth / ratioOf(projector.native);
    const d = distance.trim() ? lengthOr(distance, units, NaN) : NaN;
    const hasDistance = Number.isFinite(d) && d > 0;
    const wanted = hasDistance ? throwRatioFor(d, rasterWidth) : NaN;

    const rows = projector.lenses.map((lens) => {
      const reach = zoomReach(rasterWidth, lens);
      const fit = hasDistance && mode === 'throw' ? lensFit(wanted, lens) : null;
      const atDistance = hasDistance ? rasterAtDistance(d, lens) : null;
      const largest = atDistance ? screenFromRaster(atDistance.largest, projector.native, aspect) : null;
      const smallest = atDistance ? screenFromRaster(atDistance.smallest, projector.native, aspect) : null;
      return { lens, reach, fit, largest, smallest };
    });

    let chosen: (typeof rows)[number] | undefined;
    if (lensId !== 'auto') chosen = rows.find((r) => r.lens.id === lensId);
    if (!chosen && hasDistance && mode === 'throw') chosen = rows.find((r) => r.fit?.ok);
    if (!chosen) chosen = rows.find((r) => r.lens.min <= DEFAULT_LENS_RATIO && r.lens.max > DEFAULT_LENS_RATIO) ?? rows[0];

    const lens = chosen?.lens;
    const placeDistance =
      hasDistance && (mode === 'image' || chosen?.fit?.ok)
        ? d
        : lens
          ? rasterWidth * ((lens.min + lens.max) / 2)
          : NaN;

    // Image the chosen lens makes at the distance (image mode).
    const imageAtDistance = mode === 'image' && hasDistance && chosen?.largest && chosen.smallest ? { largest: chosen.largest, smallest: chosen.smallest } : null;

    // Lens shift: use the image this setup would actually make.
    const shiftImage = imageAtDistance ? imageAtDistance.largest : image;
    const shiftRasterWidth = rasterWidthFor(shiftImage, projector.native);
    const shiftRaster = { width: shiftRasterWidth, height: shiftRasterWidth / ratioOf(projector.native) };
    const centre = lengthOr(bottom, units) + shiftImage.height / 2;
    const limits = shiftFor(projector, lens);
    const window = shiftWindow(centre, shiftRaster, limits);
    const lh = lensHeight.trim() ? lengthOr(lensHeight, units, NaN) : NaN;
    const needed = Number.isFinite(lh) ? shiftNeeded(lh, centre, shiftRaster.height) : NaN;
    const shiftOk = !Number.isFinite(needed) || (needed <= limits.up + 1e-6 && -needed <= limits.down + 1e-6);

    const fl = footLamberts(projector.lumens, shiftImage, Math.max(0.1, Number(gain) || 1));

    return { image, rasterWidth, rasterHeight, hasDistance, d, wanted, rows, chosen, lens, placeDistance, imageAtDistance, window, limits, needed, shiftOk, fl, shiftImage };
  }, [sizeBy, size, units, aspect, projector, distance, lensId, mode, bottom, lensHeight, gain]);

  const nativeLabel = `${projector.native.w}:${projector.native.h}`;
  const fillsBy = calc.rasterWidth > calc.image.width + 0.5 ? 'height' : 'width';

  return (
    <div className="av-calc" data-calculator="lens">
      <Segmented
        label="Solve for"
        value={mode}
        options={[
          ['throw', 'Throw distance'],
          ['image', 'Image size'],
        ]}
        onChange={setMode}
      />

      <div className="calc-fields two">
        <label className="calc-field">
          <span>Projector</span>
          <Select
            value={projectorId}
            onChange={(event) => {
              setProjectorId(event.target.value);
              setLensId('auto');
            }}
          >
            {PROJECTORS.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
            <option value={CUSTOM_PROJECTOR_ID}>Other (type the lens ratio)</option>
          </Select>
        </label>
        <label className="calc-field">
          <span>Lens</span>
          <Select value={lensId} onChange={(event) => setLensId(event.target.value)}>
            <option value="auto">{calc.hasDistance && mode === 'throw' ? 'Best fit for the distance' : 'Standard zoom'}</option>
            {projector.lenses.map((lens) => (
              <option key={lens.id} value={lens.id}>{lensLabel(lens)}</option>
            ))}
          </Select>
        </label>
      </div>

      {projectorId === CUSTOM_PROJECTOR_ID && (
        <div className="calc-fields three">
          <label className="calc-field"><span>Throw min</span><input inputMode="decimal" value={customMin} onChange={(e) => setCustomMin(e.target.value)} /><em>:1</em></label>
          <label className="calc-field"><span>Throw max</span><input inputMode="decimal" value={customMax} onChange={(e) => setCustomMax(e.target.value)} /><em>:1</em></label>
          <label className="calc-field"><span>Lumens</span><input inputMode="numeric" value={customLumens} onChange={(e) => setCustomLumens(e.target.value)} /></label>
          <div className="calc-field calc-span">
            <span>Projector native aspect</span>
            <Segmented label="Native aspect" value={customNative} options={NATIVE_CHOICES.map(([id, text]) => [id, text] as [string, string])} onChange={setCustomNative} />
          </div>
        </div>
      )}

      <div className="calc-field">
        <span>Screen aspect</span>
        <Segmented label="Screen aspect" value={aspectId} options={SCREEN_ASPECTS.slice(0, 4).map((a) => [a.id, a.label] as [string, string])} onChange={setAspectId} />
      </div>

      {mode === 'throw' ? (
        <>
          <div className="calc-fields two">
            <div className="calc-field">
              <span>Size by</span>
              <Segmented label="Size by" value={sizeBy} options={[['width', 'Width'], ['diagonal', 'Diag'], ['height', 'Height']]} onChange={setSizeBy} />
            </div>
            <LengthField label={`Image ${sizeBy}`} value={size} onChange={setSize} units={units} />
          </div>
          <LengthField label="Lens to screen (optional)" value={distance} onChange={setDistance} units={units} placeholder="Check a position" />
        </>
      ) : (
        <LengthField label="Lens to screen" value={distance} onChange={setDistance} units={units} placeholder={metric ? 'e.g. 12m' : "e.g. 40'"} />
      )}

      <div className="calc-results">
        {mode === 'throw' ? (
          <>
            <article className="is-hero">
              <small>{calc.lens ? lensLabel(calc.lens) : 'Lens'}</small>
              <strong>
                {calc.lens && calc.lens.min === calc.lens.max ? (
                  <Dual value={calc.chosen!.reach.near} units={units} />
                ) : (
                  <>{formatLength(calc.chosen?.reach.near ?? NaN, units)} – {formatLength(calc.chosen?.reach.far ?? NaN, units)}</>
                )}
              </strong>
              <span>lens to screen, wide to tele</span>
            </article>
            <article className={calc.hasDistance && !calc.chosen?.fit?.ok ? 'is-warning' : ''}>
              <small>Throw ratio needed</small>
              <strong>{calc.hasDistance ? ratio(calc.wanted) : '—'}</strong>
              <span>
                {!calc.hasDistance
                  ? 'add a distance to check it'
                  : calc.chosen?.fit?.ok
                    ? `${Math.round((calc.chosen.fit.zoom ?? 0) * 100)}% into the zoom`
                    : calc.chosen?.fit?.reason ?? ''}
              </span>
            </article>
            <article>
              <small>Image</small>
              <strong>{formatLength(calc.image.width, units)} × {formatLength(calc.image.height, units)}</strong>
              <span>{formatLength(calc.image.diagonal, units)} diagonal</span>
            </article>
            <article>
              <small>Projector raster</small>
              <strong>{formatLength(calc.rasterWidth, units)} wide</strong>
              <span>{nativeLabel} chip fills the screen by {fillsBy}</span>
            </article>
          </>
        ) : (
          <>
            <article className={`is-hero${calc.hasDistance ? '' : ' is-empty'}`}>
              <small>{calc.lens ? lensLabel(calc.lens) : 'Lens'}</small>
              <strong>
                {calc.imageAtDistance
                  ? calc.lens && calc.lens.min === calc.lens.max
                    ? `${formatLength(calc.imageAtDistance.largest.width, units)} wide`
                    : `${formatLength(calc.imageAtDistance.smallest.width, units)} – ${formatLength(calc.imageAtDistance.largest.width, units)}`
                  : '—'}
              </strong>
              <span>{calc.hasDistance ? `${aspectId} image width, tele to wide` : 'enter the lens-to-screen distance'}</span>
            </article>
            <article>
              <small>Largest image</small>
              <strong>{calc.imageAtDistance ? `${formatLength(calc.imageAtDistance.largest.width, units)} × ${formatLength(calc.imageAtDistance.largest.height, units)}` : '—'}</strong>
              <span>{calc.imageAtDistance ? `${formatLength(Math.hypot(calc.imageAtDistance.largest.width, calc.imageAtDistance.largest.height), units)} diagonal` : 'at full wide'}</span>
            </article>
            <article>
              <small>Smallest image</small>
              <strong>{calc.imageAtDistance ? `${formatLength(calc.imageAtDistance.smallest.width, units)} × ${formatLength(calc.imageAtDistance.smallest.height, units)}` : '—'}</strong>
              <span>{calc.imageAtDistance ? `${formatLength(Math.hypot(calc.imageAtDistance.smallest.width, calc.imageAtDistance.smallest.height), units)} diagonal` : 'at full tele'}</span>
            </article>
          </>
        )}
      </div>

      <section className="calc-lens-table" aria-label={`${projector.name} lenses`}>
        <header>
          <strong>{projectorId === CUSTOM_PROJECTOR_ID ? 'Your lens' : `${projector.name} lenses`}</strong>
          <span>{mode === 'throw' ? `throw for a ${formatLength(calc.image.width, units)} ${aspectId} image` : calc.hasDistance ? `image width from ${formatLength(calc.d, units)}` : 'enter a distance'}</span>
        </header>
        {calc.rows.map((row) => {
          const active = row.lens.id === calc.lens?.id;
          const state = row.fit ? (row.fit.ok ? 'fits' : 'no') : '';
          return (
            <button
              type="button"
              key={row.lens.id}
              className={`${active ? 'is-active' : ''}${state === 'fits' ? ' is-fit' : ''}${state === 'no' ? ' is-out' : ''}`}
              onClick={() => setLensId(row.lens.id)}
              aria-pressed={active}
            >
              <span className="calc-lens-name">
                {row.lens.name}
                <em>{row.lens.partNumber ? `${row.lens.partNumber} · ` : ''}{row.lens.min === row.lens.max ? ratio(row.lens.min) : `${row.lens.min.toFixed(2)}–${row.lens.max.toFixed(2)}:1`}</em>
              </span>
              <span className="calc-lens-range">
                {mode === 'throw'
                  ? row.lens.min === row.lens.max
                    ? formatLength(row.reach.near, units)
                    : `${formatLength(row.reach.near, units)} – ${formatLength(row.reach.far, units)}`
                  : row.largest && row.smallest
                    ? row.lens.min === row.lens.max
                      ? formatLength(row.largest.width, units)
                      : `${formatLength(row.smallest.width, units)} – ${formatLength(row.largest.width, units)}`
                    : '—'}
                {state && <b>{state === 'fits' ? '✓' : '✕'}</b>}
              </span>
            </button>
          );
        })}
      </section>

      <h3 className="calc-subhead">Lens shift and height</h3>
      <div className="calc-fields two">
        <LengthField label="Image bottom above floor" value={bottom} onChange={setBottom} units={units} />
        <LengthField label="Lens height (optional)" value={lensHeight} onChange={setLensHeight} units={units} placeholder="e.g. on a riser" />
      </div>
      <div className="calc-results">
        <article className={calc.shiftOk ? '' : 'is-warning'}>
          <small>Lens height range</small>
          <strong>{formatLength(calc.window.lensLow, units)} – {formatLength(calc.window.lensHigh, units)}</strong>
          <span>
            {Number.isFinite(calc.needed)
              ? calc.shiftOk
                ? `needs ${Math.round(Math.abs(calc.needed) * 100)}% ${calc.needed >= 0 ? 'up' : 'down'} shift`
                : `${Math.round(Math.abs(calc.needed) * 100)}% ${calc.needed >= 0 ? 'up' : 'down'} shift is past the lens`
              : `centered at ${formatLength(calc.window.centred, units)}; shift +${Math.round(calc.limits.up * 100)}% / −${Math.round(calc.limits.down * 100)}%`}
          </span>
        </article>
        <article>
          <small>Side to side</small>
          <strong>± {formatLength(calc.window.lensSide, units)}</strong>
          <span>lens off the image center (±{Math.round(calc.limits.side * 100)}%)</span>
        </article>
        <article>
          <small>Brightness</small>
          <strong>{Math.round(calc.fl).toLocaleString()} fL</strong>
          <span>
            {projector.lumens.toLocaleString()} lm on {Math.round((calc.shiftImage.width / 120) * (calc.shiftImage.height / 120))} ft² ·{' '}
            <label className="calc-inline">gain <input inputMode="decimal" value={gain} onChange={(e) => setGain(e.target.value)} aria-label="Screen gain" /></label>
          </span>
        </article>
      </div>

      {onPlace && (
        <div className="calc-place">
          <button
            type="button"
            className="calc-primary"
            disabled={!Number.isFinite(calc.placeDistance) || calc.placeDistance <= 0}
            onClick={() =>
              onPlace({
                projectorName: projector.name,
                gearId: projector.gearId,
                body: projector.body,
                throwDistance: calc.placeDistance,
                screenWidth: calc.shiftImage.width,
                screenHeight: calc.shiftImage.height,
                aspectLabel: aspectId,
                lensName: calc.lens ? lensLabel(calc.lens) : undefined,
              })
            }
          >
            Place projector at {formatLength(calc.placeDistance, units)}
          </button>
          {placeHint && <p>{placeHint}</p>}
        </div>
      )}

      <p className="calc-caution">
        Throw ratios are for this projector's chip ({projector.source}). Lens shift varies by lens and shrinks when both axes are used; check the
        manufacturer's calculator before you hang it. Brightness: aim for 15–25 fL in a dark room and 50+ with house lights up.
      </p>
    </div>
  );
}

function lensLabel(lens: LensModel): string {
  const r = lens.min === lens.max ? `${lens.min.toFixed(2)}:1` : `${lens.min.toFixed(2)}–${lens.max.toFixed(2)}:1`;
  return lens.partNumber ? `${lens.partNumber} (${r})` : lens.name.includes(':1') ? lens.name : `${lens.name} (${r})`;
}
