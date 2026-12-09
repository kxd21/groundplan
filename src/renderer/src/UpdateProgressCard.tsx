import { useEffect, useRef, useState } from 'react';
import type { UpdateProgressEvent } from '../../preload/index.js';

type Subscribe = (fn: (progress: UpdateProgressEvent) => void) => () => void;

/** The steps a user sees, in order, for each kind of update. */
const STEPS: Record<UpdateProgressEvent['kind'], { phase: UpdateProgressEvent['phase']; label: string }[]> = {
  app: [
    { phase: 'downloading', label: 'Download' },
    { phase: 'verifying', label: 'Verify' },
    { phase: 'installing', label: 'Restart' },
  ],
  catalog: [
    { phase: 'downloading', label: 'Download' },
    { phase: 'installing', label: 'Install' },
    { phase: 'done', label: 'Done' },
  ],
};

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Whole percent, or null when the size is unknown. */
export function downloadPercent(progress: Pick<UpdateProgressEvent, 'received' | 'total'>): number | null {
  if (!progress.total || progress.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.floor(((progress.received ?? 0) / progress.total) * 100)));
}

export function updateHeadline(progress: UpdateProgressEvent): string {
  const what = progress.kind === 'app' ? 'VenueDraft' : 'Equipment catalog';
  const version = progress.version && /\d/.test(progress.version) ? ` ${progress.version}` : '';
  switch (progress.phase) {
    case 'downloading':
      return `Downloading ${what}${version}`;
    case 'verifying':
      return `Checking ${what}${version}`;
    case 'installing':
      return progress.kind === 'app' ? `Restarting to install${version}` : `Installing ${what}${version}`;
    case 'ready':
      return `${what}${version} is ready`;
    case 'done':
      return `${what}${version} is up to date`;
    case 'failed':
      return `${what}${version} did not update`;
  }
}

function detail(progress: UpdateProgressEvent): string {
  switch (progress.phase) {
    case 'downloading': {
      const received = progress.received ?? 0;
      return progress.total
        ? `${formatBytes(received)} of ${formatBytes(progress.total)}`
        : `${formatBytes(received)} so far`;
    }
    case 'verifying':
      return 'Making sure the download is the one we signed';
    case 'installing':
      return progress.kind === 'app' ? 'VenueDraft will close and reopen by itself' : 'Adding the new gear';
    case 'ready':
      return 'It installs the next time you quit VenueDraft. Your work is not interrupted.';
    case 'done':
      return 'New gear is in the library';
    case 'failed':
      return progress.message ?? 'Nothing was changed. You can try again from Help → Check for updates.';
  }
}

/**
 * Bottom-right card showing an update's download percentage and steps.
 *
 * The main process sends `app:update-progress` for app and catalog updates;
 * this listens and stays out of the way when nothing is running.
 */
export function UpdateProgressCard({
  subscribe,
  onRestart,
}: {
  subscribe: Subscribe;
  /** Restart now, for an update kept for the next quit. */
  onRestart?: () => void;
}): JSX.Element | null {
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const off = subscribe((next) => {
      window.clearTimeout(hideTimer.current);
      setProgress(next);
      if (next.phase === 'done') hideTimer.current = window.setTimeout(() => setProgress(null), 5000);
    });
    return () => {
      off();
      window.clearTimeout(hideTimer.current);
    };
  }, [subscribe]);

  if (!progress) return null;

  const steps = STEPS[progress.kind];
  const failed = progress.phase === 'failed';
  const ready = progress.phase === 'ready';
  // Ready: Download and Verify are done, Restart is next.
  const current = failed ? -1 : ready ? steps.length - 1 : steps.findIndex((step) => step.phase === progress.phase);
  const percent = progress.phase === 'downloading' ? downloadPercent(progress) : null;
  const indeterminate = !failed && !ready && progress.phase !== 'done' && percent === null;
  const barValue = progress.phase === 'done' || ready ? 100 : (percent ?? 0);

  return (
    <section
      className={`update-progress-card${failed ? ' is-failed' : ''}${progress.phase === 'done' ? ' is-done' : ''}${ready ? ' is-ready' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Update progress"
    >
      <header>
        <strong>{updateHeadline(progress)}</strong>
        {percent !== null && <span className="update-progress-percent">{percent}%</span>}
        {(failed || ready || progress.phase === 'done') && (
          <button type="button" className="update-progress-close" aria-label="Dismiss" onClick={() => setProgress(null)}>
            ×
          </button>
        )}
      </header>
      {!failed && (
        <div
          className={`update-progress-bar${indeterminate ? ' is-indeterminate' : ''}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={indeterminate ? undefined : barValue}
        >
          <span style={indeterminate ? undefined : { width: `${barValue}%` }} />
        </div>
      )}
      <p className="update-progress-detail">{detail(progress)}</p>
      {ready && onRestart && (
        <div className="update-progress-actions">
          <button
            type="button"
            className="update-progress-restart"
            onClick={() => {
              setProgress(null);
              onRestart();
            }}
          >
            Restart now
          </button>
        </div>
      )}
      {!failed && (
        <ol className="update-progress-steps">
          {steps.map((step, index) => (
            <li
              key={step.phase}
              className={index < current || progress.phase === 'done' ? 'is-done' : index === current ? 'is-current' : ''}
            >
              {step.label}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
