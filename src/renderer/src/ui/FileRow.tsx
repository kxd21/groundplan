/**
 * FileRow: one plan file in a list.
 *
 * An outlined rounded card: a file-type icon, the name in bold, a muted
 * "Type · size" line (plus any extra detail), and a ghost "…" button that
 * opens the file's actions in the app's styled menu (Open, Show in Finder,
 * Copy path, then anything the list adds, with removals last in red).
 *
 * The row's main button keeps the same click-to-open behaviour and title the
 * old list buttons had, so nothing that opened a plan before changes.
 */
import { useRef, useState, type ReactNode } from 'react';

import PlanContextMenu, { type PlanMenuEntry } from '../PlanContextMenu.js';
import { IconMore, IconWarning } from '../icons.js';
import './file-row.css';

export interface FileKind {
  label: string;
  glyph: 'plan' | 'legacy' | 'room' | 'shape' | 'pdf' | 'cad' | 'file';
}

/** Plain-language type for an extension (with or without the dot, any case). */
export function fileKind(extension: string): FileKind {
  switch (extension.replace(/^\./, '').toLowerCase()) {
    case 'vd':
      return { label: 'VenueDraft plan', glyph: 'plan' };
    case 'rv4':
      return { label: 'Room Viewer plan', glyph: 'legacy' };
    case 'rs4':
    case 'rsd':
      return { label: 'Room Viewer room', glyph: 'room' };
    case 'se4':
    case 'stk':
    case 'lib':
    case 'add':
      return { label: 'Shape library', glyph: 'shape' };
    case 'pdf':
      return { label: 'PDF', glyph: 'pdf' };
    case 'dxf':
    case 'dwg':
      return { label: 'CAD drawing', glyph: 'cad' };
    default:
      return { label: extension ? `${extension.replace(/^\./, '').toUpperCase()} file` : 'File', glyph: 'file' };
  }
}

export function formatFileSize(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
export const REVEAL_LABEL = isMac ? 'Show in Finder' : /Win/i.test(navigator?.platform ?? '') ? 'Show in Explorer' : 'Show in folder';

/** The page-with-a-mark icon for each kind, drawn at 16px. */
export function FileGlyph({ kind, size = 16 }: { kind: FileKind['glyph']; size?: number }) {
  const mark: Record<FileKind['glyph'], ReactNode> = {
    plan: <path d="M5.5 9.5h5M5.5 11.5h3M5.5 7.5h5" />,
    legacy: <path d="M5.5 8h2v3.5h-2zM8.5 8h2v3.5h-2z" />,
    room: <path d="M5.5 7.5h5v4h-5z" />,
    shape: <circle cx="8" cy="9.5" r="2.2" />,
    pdf: <path d="M5.5 11.5V7.5h1.5a1 1 0 0 1 0 2H5.5M9 7.5v4h.8a1.6 1.6 0 0 0 0-4z" />,
    cad: <path d="M5.5 11.5 8 7.5l2.5 4zM5 11.5h6" />,
    file: <path d="M5.5 8.5h5M5.5 10.5h5" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 1.75h5.25L12.5 5v8.25a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V2.75a1 1 0 0 1 1-1z" />
      <path d="M9.25 1.75V5h3.25" />
      {mark[kind]}
    </svg>
  );
}

export interface FileRowProps {
  path: string;
  name: string;
  extension: string;
  size?: number;
  /** Extra muted text after "Type · size", such as the folder or when it was opened. */
  detail?: ReactNode;
  /** Shown before the type, for example a status chip. */
  badge?: ReactNode;
  active?: boolean;
  /** Greyed out and not openable (an unplugged drive or a moved file). */
  unavailable?: boolean;
  disabled?: boolean;
  title?: string;
  onOpen: () => void;
  /** Extra actions; entries with `danger` go after a separator. */
  actions?: PlanMenuEntry[];
  /** Adds Show in Finder / Explorer. */
  onReveal?: () => void;
  className?: string;
  /** Extra nodes after the … button (kept for list-specific controls). */
  trailing?: ReactNode;
}

export function FileRow({
  path,
  name,
  extension,
  size,
  detail,
  badge,
  active,
  unavailable,
  disabled,
  title,
  onOpen,
  actions = [],
  onReveal,
  className,
  trailing,
}: FileRowProps) {
  const kind = fileKind(extension);
  const display = name.replace(/\.[^.]+$/, '');
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const sizeText = formatFileSize(size);
  const menu = fileMenu({ path, onOpen, onReveal, actions, openDisabled: disabled || unavailable, unavailable });

  return (
    <div
      className={`vd-file-row${active ? ' is-active' : ''}${unavailable ? ' is-unavailable' : ''}${menuAt ? ' is-menu-open' : ''}${className ? ` ${className}` : ''}`}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuAt({ x: event.clientX, y: event.clientY });
      }}
    >
      <button
        type="button"
        className="vd-file-open"
        onClick={onOpen}
        disabled={disabled || unavailable}
        title={title ?? path}
        aria-current={active ? 'true' : undefined}
      >
        <span className={`vd-file-media is-${kind.glyph}`} aria-hidden="true">
          {unavailable ? <IconWarning size={15} /> : <FileGlyph kind={kind.glyph} />}
        </span>
        <span className="vd-file-content">
          <span className="vd-file-title">{display}</span>
          <span className="vd-file-description">
            {badge}
            <span>{kind.label}</span>
            {sizeText && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{sizeText}</span>
              </>
            )}
            {detail ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="vd-file-detail">{detail}</span>
              </>
            ) : null}
          </span>
        </span>
      </button>
      <div className="vd-file-actions">
        <FileMoreButton name={display} items={menu} at={menuAt} onAt={setMenuAt} />
        {trailing}
      </div>
    </div>
  );
}

/** The standard menu for a file: Open, extra actions, reveal, copy path, then removals in red. */
export function fileMenu({
  path,
  onOpen,
  onReveal,
  actions = [],
  openDisabled,
  unavailable,
}: {
  path: string;
  onOpen: () => void;
  onReveal?: () => void;
  actions?: PlanMenuEntry[];
  openDisabled?: boolean;
  unavailable?: boolean;
}): PlanMenuEntry[] {
  const safe = actions.filter((entry) => !('danger' in entry && entry.danger));
  const danger = actions.filter((entry) => 'danger' in entry && entry.danger);
  return [
    { id: 'open', label: 'Open', disabled: openDisabled, onSelect: onOpen },
    ...safe,
    { id: 'sep-file', separator: true },
    ...(onReveal ? [{ id: 'reveal', label: REVEAL_LABEL, disabled: unavailable, onSelect: onReveal }] : []),
    { id: 'copy-path', label: 'Copy file path', onSelect: () => void navigator.clipboard?.writeText(path) },
    ...(danger.length ? [{ id: 'sep-danger', separator: true } as PlanMenuEntry, ...danger] : []),
  ];
}

/** The ghost "…" button and the menu it opens. Position is lifted so a row's right-click can open the same menu. */
export function FileMoreButton({
  name,
  items,
  at: controlledAt,
  onAt,
}: {
  name: string;
  items: PlanMenuEntry[];
  at?: { x: number; y: number } | null;
  onAt?: (at: { x: number; y: number } | null) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [ownAt, setOwnAt] = useState<{ x: number; y: number } | null>(null);
  const at = controlledAt !== undefined ? controlledAt : ownAt;
  const setAt = onAt ?? setOwnAt;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="vd-file-more"
        aria-label={`More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={!!at}
        title={at ? undefined : 'More'}
        onClick={(event) => {
          event.stopPropagation();
          const rect = ref.current?.getBoundingClientRect();
          if (!rect) return;
          setAt(at ? null : { x: Math.max(8, rect.right - 220), y: rect.bottom + 4 });
        }}
      >
        <IconMore size={15} />
      </button>
      {at && <PlanContextMenu at={at} items={items} onClose={() => setAt(null)} label={`${name} actions`} anchorEl={ref.current} />}
    </>
  );
}
