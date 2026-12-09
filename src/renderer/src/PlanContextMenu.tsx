/**
 * The right-click menu: on the plan, and on rows in the Layers panel.
 *
 * Laid out the way Figma's is (Prince's reference, Dec 2026): short groups of
 * related actions split by rules, the shortcut each action already answers to
 * on the right, and a ▸ submenu wherever the choice is a list (the items
 * stacked under the pointer, the clicked item's layer, alignment). Nothing
 * here is a new capability: every entry calls an existing command, and every
 * shortcut shown is the one that command already has.
 *
 * It is a page element rather than a native OS menu on purpose. Its contents
 * change with what was clicked (layer names, stacked item names), it follows
 * the app's light and dark themes, and an assistant driving Ground Plan can
 * read and click it like any other control, which a native menu does not
 * allow.
 *
 * Keyboard: ↑ ↓ move, → or Enter opens a submenu, ← or Esc closes it, Enter
 * or Space runs the item, typing a letter jumps to the next item starting
 * with it.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export interface PlanMenuItem {
  id: string;
  label: string;
  /** Shown right-aligned; the same shortcut the command already answers to. */
  shortcut?: string;
  icon?: ReactNode;
  /** A small colour dot before the label (layer tint). */
  swatch?: string;
  disabled?: boolean;
  danger?: boolean;
  /** Shows a tick: the item is an on/off setting and it is on. */
  checked?: boolean;
  /** Opens a nested menu instead of running a command. */
  submenu?: PlanMenuEntry[];
  onSelect?: () => void;
}

/** A rule between groups of related items. */
export type PlanMenuEntry =
  | PlanMenuItem
  | { id: string; separator: true }
  | { id: string; heading: string };

interface Props {
  /** Where the click happened, in client coordinates. */
  at: { x: number; y: number };
  items: PlanMenuEntry[];
  onClose: () => void;
  /** Read out by screen readers and used by automation to find the menu. */
  label?: string;
  /**
   * The toolbar button that opened the menu, when it was a button. A click on
   * it is left to the button (which toggles the menu shut) instead of closing
   * the menu here first and letting the same click open it again.
   */
  anchorEl?: HTMLElement | null;
}

const MARGIN = 8;

const isItem = (entry: PlanMenuEntry): entry is PlanMenuItem =>
  !('separator' in entry) && !('heading' in entry);

/** Separators only between real groups: none leading, trailing or doubled. */
function tidy(entries: PlanMenuEntry[]): PlanMenuEntry[] {
  const out: PlanMenuEntry[] = [];
  for (const entry of entries) {
    if ('separator' in entry) {
      if (!out.length || 'separator' in out[out.length - 1]!) continue;
    }
    out.push(entry);
  }
  while (out.length && 'separator' in out[out.length - 1]!) out.pop();
  return out;
}

interface PanelProps {
  entries: PlanMenuEntry[];
  /** For the root panel the click point; for a submenu its parent row. */
  anchor: { x: number; y: number; parent?: DOMRect };
  depth: number;
  label: string;
  onClose: () => void;
  /** Close this submenu and give focus back to its parent row. */
  onBack?: () => void;
  autoFocus: boolean;
}

function MenuPanel({ entries, anchor, depth, label, onClose, onBack, autoFocus }: PanelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const items = tidy(entries);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [openSub, setOpenSub] = useState<{ id: string; rect: DOMRect; focus: boolean } | null>(null);
  const hoverTimer = useRef<number | null>(null);

  /*
   * Flip rather than clip. A menu opened near the right or bottom edge comes
   * back inside the window; a submenu that would run off the right opens to
   * the left of its parent instead. Measured before paint so it never jumps.
   */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    let left: number;
    let top: number;
    if (anchor.parent) {
      left = anchor.parent.right - 2;
      if (left + box.width > window.innerWidth - MARGIN) left = anchor.parent.left - box.width + 2;
      top = anchor.parent.top - 6;
    } else {
      left = anchor.x;
      top = anchor.y;
      if (left + box.width > window.innerWidth - MARGIN) left = anchor.x - box.width;
    }
    // Too tall to open downward: slide up just enough to fit, as macOS and
    // Windows do, rather than flipping the whole menu above the pointer.
    if (top + box.height > window.innerHeight - MARGIN) top = window.innerHeight - MARGIN - box.height;
    setPosition({ left: Math.max(MARGIN, left), top: Math.max(MARGIN, top) });
  }, [anchor.x, anchor.y, anchor.parent]);

  // A submenu opened from the keyboard starts on its first row. The root menu
  // takes focus itself, without a highlighted row, so the arrow keys move
  // through it rather than nudging the selection on the plan behind it.
  const placed = position != null;
  useEffect(() => {
    if (!placed) return;
    const first = autoFocus
      ? ref.current?.querySelector<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)')
      : null;
    (first ?? ref.current)?.focus({ preventScroll: true });
  }, [autoFocus, placed]);

  useEffect(
    () => () => {
      if (hoverTimer.current != null) window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  const buttons = () =>
    Array.from(ref.current?.querySelectorAll<HTMLButtonElement>(':scope > button[role^="menuitem"]') ?? []).filter(
      (button) => !button.disabled,
    );

  const openSubmenu = useCallback((id: string, button: HTMLElement, focus: boolean) => {
    setOpenSub({ id, rect: button.getBoundingClientRect(), focus });
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // A key meant for an open submenu is handled there.
    if (!ref.current?.contains(event.target as Node) || (event.target as HTMLElement).closest('.plan-context-menu') !== ref.current) {
      return;
    }
    // The plan listens for bare keys on the window (arrows nudge, letters pick
    // tools). While the menu has focus they belong to the menu.
    event.stopPropagation();
    const list = buttons();
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (index: number) => {
      const next = list[(index + list.length) % list.length];
      next?.focus();
    };
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(current + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(current < 0 ? list.length - 1 : current - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      move(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      move(list.length - 1);
    } else if (event.key === 'ArrowRight') {
      const button = list[current];
      const id = button?.dataset.itemId;
      const item = items.find((entry) => entry.id === id);
      if (button && item && isItem(item) && item.submenu) {
        event.preventDefault();
        openSubmenu(item.id, button, true);
      }
    } else if (event.key === 'ArrowLeft') {
      if (onBack) {
        event.preventDefault();
        onBack();
      }
    } else if (event.key.length === 1 && /\S/.test(event.key) && !event.metaKey && !event.ctrlKey) {
      // Type-to-jump, the way native menus do.
      const key = event.key.toLowerCase();
      const start = current + 1;
      for (let i = 0; i < list.length; i++) {
        const button = list[(start + i) % list.length]!;
        const text = button.querySelector('.plan-context-label')?.textContent?.trim().toLowerCase() ?? '';
        if (text.startsWith(key)) {
          event.preventDefault();
          button.focus();
          break;
        }
      }
    }
  };

  const sub = openSub ? items.find((entry) => entry.id === openSub.id) : undefined;

  return (
    <>
      <div
        ref={ref}
        className="plan-context-menu"
        role="menu"
        aria-label={label}
        data-depth={depth}
        tabIndex={-1}
        style={
          position
            ? { left: position.left, top: position.top }
            : { left: anchor.parent?.right ?? anchor.x, top: anchor.parent?.top ?? anchor.y, visibility: 'hidden' }
        }
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
        onMouseLeave={(event) => {
          // Leaving the menu clears the highlight, unless the pointer went
          // into this row's open submenu.
          const into = event.relatedTarget as HTMLElement | null;
          if (into?.closest?.('.plan-context-menu')) return;
          if (!openSub && ref.current?.contains(document.activeElement)) ref.current.focus({ preventScroll: true });
        }}
      >
        {items.map((item) => {
          if ('separator' in item) {
            return <div key={item.id} className="plan-context-separator" role="separator" />;
          }
          if ('heading' in item) {
            return (
              <div key={item.id} className="plan-context-heading" role="presentation">
                {item.heading}
              </div>
            );
          }
          const hasSub = !!item.submenu?.some(isItem);
          const isOpen = openSub?.id === item.id;
          const classes = [
            item.danger ? 'is-danger' : '',
            isOpen ? 'is-open' : '',
            hasSub ? 'has-submenu' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={item.id}
              type="button"
              role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={item.checked !== undefined ? item.checked : undefined}
              aria-haspopup={hasSub ? 'menu' : undefined}
              aria-expanded={hasSub ? isOpen : undefined}
              aria-keyshortcuts={item.shortcut}
              data-item-id={item.id}
              className={classes || undefined}
              disabled={item.disabled || (item.submenu ? !hasSub : false)}
              onMouseEnter={(event) => {
                const button = event.currentTarget;
                // One highlight for mouse and keyboard, as in a native menu.
                if (!button.disabled) button.focus({ preventScroll: true });
                if (hoverTimer.current != null) window.clearTimeout(hoverTimer.current);
                // A short pause, so sweeping down the menu past a ▸ row does
                // not flash its submenu open and shut.
                hoverTimer.current = window.setTimeout(() => {
                  hoverTimer.current = null;
                  if (hasSub && !item.disabled) openSubmenu(item.id, button, false);
                  else setOpenSub(null);
                }, hasSub ? 120 : 200);
              }}
              onMouseLeave={() => {
                if (hoverTimer.current != null && !hasSub) {
                  window.clearTimeout(hoverTimer.current);
                  hoverTimer.current = null;
                }
              }}
              onClick={(event) => {
                if (hasSub) {
                  openSubmenu(item.id, event.currentTarget, event.detail === 0);
                  return;
                }
                onClose();
                item.onSelect?.();
              }}
              onKeyDown={(event) => {
                if (hasSub && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault();
                  openSubmenu(item.id, event.currentTarget, true);
                }
              }}
            >
              <span className="plan-context-icon" aria-hidden>
                {item.checked ? (
                  <svg width="12" height="12" viewBox="0 0 12 12">
                    <path d="M2.2 6.3 4.8 8.8 9.8 3.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : item.swatch ? (
                  <span className="plan-context-swatch" style={{ background: item.swatch }} />
                ) : (
                  item.icon ?? null
                )}
              </span>
              <span className="plan-context-label">{item.label}</span>
              {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
              {hasSub ? (
                <span className="plan-context-chevron" aria-hidden>
                  <svg width="8" height="10" viewBox="0 0 8 10">
                    <path d="M2 1.5 5.5 5 2 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {openSub && sub && isItem(sub) && sub.submenu ? (
        <MenuPanel
          key={openSub.id}
          entries={sub.submenu}
          anchor={{ x: openSub.rect.right, y: openSub.rect.top, parent: openSub.rect }}
          depth={depth + 1}
          label={sub.label}
          onClose={onClose}
          autoFocus={openSub.focus}
          onBack={() => {
            const id = openSub.id;
            setOpenSub(null);
            ref.current?.querySelector<HTMLButtonElement>(`[data-item-id="${CSS.escape(id)}"]`)?.focus();
          }}
        />
      ) : null}
    </>
  );
}

export default function PlanContextMenu({ at, items, onClose, label = 'Plan actions', anchorEl }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    // Capture, so a click anywhere closes the menu before that click is acted
    // on by whatever is underneath it.
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('.plan-context-menu')) return;
      if (anchorEl && target && anchorEl.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose, anchorEl]);

  if (!items.some(isItem)) return null;

  return createPortal(
    <MenuPanel
      entries={items}
      anchor={at}
      depth={0}
      label={label}
      onClose={onClose}
      autoFocus={false}
    />,
    document.body,
  );
}
