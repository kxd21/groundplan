/**
 * The DOM pieces the browser build draws itself: the menu bar, message boxes,
 * file pickers, the save-name prompt and small notices. The desktop app gets
 * these from the operating system.
 */
import type { MessageBoxOptions, OpenDialogOptions } from './shims/electron.js';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) node.append(child);
  return node;
}

function overlay(): { backdrop: HTMLDivElement; panel: HTMLDivElement; close: () => void } {
  const panel = el('div', { className: 'gpw-dialog' });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const backdrop = el('div', { className: 'gpw-backdrop' }, [panel]);
  document.body.append(backdrop);
  return { backdrop, panel, close: () => backdrop.remove() };
}

/** Electron's `showMessageBox`: resolves with the index of the button pressed. */
export function messageBox(options: MessageBoxOptions): Promise<{ response: number; checkboxChecked: boolean }> {
  const buttons = options.buttons?.length ? options.buttons : ['OK'];
  const cancelId =
    options.cancelId ??
    Math.max(
      0,
      buttons.findIndex((label) => /^(cancel|no|not now|later|close)$/i.test(label.replace(/&/g, ''))),
    );
  return new Promise((resolve) => {
    const { panel, close } = overlay();
    if (options.title) panel.append(el('h2', { textContent: options.title }));
    panel.append(el('p', { className: 'gpw-message', textContent: options.message }));
    if (options.detail) panel.append(el('p', { className: 'gpw-detail', textContent: options.detail }));
    let checkbox: HTMLInputElement | null = null;
    if (options.checkboxLabel) {
      checkbox = el('input', { type: 'checkbox', checked: Boolean(options.checkboxChecked) });
      panel.append(el('label', { className: 'gpw-check' }, [checkbox, ` ${options.checkboxLabel}`]));
    }
    const finish = (response: number) => {
      window.removeEventListener('keydown', onKey, true);
      close();
      resolve({ response, checkboxChecked: Boolean(checkbox?.checked) });
    };
    const row = el('div', { className: 'gpw-buttons' });
    buttons.forEach((label, index) => {
      const button = el('button', {
        type: 'button',
        textContent: label.replace(/&/g, ''),
        className: index === (options.defaultId ?? 0) ? 'gpw-primary' : '',
      });
      button.addEventListener('click', () => finish(index));
      row.append(button);
    });
    panel.append(row);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(cancelId);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        finish(options.defaultId ?? 0);
      }
    };
    window.addEventListener('keydown', onKey, true);
    (row.querySelector('.gpw-primary') as HTMLButtonElement | null)?.focus();
  });
}

/** Asks for a file name for a save, prefilled from the desktop code's suggestion. */
export function askFileName(title: string, suggested: string, hint: string): Promise<string | null> {
  return new Promise((resolve) => {
    const { panel, close } = overlay();
    panel.append(el('h2', { textContent: title || 'Save' }));
    const input = el('input', { type: 'text', value: suggested, className: 'gpw-input' });
    input.setAttribute('aria-label', 'File name');
    panel.append(input);
    if (hint) panel.append(el('p', { className: 'gpw-detail', textContent: hint }));
    const finish = (value: string | null) => {
      close();
      resolve(value);
    };
    const cancel = el('button', { type: 'button', textContent: 'Cancel' });
    const save = el('button', { type: 'button', textContent: 'Save', className: 'gpw-primary' });
    cancel.addEventListener('click', () => finish(null));
    save.addEventListener('click', () => finish(input.value.trim() || null));
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') finish(input.value.trim() || null);
      if (event.key === 'Escape') finish(null);
    });
    panel.append(el('div', { className: 'gpw-buttons' }, [cancel, save]));
    input.focus();
    const dot = suggested.indexOf('.');
    input.setSelectionRange(0, dot > 0 ? dot : suggested.length);
  });
}

function acceptFor(options: OpenDialogOptions): string {
  const extensions = (options.filters ?? [])
    .flatMap((filter) => filter.extensions)
    .filter((ext) => ext && ext !== '*');
  if ((options.filters ?? []).some((filter) => filter.extensions.includes('*'))) return '';
  return extensions.map((ext) => `.${ext}`).join(',');
}

/**
 * Lets the person pick files from their computer.
 *
 * Browsers only open a file picker from a click, so when the request arrives
 * without one (after an await, say) a small prompt supplies the click.
 */
export function pickFiles(options: OpenDialogOptions): Promise<File[] | null> {
  const properties = options.properties ?? [];
  const directory = properties.includes('openDirectory');
  const input = el('input', { type: 'file', multiple: properties.includes('multiSelections') || directory });
  if (directory) input.setAttribute('webkitdirectory', '');
  const accept = directory ? '' : acceptFor(options);
  if (accept) input.accept = accept;

  return new Promise((resolve) => {
    let settled = false;
    let prompt: { close: () => void } | null = null;
    const finish = (files: File[] | null) => {
      if (settled) return;
      settled = true;
      prompt?.close();
      resolve(files && files.length ? files : null);
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish(null));

    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (activation?.isActive) {
      input.click();
      return;
    }
    const shown = overlay();
    prompt = shown;
    shown.panel.append(el('h2', { textContent: options.title || (directory ? 'Choose a folder' : 'Choose a file') }));
    const choose = el('button', { type: 'button', textContent: directory ? 'Choose folder…' : 'Choose file…', className: 'gpw-primary' });
    const cancel = el('button', { type: 'button', textContent: 'Cancel' });
    choose.addEventListener('click', () => input.click());
    cancel.addEventListener('click', () => finish(null));
    shown.panel.append(el('div', { className: 'gpw-buttons' }, [cancel, choose]));
    choose.focus();
  });
}

/** Hands a file from the in-memory disk to the browser's downloads. */
export function downloadBytes(name: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes.slice()], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

let noticeTimer: ReturnType<typeof setTimeout> | null = null;
export function notice(text: string, tone: 'info' | 'error' = 'info'): void {
  let node = document.getElementById('gpw-notice');
  if (!node) {
    node = el('div', { id: 'gpw-notice' });
    node.setAttribute('role', 'status');
    document.body.append(node);
  }
  node.textContent = text;
  node.className = tone === 'error' ? 'gpw-notice gpw-error' : 'gpw-notice';
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => node?.classList.add('gpw-hidden'), tone === 'error' ? 9000 : 4000);
}

export function openPrintWindow(html: string): void {
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    win.addEventListener('load', () => win.print());
  }
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

/* ------------------------------------------------------------------ menu bar */

export interface MenuItem {
  label?: string;
  role?: string;
  type?: string;
  accelerator?: string;
  enabled?: boolean;
  visible?: boolean;
  checked?: boolean;
  submenu?: MenuItem[];
  click?: (item: unknown, win: unknown, event: unknown) => void;
}

/** Roles the browser can honour; the rest (quit, devtools, window sizing) are desktop-only. */
const EDIT_ROLES: Record<string, string> = {
  cut: 'cut',
  copy: 'copy',
  paste: 'paste',
  delete: 'delete',
  selectAll: 'selectAll',
  selectall: 'selectAll',
};

function itemLabel(item: MenuItem): string {
  if (item.label) return item.label.replace(/&/g, '');
  if (item.role && EDIT_ROLES[item.role]) {
    const role = EDIT_ROLES[item.role];
    return role === 'selectAll' ? 'Select All' : role[0].toUpperCase() + role.slice(1);
  }
  return '';
}

function runItem(item: MenuItem): void {
  if (item.click) {
    item.click(item, null, {});
    return;
  }
  if (item.role && EDIT_ROLES[item.role]) document.execCommand(EDIT_ROLES[item.role]);
}

function usable(item: MenuItem): boolean {
  if (item.visible === false) return false;
  if (item.type === 'separator') return true;
  if (item.submenu) return item.submenu.some((child) => child.type !== 'separator' && usable(child));
  return Boolean(item.click || (item.role && EDIT_ROLES[item.role]));
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
function acceleratorText(accelerator: string): string {
  return accelerator
    .replace(/CmdOrCtrl|CommandOrControl/g, isMac ? '⌘' : 'Ctrl')
    .replace(/Shift/g, isMac ? '⇧' : 'Shift')
    .replace(/Alt|Option/g, isMac ? '⌥' : 'Alt')
    .replace(/\+/g, isMac ? '' : '+');
}

interface Shortcut {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
  item: MenuItem;
}
let shortcuts: Shortcut[] = [];

function parseAccelerator(accelerator: string, item: MenuItem): Shortcut | null {
  const parts = accelerator.split('+');
  const key = parts.pop()?.toLowerCase();
  if (!key) return null;
  return {
    mod: parts.some((part) => /^(CmdOrCtrl|CommandOrControl|Cmd|Command|Ctrl|Control)$/i.test(part)),
    shift: parts.some((part) => /^shift$/i.test(part)),
    alt: parts.some((part) => /^(alt|option)$/i.test(part)),
    key: key === 'plus' ? '+' : key,
    item,
  };
}

function collect(items: MenuItem[]): void {
  for (const item of items) {
    if (item.submenu) collect(item.submenu);
    else if (item.accelerator && item.click && item.enabled !== false) {
      const parsed = parseAccelerator(item.accelerator, item);
      if (parsed) shortcuts.push(parsed);
    }
  }
}

/** Shortcuts the page itself already handles; the menu must not fire them twice. */
const PAGE_OWNED = new Set(['a']);
/** Shortcuts that also belong to text fields (copy, paste, select all…). */
const TEXT_SAFE = new Set(['s', 'o', 'n', 'p', 'k', ',', 'e', 'i', '0']);

export function installShortcutListener(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (document.querySelector('.gpw-backdrop')) return;
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      const match = shortcuts.find(
        (shortcut) =>
          shortcut.mod &&
          shortcut.key === key &&
          shortcut.shift === event.shiftKey &&
          shortcut.alt === event.altKey,
      );
      if (!match || PAGE_OWNED.has(key)) return;
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (typing && !TEXT_SAFE.has(key)) return;
      event.preventDefault();
      runItem(match.item);
    },
    true,
  );
}

function closeMenus(bar: HTMLElement): void {
  bar.querySelectorAll('.gpw-menu.open').forEach((node) => node.classList.remove('open'));
}

function renderSubmenu(items: MenuItem[], bar: HTMLElement): HTMLDivElement {
  const list = el('div', { className: 'gpw-submenu' });
  list.setAttribute('role', 'menu');
  let lastWasSeparator = true;
  for (const item of items.filter(usable)) {
    if (item.type === 'separator') {
      if (!lastWasSeparator) list.append(el('div', { className: 'gpw-separator' }));
      lastWasSeparator = true;
      continue;
    }
    lastWasSeparator = false;
    if (item.submenu) {
      const nested = el('div', { className: 'gpw-menu gpw-nested' });
      const trigger = el('button', { type: 'button', className: 'gpw-item', textContent: `${itemLabel(item)}` });
      trigger.append(el('span', { className: 'gpw-accel', textContent: '›' }));
      nested.append(trigger, renderSubmenu(item.submenu, bar));
      trigger.addEventListener('click', (event) => {
        event.stopPropagation();
        nested.classList.toggle('open');
      });
      list.append(nested);
      continue;
    }
    const button = el('button', {
      type: 'button',
      className: 'gpw-item',
      disabled: item.enabled === false,
      textContent: `${item.type === 'checkbox' || item.type === 'radio' ? (item.checked ? '✓ ' : '   ') : ''}${itemLabel(item)}`,
    });
    button.setAttribute('role', 'menuitem');
    if (item.accelerator) button.append(el('span', { className: 'gpw-accel', textContent: acceleratorText(item.accelerator) }));
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      closeMenus(bar);
      runItem(item);
    });
    list.append(button);
  }
  if (list.lastElementChild?.classList.contains('gpw-separator')) list.lastElementChild.remove();
  return list;
}

let menuListenersInstalled = false;

/**
 * Draws the app's menu bar. `extra` adds menus the browser build owns, such as
 * downloading the open plan.
 */
export function renderMenuBar(template: MenuItem[] | null, extra: MenuItem[] = []): void {
  const bar = document.getElementById('gpw-menubar');
  if (!bar) return;
  bar.replaceChildren();
  shortcuts = [];
  const menus = [...(template ?? []), ...extra];
  collect(menus);
  for (const top of menus) {
    if (!top.submenu || !usable(top)) continue;
    const label = itemLabel(top);
    if (!label || /^groundplan$/i.test(label) || /^window$/i.test(label)) {
      // The macOS app menu and Window menu are desktop furniture.
      if (!/^groundplan$/i.test(label)) continue;
    }
    const menu = el('div', { className: 'gpw-menu' });
    const trigger = el('button', { type: 'button', className: 'gpw-top', textContent: label });
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      const open = menu.classList.contains('open');
      closeMenus(bar);
      if (!open) menu.classList.add('open');
    });
    trigger.addEventListener('mouseenter', () => {
      if (bar.querySelector('.gpw-menu.open') && !menu.classList.contains('open')) {
        closeMenus(bar);
        menu.classList.add('open');
      }
    });
    menu.append(trigger, renderSubmenu(top.submenu, bar));
    bar.append(menu);
  }
  if (menuListenersInstalled) return;
  menuListenersInstalled = true;
  document.addEventListener('click', () => closeMenus(bar));
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenus(bar);
  });
}
