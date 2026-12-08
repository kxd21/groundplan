import type { ReactNode } from 'react';

export interface EditorRailAction {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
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
export default function EditorToolRail({ workspaces, tools }: Props) {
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
        {/* Icon-only, as in the agreed design: the name and shortcut are in
            the tooltip and the accessible name, not printed under the icon. */}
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

  return (
    <aside className="editor-tool-rail" aria-label="Plan editor">
      <div className="editor-tool-actions" role="toolbar" aria-label="Canvas tools">
        {tools.map((item) => action(item, true))}
      </div>
      <div className="editor-rail-divider" />
      <nav className="editor-workspace-actions" aria-label="Plan workspaces">
        {workspaces.map((item) => action(item))}
      </nav>
    </aside>
  );
}
