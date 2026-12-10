/**
 * Show health in the status bar, and its "Needs a look" list (Prince, Dec 10).
 *
 * The score reads the plan the way the 3D view does, so it loads with the 3D
 * code (three.js stays out of the first paint) and re-reads after each edit,
 * a moment after the plan settles.
 */
import { useEffect, useRef, useState } from 'react';

import type { Scene } from '../../format/scene.js';
import type { HealthIssue, ShowHealth } from './gear3d/show-health.js';
import './show-health.css';

export async function readShowHealth(scene: Scene): Promise<ShowHealth> {
  const [{ readRoom }, { showHealth }, { findDuplicateItems }] = await Promise.all([
    import('./gear3d/placement.js'),
    import('./gear3d/show-health.js'),
    import('../../format/fix-show.js'),
  ]);
  return showHealth(readRoom(scene), findDuplicateItems(scene));
}

interface Props {
  scene: Scene | null | undefined;
  /** Select the issue's objects and centre the view on it. */
  onJump: (issue: HealthIssue) => void;
  /** Runs Fix this show (removes items drawn twice, saves a copy). */
  onFix: () => void;
}

export function ShowHealthButton({ scene, onJump, onFix }: Props) {
  const [health, setHealth] = useState<ShowHealth | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!scene) {
      setHealth(null);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      readShowHealth(scene)
        .then((h) => live && setHealth(h))
        .catch(() => live && setHealth(null));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [scene]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  if (!health) return null;
  const good = health.issues.length === 0;
  const stacked = health.issues.some((i) => i.check === 'stacked');

  return (
    <div className="show-health" ref={boxRef}>
      <button
        type="button"
        className={`show-health-chip${good ? ' is-good' : ' is-warn'}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={good ? 'Nothing in this show needs a look' : `${health.issues.length} ${health.issues.length === 1 ? 'thing needs' : 'things need'} a look`}
      >
        <span className="show-health-dot" aria-hidden />
        Health {health.score}
      </button>
      {open && (
        <div className="show-health-pop" role="dialog" aria-label="Show health">
          <div className="show-health-head">
            <strong>Show health {health.score}</strong>
            <span>{good ? 'Nothing needs a look.' : 'Click a row to jump to it.'}</span>
          </div>
          <ul className="show-health-checks">
            {health.checks
              .filter((c) => c.total > 0)
              .map((c) => (
                <li key={c.id} className={c.ok === c.total ? 'is-ok' : 'is-warn'}>
                  <span>{c.label}</span>
                  <span className="num">
                    {c.ok}/{c.total}
                  </span>
                </li>
              ))}
          </ul>
          {!good && (
            <>
              <div className="show-health-sub">Needs a look</div>
              <ul className="show-health-issues">
                {health.issues.slice(0, 200).map((issue, k) => (
                  <li key={`${issue.check}-${issue.ids.join('-')}-${k}`}>
                    <button type="button" onClick={() => onJump(issue)}>
                      <span className="show-health-name">{issue.name}</span>
                      <span className="show-health-note">{issue.note}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {stacked && (
                <div className="show-health-foot">
                  <button
                    type="button"
                    className="show-health-fix"
                    onClick={() => {
                      setOpen(false);
                      onFix();
                    }}
                  >
                    Fix this show…
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
