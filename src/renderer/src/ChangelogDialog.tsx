import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANGELOG,
  filterReleases,
  kindsIn,
  releasesUpTo,
  type ChangeKind,
  type ReleaseEntry,
} from '../../update/changelog.js';
import './changelog.css';

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const KIND_LABEL: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' };

function KindIcon({ kind }: { kind: ChangeKind }) {
  const paths: Record<ChangeKind, string[]> = {
    // sparkle, arrow up, check
    new: ['M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4', 'm6.3 6.3 2.1 2.1', 'm15.6 15.6 2.1 2.1', 'm6.3 17.7 2.1-2.1', 'm15.6 8.4 2.1-2.1'],
    improved: ['m5 12 7-7 7 7', 'M12 19V5'],
    fixed: ['M20 6 9 17l-5-5'],
  };
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden focusable={false}>
      {paths[kind].map((d) => (
        <path key={d} {...stroke} strokeWidth={2.4} d={d} />
      ))}
    </svg>
  );
}

/** A small coloured tag: New (green), Improved (blue), Fixed (orange). */
export function ChangeChip({ kind }: { kind: ChangeKind }) {
  return (
    <span className={`vd-change-chip is-${kind}`}>
      <KindIcon kind={kind} />
      {KIND_LABEL[kind]}
    </span>
  );
}

/** "Dec 9, 2026" from yyyy-mm-dd, without time zone drift. */
export function formatReleaseDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return date;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number(match[2]) - 1] ?? match[2]} ${Number(match[3])}, ${match[1]}`;
}

type Filter = ChangeKind | 'all';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'New' },
  { id: 'improved', label: 'Improved' },
  { id: 'fixed', label: 'Fixed' },
];

function ReleaseCard({
  release,
  open,
  current,
  onToggle,
}: {
  release: ReleaseEntry;
  open: boolean;
  current: boolean;
  onToggle: () => void;
}) {
  const id = `changelog-${release.version.replace(/\./g, '-')}`;
  return (
    <article className={`changelog-release${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="changelog-release-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <span className="changelog-release-meta">
          <span className="changelog-version">v{release.version}</span>
          <span className="changelog-date">{formatReleaseDate(release.date)}</span>
          {current && <span className="changelog-current">Installed</span>}
        </span>
        <span className="changelog-release-title">{release.title}</span>
        <span className="changelog-release-kinds" aria-hidden>
          {kindsIn(release).map((kind) => (
            <span key={kind} className={`changelog-dot is-${kind}`} title={KIND_LABEL[kind]} />
          ))}
        </span>
        <svg
          className="changelog-chevron"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          aria-hidden
          focusable={false}
        >
          <path {...stroke} d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul id={id} className="changelog-changes">
          {release.changes.map((change, index) => (
            <li key={index}>
              <ChangeChip kind={change.kind} />
              <span>{change.text}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/**
 * Help → What's New: every release up to the running one, newest first, as
 * collapsible cards with New / Improved / Fixed filters. The newest is open.
 */
export function ChangelogDialog({
  open,
  version,
  onClose,
}: {
  open: boolean;
  /** The running version; releases after it are not shown. */
  version: string;
  onClose: () => void;
}) {
  const releases = useMemo(() => releasesUpTo(version || '0', CHANGELOG), [version]);
  const [filter, setFilter] = useState<Filter>('all');
  const [openVersions, setOpenVersions] = useState<Set<string>>(new Set());
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setFilter('all');
    setOpenVersions(new Set(releases[0] ? [releases[0].version] : []));
    close.current?.focus();
  }, [open, releases]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const shown = filterReleases(releases, filter);
  // While filtering, every matching release is open so the matches are visible.
  const isOpen = (release: ReleaseEntry) => filter !== 'all' || openVersions.has(release.version);
  const toggle = (release: ReleaseEntry) => {
    if (filter !== 'all') return;
    setOpenVersions((previous) => {
      const next = new Set(previous);
      if (next.has(release.version)) next.delete(release.version);
      else next.add(release.version);
      return next;
    });
  };

  return (
    <div
      className="changelog-backdrop"
      role="presentation"
      data-testid="changelog"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="changelog" role="dialog" aria-modal="true" aria-labelledby="changelog-title">
        <header className="changelog-head">
          <div className="changelog-head-text">
            <h1 id="changelog-title">Changelog</h1>
            <p>What changed in VenueDraft, newest first.{version ? ` You're on ${version}.` : ''}</p>
          </div>
          <button ref={close} type="button" className="changelog-close" aria-label="Close" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden focusable={false}>
              <path {...stroke} d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
          <div className="changelog-filters" role="group" aria-label="Show">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={filter === item.id ? 'is-active' : ''}
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </header>
        <div className="changelog-list">
          {shown.length === 0 && <p className="changelog-empty">Nothing in this group yet.</p>}
          {shown.map((release) => (
            <ReleaseCard
              key={release.version}
              release={release}
              open={isOpen(release)}
              current={release.version === version}
              onToggle={() => toggle(release)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
