/**
 * Select: the app's one dropdown picker.
 *
 * It is a drop-in for <select>: same props, same <option>/<optgroup> children,
 * same onChange event. Underneath it still renders the real <select>, which
 * keeps its id, aria-label, value and React onChange. That matters because:
 *   - existing CSS still lays the control out where the old select sat;
 *   - <label htmlFor> keeps working;
 *   - test scripts and assistants that set `select.value` and dispatch
 *     `change` keep working, and read `.options` / `.selectedOptions`.
 *
 * What changes is how it opens and reads. A click or Enter/Space/arrow on the
 * select opens a styled list (icon, name, one-line description, a check on the
 * chosen row) instead of the OS popup, and the value on the trigger swaps with
 * a short blur-and-slide when it changes. Picking a row sets the real
 * select's value and fires a real `change` event, so handlers see exactly what
 * a native pick would give them.
 *
 * Rich rows come from data attributes on <option>:
 *   data-description="One line under the name"
 *   data-swatch="#ff9900"          (a colour dot in place of an icon)
 * and from the `optionIcon` prop for real icons.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';

import './picker.css';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  /** An icon for a value, shown on the row and on the trigger. */
  optionIcon?: (value: string) => ReactNode;
  /** Width of the open list; defaults to the trigger's width, at least 200px. */
  menuWidth?: number;
};

type Row =
  | { kind: 'heading'; label: string; key: string }
  | {
      kind: 'option';
      key: string;
      value: string;
      label: string;
      description: string;
      swatch: string;
      disabled: boolean;
      index: number;
    };

function readRows(select: HTMLSelectElement): Row[] {
  const rows: Row[] = [];
  let group: HTMLOptGroupElement | null = null;
  Array.from(select.options).forEach((option, index) => {
    const parent = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
    if (parent && parent !== group) {
      group = parent;
      rows.push({ kind: 'heading', label: parent.label, key: `g${index}` });
    } else if (!parent) {
      group = null;
    }
    if (option.hidden) return;
    rows.push({
      kind: 'option',
      key: `o${index}`,
      value: option.value,
      label: option.text,
      description: option.dataset.description ?? '',
      swatch: option.dataset.swatch ?? '',
      disabled: option.disabled || !!parent?.disabled,
      index,
    });
  });
  return rows;
}

const OPEN_KEYS = new Set(['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4']);
const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let pickerSeq = 0;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { optionIcon, menuWidth, className, onMouseDown, onKeyDown, children, ...rest },
  forwarded,
) {
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const setRef = useCallback(
    (node: HTMLSelectElement | null) => {
      selectRef.current = node;
      if (typeof forwarded === 'function') forwarded(node);
      else if (forwarded) forwarded.current = node;
    },
    [forwarded],
  );
  const [open, setOpen] = useState(false);
  const [face, setFace] = useState<{ value: string; label: string } | null>(null);
  const [leaving, setLeaving] = useState<{ value: string; label: string; n: number } | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number; color: string; font: string } | null>(null);
  const idBase = useMemo(() => `vd-picker-${++pickerSeq}`, []);

  // Keep the trigger face in step with the real select, whoever changed it
  // (React props, a native pick, a test script, type-ahead).
  const syncFace = useCallback(() => {
    const select = selectRef.current;
    if (!select) return;
    const option = select.selectedOptions[0];
    const next = { value: select.value, label: option?.text ?? '' };
    setFace((current) => {
      if (current && current.value === next.value && current.label === next.label) return current;
      if (current && current.value !== next.value && !reducedMotion()) {
        setLeaving({ ...current, n: Date.now() });
      }
      return next;
    });
  }, []);
  useLayoutEffect(syncFace);
  useEffect(() => {
    const select = selectRef.current;
    if (!select) return;
    select.addEventListener('change', syncFace);
    return () => select.removeEventListener('change', syncFace);
  }, [syncFace]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), 220);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  // The face sits over the select. Both share an offset parent, so the
  // select's offset box is where the face goes.
  useLayoutEffect(() => {
    const select = selectRef.current;
    if (!select) return;
    // Give the face a containing block next to the select, so it scrolls and
    // clips with it inside scrolling panels and dialogs.
    const parent = select.parentElement;
    if (parent && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    const measure = () => {
      const style = getComputedStyle(select);
      const next = {
        left: select.offsetLeft,
        top: select.offsetTop,
        width: select.offsetWidth,
        height: select.offsetHeight,
        color: style.color,
        font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      };
      setBox((current) =>
        current &&
        current.color === next.color &&
        current.font === next.font &&
        current.left === next.left &&
        current.top === next.top &&
        current.width === next.width &&
        current.height === next.height
          ? current
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(select);
    if (select.offsetParent) observer.observe(select.offsetParent);
    if (select.parentElement) observer.observe(select.parentElement);
    return () => observer.disconnect();
  });

  const openMenu = () => {
    const select = selectRef.current;
    if (!select || select.disabled) return;
    select.focus({ preventScroll: true });
    setOpen(true);
  };

  const pick = (value: string) => {
    const select = selectRef.current;
    setOpen(false); 
    if (!select) return;
    select.focus({ preventScroll: true });
    if (select.value === value) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const icon = (value: string, swatch: string) =>
    swatch ? <span className="vd-picker-swatch" style={{ background: swatch }} /> : optionIcon?.(value) ?? null;

  const faceIcon = face ? icon(face.value, selectRef.current?.selectedOptions[0]?.dataset.swatch ?? '') : null;

  return (
    <>
      <select
        {...rest}
        ref={setRef}
        className={`vd-select${className ? ` ${className}` : ''}${open ? ' is-open' : ''}`}
        data-picker=""
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${idBase}-list` : undefined}
        onMouseDown={(event) => {
          onMouseDown?.(event);
          if (event.defaultPrevented || event.button !== 0) return;
          event.preventDefault();
          if (open) { setOpen(false); }
          else openMenu();
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented) return;
          if (OPEN_KEYS.has(event.key) || (event.altKey && event.key === 'ArrowDown')) {
            event.preventDefault();
            event.stopPropagation();
            openMenu();
          }
        }}
      >
        {children}
      </select>
      {box && face && (
        <span
          className={`vd-select-face${rest.disabled ? ' is-disabled' : ''}`}
          style={{ left: box.left, top: box.top, width: box.width, height: box.height, color: box.color, font: box.font }}
          aria-hidden="true"
        >
          <span className="vd-select-face-slot">
            {leaving && (
              <span key={`out-${leaving.n}`} className="vd-select-face-value is-leaving">
                {icon(leaving.value, '')}
                <span className="vd-select-face-label">{leaving.label}</span>
              </span>
            )}
            <span key={`in-${face.value}`} className={`vd-select-face-value${leaving ? ' is-entering' : ''}`}>
              {faceIcon}
              <span className="vd-select-face-label">{face.label}</span>
            </span>
          </span>
          <svg className="vd-select-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 3.75 5 6.75 8 3.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      )}
      {open && selectRef.current && (
        <PickerList
          id={`${idBase}-list`}
          anchor={selectRef.current}
          rows={readRows(selectRef.current)}
          value={selectRef.current.value}
          label={rest['aria-label'] ?? labelFor(selectRef.current)}
          width={menuWidth}
          icon={icon}
          onPick={pick}
          onClose={() => {
            setOpen(false); 
            selectRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
});

function labelFor(select: HTMLSelectElement): string {
  const label = select.labels?.[0]?.textContent?.trim();
  return label || select.title || 'Choose';
}

function PickerList({
  id,
  anchor,
  rows,
  value,
  label,
  width,
  icon,
  onPick,
  onClose,
}: {
  id: string;
  anchor: HTMLElement;
  rows: Row[];
  value: string;
  label: string;
  width?: number;
  icon: (value: string, swatch: string) => ReactNode;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const listId = id;
  const options = rows.filter((row): row is Extract<Row, { kind: 'option' }> => row.kind === 'option');
  const [active, setActive] = useState(() => {
    const at = options.findIndex((row) => row.value === value);
    return at >= 0 ? at : options.findIndex((row) => !row.disabled);
  });
  const [place, setPlace] = useState<{ left: number; top: number; width: number; maxHeight: number; up: boolean } | null>(null);
  const typed = useRef({ text: '', at: 0 });
  const hasDescriptions = options.some((row) => row.description);

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const w = Math.max(width ?? rect.width, 200);
    const below = window.innerHeight - rect.bottom - 10;
    const above = rect.top - 10;
    const natural = listRef.current?.scrollHeight ?? 320;
    const up = below < Math.min(natural, 240) && above > below;
    const maxHeight = Math.max(120, Math.min(360, up ? above - 6 : below - 6));
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - w - 8);
    setPlace({ left, top: up ? rect.top - 6 : rect.bottom + 6, width: w, maxHeight, up });
  }, [anchor, width]);

  // Focus stays on the select (the combobox pattern); keys are read here,
  // ahead of the app's own shortcuts, so arrows never nudge the selection.
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const handler = (event: KeyboardEvent) => onKeyRef.current(event);
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, []);
  useEffect(() => {
    const id = options[active] ? `${listId}-${active}` : '';
    if (id) anchor.setAttribute('aria-activedescendant', id);
    else anchor.removeAttribute('aria-activedescendant');
    return () => anchor.removeAttribute('aria-activedescendant');
  });

  useLayoutEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [active, place]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (listRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const onBlur = () => onClose();
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('resize', onBlur);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('resize', onBlur);
      window.removeEventListener('blur', onBlur);
    };
  }, [anchor, onClose]);

  const step = (from: number, delta: number) => {
    if (!options.length) return from;
    let next = from;
    for (let i = 0; i < options.length; i++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next].disabled) return next;
    }
    return from;
  };

  onKeyRef.current = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    event.stopPropagation();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((current) => step(current, 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setActive((current) => step(current, -1));
        return;
      case 'Home':
        event.preventDefault();
        setActive(step(-1, 1));
        return;
      case 'End':
        event.preventDefault();
        setActive(step(options.length, -1));
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (options[active] && !options[active].disabled) onPick(options[active].value);
        return;
      case 'Escape':
        event.preventDefault();
        onClose();
        return;
      case 'Tab':
        onClose();
        return;
      case 'Meta':
      case 'Control':
      case 'Alt':
      case 'Shift':
        return;
      default:
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          const now = Date.now();
          typed.current.text = (now - typed.current.at > 700 ? '' : typed.current.text) + event.key.toLowerCase();
          typed.current.at = now;
          const hit = options.findIndex((row) => !row.disabled && row.label.toLowerCase().startsWith(typed.current.text));
          if (hit >= 0) setActive(hit);
          event.preventDefault();
        }
    }
  };

  let optionNo = -1;
  return createPortal(
    <div
      ref={listRef}
      id={id}
      className={`vd-picker${place?.up ? ' is-up' : ''}${hasDescriptions ? ' has-descriptions' : ''}`}
      role="listbox"
      aria-label={label}
      style={
        place
          ? {
              left: place.left,
              width: place.width,
              maxHeight: place.maxHeight,
              ...(place.up ? { bottom: window.innerHeight - place.top } : { top: place.top }),
            }
          : { visibility: 'hidden', left: 0, top: 0 }
      }
    >
      {rows.map((row) => {
        if (row.kind === 'heading') {
          return (
            <div key={row.key} className="vd-picker-heading" role="presentation">
              {row.label}
            </div>
          );
        }
        optionNo += 1;
        const n = optionNo;
        const selected = row.value === value;
        const glyph = icon(row.value, row.swatch);
        return (
          <div
            key={row.key}
            id={`${id}-${n}`}
            data-index={n}
            role="option"
            aria-selected={selected}
            aria-disabled={row.disabled || undefined}
            className={`vd-picker-row${selected ? ' is-selected' : ''}${n === active ? ' is-active' : ''}${row.disabled ? ' is-disabled' : ''}`}
            style={{ animationDelay: `${Math.min(n, 8) * 14}ms` }}
            onMouseMove={() => !row.disabled && n !== active && setActive(n)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => !row.disabled && onPick(row.value)}
          >
            {glyph && <span className="vd-picker-icon">{glyph}</span>}
            <span className="vd-picker-text">
              <span className="vd-picker-name">{row.label || ' '}</span>
              {row.description && <span className="vd-picker-description">{row.description}</span>}
            </span>
            <svg className="vd-picker-check" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 6.25 5 8.75 9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
