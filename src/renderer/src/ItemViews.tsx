/**
 * The four views of one inventory item, side by side: Top (the plan symbol
 * it stamps), Front and Side (the line art the elevation views draw), and 3D
 * (the model the 3D view builds). Each is drawn by the same code the plan
 * uses, so what you see here is what you get on the plan.
 */

import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import { formatLength, type UnitSystem } from '../../format/units.js';
import { elevationProfile, type Profile } from './elevation-profiles.js';

const ItemPreview3D = lazy(() => import('./ItemPreview3D.js'));

const api = window.groundplan;

export type ItemViewId = 'top' | 'front' | 'side' | '3d';

interface Icon {
  paths: Array<{ points: number[]; closed: boolean }>;
  width: number;
  height: number;
}

interface Props {
  id: string;
  name: string;
  /** Footprint across, logical units. */
  width?: number;
  /** Footprint front to back, logical units. */
  depth?: number;
  tracedIcon?: Icon | null;
  hasSymbol: boolean;
  units: UnitSystem;
  dark: boolean;
}

/** Symbol outline from the plan library, already fitted to a 100-unit box. */
type Thumb = { paths: string[]; closed: boolean[]; width: number; height: number } | null;

function TopView({ name, width, depth, tracedIcon, thumb, units }: {
  name: string;
  width: number;
  depth: number;
  tracedIcon?: Icon | null;
  thumb: Thumb;
  units: UnitSystem;
}) {
  // Pad so the dimension labels fit outside the outline.
  if (tracedIcon?.paths.length && tracedIcon.width > 0 && tracedIcon.height > 0) {
    const w = tracedIcon.width;
    const h = tracedIcon.height;
    const pad = Math.max(w, h) * 0.18;
    return (
      <svg viewBox={`${-w / 2 - pad} ${-h / 2 - pad} ${w + pad * 2} ${h + pad * 2}`} aria-label={`Top view of ${name}`}>
        {tracedIcon.paths.map((path, i) => {
          const pts: string[] = [];
          for (let j = 0; j + 1 < path.points.length; j += 2) pts.push(`${path.points[j]},${path.points[j + 1]}`);
          const El = path.closed ? 'polygon' : 'polyline';
          return <El key={i} points={pts.join(' ')} className="item-view-line" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
    );
  }
  if (thumb?.paths.length) {
    const pad = 12;
    return (
      <svg viewBox={`${-pad} ${-pad} ${thumb.width + pad * 2} ${thumb.height + pad * 2}`} aria-label={`Top view of ${name}`}>
        {thumb.paths.map((d, i) => {
          const El = thumb.closed[i] ? 'polygon' : 'polyline';
          return <El key={i} points={d} className="item-view-line" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
    );
  }
  // No drawn symbol: the footprint it will place as.
  const span = Math.max(width, depth, 1);
  const pad = span * 0.22;
  return (
    <svg viewBox={`${-pad} ${-pad} ${width + pad * 2} ${depth + pad * 2}`} aria-label={`Top view of ${name}`}>
      <rect x={0} y={0} width={width} height={depth} className="item-view-line" vectorEffect="non-scaling-stroke" />
      <text x={width / 2} y={depth + pad * 0.7} className="item-view-dim" fontSize={span * 0.09} textAnchor="middle">
        {formatLength(width, units, units === 'metric' ? {} : { precision: 0 })} × {formatLength(depth, units, units === 'metric' ? {} : { precision: 0 })}
      </text>
    </svg>
  );
}

function ProfileView({ profile, name, units, label }: { profile: Profile; name: string; units: UnitSystem; label: string }) {
  const minX = profile.minX;
  const maxX = profile.maxX;
  const top = Math.max(profile.height, 1);
  const span = Math.max(maxX - minX, top, 1);
  const pad = span * 0.16;
  // Elevations are drawn y-up; SVG is y-down, so flip about the floor.
  const y = (v: number) => -v;
  const vb = `${minX - pad} ${-top - pad} ${maxX - minX + pad * 2} ${top + pad * 2}`;
  return (
    <svg viewBox={vb} aria-label={`${label} view of ${name}`}>
      <line x1={minX - pad * 0.6} y1={0} x2={maxX + pad * 0.6} y2={0} className="item-view-floor" vectorEffect="non-scaling-stroke" />
      {profile.ops.map((op, i) => {
        if (op.k === 'circle') {
          return (
            <circle
              key={i}
              cx={op.cx}
              cy={y(op.cy)}
              r={op.r}
              className={`item-view-line${op.fill === 'ink' ? ' is-ink' : op.fill ? ' is-sheet' : ''}${op.thin ? ' is-thin' : ''}`}
              vectorEffect="non-scaling-stroke"
            />
          );
        }
        const pts: string[] = [];
        for (let j = 0; j + 1 < op.pts.length; j += 2) pts.push(`${op.pts[j]},${y(op.pts[j + 1]!)}`);
        if (op.k === 'shape') {
          return (
            <polygon
              key={i}
              points={pts.join(' ')}
              className={`item-view-line${op.fill === 'ink' ? ' is-ink' : ' is-sheet'}`}
              vectorEffect="non-scaling-stroke"
            />
          );
        }
        return (
          <polyline
            key={i}
            points={pts.join(' ')}
            className={`item-view-line${op.thin ? ' is-thin' : ''}`}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      <text x={maxX + pad * 0.5} y={-top / 2} className="item-view-dim" fontSize={span * 0.075} textAnchor="start">
        {formatLength(profile.height, units)}
      </text>
    </svg>
  );
}

export function ItemViews({ id, name, width, depth, tracedIcon, hasSymbol, units, dark }: Props) {
  const [thumb, setThumb] = useState<Thumb>(null);
  const [focus, setFocus] = useState<ItemViewId | null>(null);

  useEffect(() => {
    setThumb(null);
    if (!hasSymbol || tracedIcon?.paths.length) return;
    let live = true;
    void api.inventoryThumbnails([id]).then((reply) => {
      if (live) setThumb(reply[id] ?? null);
    });
    return () => {
      live = false;
    };
  }, [id, hasSymbol, tracedIcon]);

  // Items with no size still get a picture, at a nominal 2 ft square.
  const w = width && width > 0 ? width : 240;
  const d = depth && depth > 0 ? depth : 240;
  const front = useMemo(() => elevationProfile({ name, span: w, across: d, facing: 'front' }), [name, w, d]);
  const side = useMemo(() => elevationProfile({ name, span: d, across: w, facing: 'side' }), [name, w, d]);
  const outline = useMemo(() => {
    const path = tracedIcon?.paths.find((p) => p.closed) ?? tracedIcon?.paths[0];
    if (!path) return undefined;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i + 1 < path.points.length; i += 2) pts.push([path.points[i]!, path.points[i + 1]!]);
    return pts;
  }, [tracedIcon]);

  const tiles: Array<{ id: ItemViewId; label: string; body: JSX.Element }> = [
    {
      id: 'top',
      label: 'Top',
      body: <TopView name={name} width={w} depth={d} tracedIcon={tracedIcon} thumb={thumb} units={units} />,
    },
    { id: 'front', label: 'Front', body: <ProfileView profile={front} name={name} units={units} label="Front" /> },
    { id: 'side', label: 'Side', body: <ProfileView profile={side} name={name} units={units} label="Side" /> },
    {
      id: '3d',
      label: '3D',
      body: (
        <Suspense fallback={<p className="hint item-view-empty">Loading 3D…</p>}>
          <ItemPreview3D name={name} width={w} depth={d} outline={outline} dark={dark} />
        </Suspense>
      ),
    },
  ];

  const shown = focus ? tiles.filter((t) => t.id === focus) : tiles;
  return (
    <section className={`item-views${focus ? ' is-focused' : ''}`} aria-label="Views">
      <div className="item-views-head">
        <span className="section-title">Views</span>
        <div className="seg item-views-seg" role="tablist" aria-label="Show views">
          <button type="button" role="tab" aria-selected={!focus} className={!focus ? 'is-on' : ''} onClick={() => setFocus(null)}>
            All
          </button>
          {tiles.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={focus === t.id}
              className={focus === t.id ? 'is-on' : ''}
              onClick={() => setFocus(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="item-views-grid">
        {shown.map((t) => (
          <figure key={t.id} className={`item-view item-view-${t.id}`}>
            <figcaption>
              <button type="button" onClick={() => setFocus(focus === t.id ? null : t.id)} title={focus ? 'Show all views' : `Enlarge ${t.label}`}>
                {t.label}
              </button>
              {t.id === '3d' && <span className="hint">Drag to turn · scroll to zoom</span>}
            </figcaption>
            <div className="item-view-body">{t.body}</div>
          </figure>
        ))}
      </div>
      {!width || !depth ? <p className="hint">No size yet: views use a 2 ft placeholder until you set one.</p> : null}
    </section>
  );
}

export default ItemViews;
