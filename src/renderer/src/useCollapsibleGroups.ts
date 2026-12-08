import { useEffect, type RefObject } from 'react';

/**
 * Makes every `.tool-group` heading (`> .tool-label`) inside `root` a
 * DialKit-style collapsible section header: click or Enter/Space folds the
 * group, and the folded set is remembered by heading text.
 *
 * The groups are rendered in many places, so instead of threading state
 * through each one this keeps the DOM in step after every change. The
 * attributes it sets (data-collapsed, role, aria-expanded) are not owned by
 * React, so re-renders leave them alone.
 */
const STORAGE_KEY = 'groundplan.collapsedGroups';

function readCollapsed(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeCollapsed(set: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    /* storage full or blocked: folding still works for this session */
  }
}

const HEADING = '.tool-group > .tool-label';

function keyOf(label: Element): string {
  return (label.textContent ?? '').trim();
}

export function useCollapsibleGroups(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const collapsed = readCollapsed();

    const apply = () => {
      for (const label of host.querySelectorAll<HTMLElement>(HEADING)) {
        const key = keyOf(label);
        if (!key) continue;
        const group = label.parentElement as HTMLElement;
        const isCollapsed = collapsed.has(key);
        if (group.dataset.collapsible !== 'true') group.dataset.collapsible = 'true';
        if ((group.dataset.collapsed === 'true') !== isCollapsed) {
          group.dataset.collapsed = isCollapsed ? 'true' : 'false';
        }
        if (label.getAttribute('role') !== 'button') label.setAttribute('role', 'button');
        if (label.tabIndex !== 0) label.tabIndex = 0;
        const expanded = isCollapsed ? 'false' : 'true';
        if (label.getAttribute('aria-expanded') !== expanded) label.setAttribute('aria-expanded', expanded);
      }
    };

    const toggle = (label: Element) => {
      const key = keyOf(label);
      if (!key) return;
      if (collapsed.has(key)) collapsed.delete(key);
      else collapsed.add(key);
      writeCollapsed(collapsed);
      apply();
    };

    const onClick = (event: MouseEvent) => {
      const label = (event.target as Element | null)?.closest?.(HEADING);
      if (label && host.contains(label)) toggle(label);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const label = (event.target as Element | null)?.closest?.(HEADING);
      if (!label || !host.contains(label)) return;
      event.preventDefault();
      toggle(label);
    };

    apply();
    const observer = new MutationObserver(apply);
    observer.observe(host, { childList: true, subtree: true });
    host.addEventListener('click', onClick);
    host.addEventListener('keydown', onKey);
    return () => {
      observer.disconnect();
      host.removeEventListener('click', onClick);
      host.removeEventListener('keydown', onKey);
    };
  }, [root]);
}
