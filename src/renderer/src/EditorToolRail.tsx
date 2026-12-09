import { useState, type ReactNode } from 'react';

export interface EditorRailAction {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
  /**
   * The section this entry belongs to. A new group starts a new section: a
   * small heading when names are shown, a thin rule when the rail is icons
   * only. Grouping is what keeps twenty buttons scannable.
   */
  group?: string;
  /** Optional split-button secondary (e.g. Room → Room layout). */
  secondary?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
}

interface Props {
  workspaces: EditorRailAction[];
  tools: EditorRailAction[];
}

/**
 * The plan editor's permanent activity + tool rail.
 *
 * Workspace buttons open real domain surfaces (assets, room, stage, seating,
 * layouts, properties). The compact grid below maps one-for-one to the pointer
 * state machine: picking a button changes what the next canvas gesture does.
 */
const LABELS_KEY = 'groundplan.railLabels';

export default function EditorToolRail({ workspaces, tools }: Props) {
  // Names beside the icons by default (Prince asked for labels); one click
  // at the foot of the rail folds it back to icons only.
  const [labelled, setLabelled] = useState(() => {
    try {
      return localStorage.getItem(LABELS_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const toggleLabels = () => {
    setLabelled((current) => {
      const next = !current;
      try {
        localStorage.setItem(LABELS_KEY, next ? '1' : '0');
      } catch {
        /* storage unavailable: keep the in-memory choice */
      }
      return next;
    });
  };
  const action = (item: EditorRailAction, compact = false) => {
    const tip = `${item.label}${item.shortcut ? ` (${item.shortcut})` : ''}`;
    const button = (
      <button
        key={item.secondary ? undefined : item.id}
        type="button"
        className={`${compact ? 'editor-tool-action' : 'editor-workspace-action'}${item.active ? ' is-active' : ''}`}
        onClick={item.onClick}
        disabled={item.disabled}
        aria-label={item.label}
        aria-keyshortcuts={item.shortcut}
        aria-pressed={Boolean(item.active)}
        data-tool-id={compact ? item.id : undefined}
        title={tip}
        data-tooltip={tip}
      >
        <span className="editor-rail-icon" aria-hidden>
          {item.icon}
        </span>
        {/* The accessible name stays on aria-label (the UI gate finds tools by
            it); the printed name is decoration and only shows when labelled. */}
        <span className="editor-rail-label" aria-hidden>
          {item.label}
        </span>
      </button>
    );

    if (compact || !item.secondary) return button;

    return (
      <div
        key={item.id}
        className={`editor-workspace-split${item.active ? ' is-active' : ''}`}
      >
        {button}
        <button
          type="button"
          className="editor-workspace-secondary"
          onClick={item.secondary.onClick}
          disabled={item.secondary.disabled ?? item.disabled}
          aria-label={item.secondary.label}
          title={item.secondary.label}
          data-tooltip={item.secondary.label}
        >
          ▾
        </button>
      </div>
    );
  };

  /** Entries with a heading (or a rule) wherever the group changes. */
  const grouped = (items: EditorRailAction[], compact: boolean) => {
    const out: ReactNode[] = [];
    let current: string | undefined;
    items.forEach((item, index) => {
      if (item.group && item.group !== current) {
        out.push(
          <div
            key={`group-${item.group}`}
            className={`editor-rail-group${index === 0 ? ' is-first' : ''}`}
            role="presentation"
          >
            <span className="editor-rail-group-label">{item.group}</span>
          </div>,
        );
        current = item.group;
      }
      out.push(action(item, compact));
    });
    return out;
  };

  return (
    <aside className={`editor-tool-rail${labelled ? ' is-labelled' : ''}`} aria-label="Plan editor">
      <div className="editor-tool-actions" role="toolbar" aria-label="Canvas tools">
        {grouped(tools, true)}
      </div>
      <div className="editor-rail-divider" />
      <nav className="editor-workspace-actions" aria-label="Plan workspaces">
        {grouped(workspaces, false)}
      </nav>
      <button
        type="button"
        className="editor-rail-toggle"
        onClick={toggleLabels}
        aria-pressed={labelled}
        aria-label={labelled ? 'Hide tool names' : 'Show tool names'}
        title={labelled ? 'Icons only' : 'Show tool names'}
      >
        <span aria-hidden>{labelled ? '«' : '»'}</span>
        <span className="editor-rail-label" aria-hidden>Icons only</span>
      </button>
    </aside>
  );
}
