/**
 * Screen size and viewing-distance calculator.
 *
 * Self-contained like the lens calculator: it reads the unit system and, when
 * the plan has a room, its depth as the first guess at the farthest seat.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import { formatLength, type UnitSystem } from '../../../format/units.js';
import {
  SCREEN_ASPECTS,
  STANDING_EYE,
  SEATED_EYE,
  VIEWING_RULES,
  checkScreen,
  imageSize,
  minimumImageHeight,
  stockScreenWidth,
  type SizeBy,
  type ViewingRule,
} from '../../../format/projection.js';
import { Dual, LengthField, Segmented, lengthOr } from './shared.js';
import './calculators.css';
import { Select } from '../ui/Select.js';

interface Props {
  units: UnitSystem;
  /** Room depth from the plan, used to suggest the farthest seat. */
  roomDepth?: number;
  /** Hands the image to the lens calculator. */
  onSendToLens?: (screen: { width: number; aspectId: string }) => void;
}

type Audience = 'seated' | 'standing';
type Floor = 'flat' | 'tiered';

export default function ScreenCalculator({ units, roomDepth, onSendToLens }: Props) {
  const metric = units === 'metric';
  const [aspectId, setAspectId] = useState('16:9');
  const [sizeBy, setSizeBy] = useState<SizeBy>('width');
  const [size, setSize] = useState(metric ? '4m' : "12'");
  const [closest, setClosest] = useState(metric ? '4m' : "12'");
  const [farthest, setFarthest] = useState(() => (roomDepth ? formatLength(roomDepth * 0.85, units) : metric ? '20m' : "65'"));
  const [ceiling, setCeiling] = useState(metric ? '6m' : "20'");
  const [bottom, setBottom] = useState(metric ? '1.5m' : "5'");
  const [audience, setAudience] = useState<Audience>('seated');
  const [rule, setRule] = useState<ViewingRule>('rule-6');
  const [elementPercent, setElementPercent] = useState('3');
  const [resolution, setResolution] = useState('1080');
  const [floor, setFloor] = useState<Floor>('flat');
  const seededDepth = useRef(roomDepth);

  useEffect(() => {
    if (roomDepth && roomDepth !== seededDepth.current) {
      seededDepth.current = roomDepth;
      setFarthest(formatLength(roomDepth * 0.85, units));
    }
  }, [roomDepth, units]);

  const aspect = SCREEN_ASPECTS.find((a) => a.id === aspectId)?.ratio ?? { w: 16, h: 9 };

  const calc = useMemo(() => {
    const image = imageSize(sizeBy, lengthOr(size, units), aspect);
    const ruleInputs = { elementPercent: Number(elementPercent) || 3, verticalResolution: Number(resolution) || 1080 };
    const far = lengthOr(farthest, units);
    const check = checkScreen({
      image,
      closest: lengthOr(closest, units),
      farthest: far,
      bottom: lengthOr(bottom, units),
      ceiling: lengthOr(ceiling, units),
      eye: audience === 'standing' ? STANDING_EYE : SEATED_EYE,
      tiered: floor === 'tiered',
      rule,
      ruleInputs,
    });
    const minHeight = minimumImageHeight(far, rule, ruleInputs);
    const recommended = imageSize('height', minHeight, aspect);
    const stockWidth = stockScreenWidth(recommended.width, metric);
    const stock = imageSize('width', stockWidth, aspect);
    const fitsCeiling = !Number.isFinite(check.maximumHeightForCeiling) || stock.height <= check.maximumHeightForCeiling;
    const biggestUnderCeiling = Number.isFinite(check.maximumHeightForCeiling) ? imageSize('height', check.maximumHeightForCeiling, aspect) : null;
    return { image, check, recommended, stock, fitsCeiling, biggestUnderCeiling };
  }, [sizeBy, size, units, aspect, elementPercent, resolution, farthest, closest, bottom, ceiling, audience, floor, rule, metric]);

  const ruleDetail = VIEWING_RULES.find((r) => r.id === rule)?.detail ?? '';
  const ok = calc.check.warnings.length === 0;

  return (
    <div className="av-calc" data-calculator="screen">
      <div className="calc-field">
        <span>Aspect ratio</span>
        <Segmented label="Aspect ratio" value={aspectId} options={SCREEN_ASPECTS.map((a) => [a.id, a.label] as [string, string])} onChange={setAspectId} />
      </div>
      <div className="calc-fields two">
        <div className="calc-field">
          <span>Size by</span>
          <Segmented label="Size by" value={sizeBy} options={[['width', 'Width'], ['diagonal', 'Diag'], ['height', 'Height']]} onChange={setSizeBy} />
        </div>
        <LengthField label={`Image ${sizeBy}`} value={size} onChange={setSize} units={units} />
      </div>

      <div className="calc-results">
        <article className="is-hero">
          <small>Image size</small>
          <strong>{formatLength(calc.image.width, units)} × {formatLength(calc.image.height, units)}</strong>
          <span>{formatLength(calc.image.diagonal, units)} diagonal · {metric ? formatLength(calc.image.width, 'imperial') : formatLength(calc.image.width, 'metric')} wide</span>
        </article>
      </div>

      <h3 className="calc-subhead">Audience</h3>
      <div className="calc-fields two">
        <LengthField label="Closest seat to screen" value={closest} onChange={setClosest} units={units} />
        <LengthField label="Farthest seat" value={farthest} onChange={setFarthest} units={units} hint={roomDepth ? 'from room' : undefined} />
      </div>
      <div className="calc-fields two">
        <div className="calc-field">
          <span>Audience</span>
          <Segmented label="Audience" value={audience} options={[['seated', 'Seated'], ['standing', 'Standing']]} onChange={setAudience} />
        </div>
        <div className="calc-field">
          <span>Floor</span>
          <Segmented label="Floor" value={floor} options={[['flat', 'Flat'], ['tiered', 'Tiered']]} onChange={setFloor} />
        </div>
      </div>
      <label className="calc-field">
        <span>Viewing rule</span>
        <Select value={rule} onChange={(event) => setRule(event.target.value as ViewingRule)}>
          {VIEWING_RULES.map((r) => (
            <option key={r.id} value={r.id}>{r.label}</option>
          ))}
        </Select>
        <em className="calc-field-note">{ruleDetail}</em>
      </label>
      {rule === 'discas-bdm' && (
        <label className="calc-field">
          <span>Smallest element, % of image height</span>
          <input inputMode="decimal" value={elementPercent} onChange={(e) => setElementPercent(e.target.value)} />
          <em>%</em>
        </label>
      )}
      {rule === 'discas-adm' && (
        <label className="calc-field">
          <span>Content vertical resolution</span>
          <Select value={resolution} onChange={(e) => setResolution(e.target.value)}>
            <option value="720" data-description="Older projectors and confidence monitors">720 lines</option>
            <option value="1080" data-description="Most rental projectors and LED processors">1080 lines (HD)</option>
            <option value="1200" data-description="16:10 laser projectors">1200 lines (WUXGA)</option>
            <option value="2160" data-description="4K projectors and fine-pitch LED">2160 lines (4K UHD)</option>
          </Select>
        </label>
      )}

      <div className="calc-results">
        <article className={calc.image.height + 0.5 < calc.check.minimumHeight ? 'is-warning' : ''}>
          <small>Recommended for the back row</small>
          <strong>{formatLength(calc.stock.width, units)} × {formatLength(calc.stock.height, units)}</strong>
          <span>{calc.fitsCeiling ? `at least ${formatLength(calc.recommended.height, units)} tall; rounded up to a stock width` : `taller than the ceiling allows; split the room with delay screens`}</span>
        </article>
        <article>
          <small>This image serves to</small>
          <strong><Dual value={calc.check.servesTo} units={units} /></strong>
          <span>farthest seat at {calc.check.allowedRatio.toFixed(1)}× image height</span>
        </article>
        <article className={calc.check.closestRatio < 1.5 || calc.check.closestTopAngle > 35 ? 'is-warning' : ''}>
          <small>Front row</small>
          <strong>{Number.isFinite(calc.check.closestRatio) ? `${calc.check.closestRatio.toFixed(1)}×` : '—'} height</strong>
          <span>looks up {Math.round(calc.check.closestTopAngle)}° to the top (≤ 35°)</span>
        </article>
        <article>
          <small>Back row</small>
          <strong>{Number.isFinite(calc.check.farthestRatio) ? `${calc.check.farthestRatio.toFixed(1)}×` : '—'} height</strong>
          <span>rule allows {calc.check.allowedRatio.toFixed(1)}×</span>
        </article>
      </div>

      <h3 className="calc-subhead">Height in the room</h3>
      <div className="calc-fields two">
        <LengthField label="Bottom of image above floor" value={bottom} onChange={setBottom} units={units} />
        <LengthField label="Ceiling / trim height" value={ceiling} onChange={setCeiling} units={units} />
      </div>
      <div className="calc-results">
        <article className={lengthOr(bottom, units) + 0.5 < calc.check.minimumBottom ? 'is-warning' : ''}>
          <small>Lowest bottom edge</small>
          <strong><Dual value={calc.check.minimumBottom} units={units} /></strong>
          <span>{floor === 'tiered' ? `front-row eye height (${audience}, tiered)` : `clears the heads in front (${audience})`}</span>
        </article>
        <article className={lengthOr(ceiling, units) > 0 && calc.check.top > lengthOr(ceiling, units) ? 'is-warning' : ''}>
          <small>Top of image</small>
          <strong><Dual value={calc.check.top} units={units} /></strong>
          <span>{calc.biggestUnderCeiling ? `biggest that fits: ${formatLength(calc.biggestUnderCeiling.width, units)} wide` : 'add a ceiling height'}</span>
        </article>
      </div>

      <div className={`calc-verdict${ok ? ' is-ok' : ''}`} role="status">
        {ok ? (
          <strong>This screen works for this room.</strong>
        ) : (
          <ul>
            {calc.check.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="calc-place">
        <button
          type="button"
          onClick={() => {
            setSizeBy('width');
            setSize(formatLength(calc.stock.width, units));
          }}
        >
          Use recommended size
        </button>
        {onSendToLens && (
          <button type="button" className="calc-primary" onClick={() => onSendToLens({ width: calc.image.width, aspectId })}>
            Work out the throw →
          </button>
        )}
      </div>

      <p className="calc-caution">
        4-6-8 rule: farthest seat within 4 (detailed), 6 (presentation) or 8 (video) image heights. DISCAS is AVIXA's ANSI/INFOCOMM
        V202.01 standard; use its calculator for a formal design. Seated eye height is taken as 4 ft, standing 5 ft 6 in.
      </p>
    </div>
  );
}
