/**
 * Gliding highlight for button groups.
 *
 * In a group of buttons (segmented controls, tab strips, toolbar groups) one
 * soft highlight sits under the button the pointer or keyboard focus is on,
 * and glides to the next one instead of each button lighting up on its own.
 *
 * It is one document-level listener, so every group that matches
 * GLIDE_GROUPS gets it with no change to the component. The highlight is the
 * group's ::before (see picker.css), placed through CSS variables, so no DOM
 * is added inside React-owned elements.
 */

export const GLIDE_GROUPS = [
  '.seg',
  '.tool-options-seg',
  '.inspector-tabs',
  '.panel-tabs',
  '.equipment-source-tabs',
  '.seating-settings-tabs',
  '.object-tools-group',
  '.print-orientation',
  '.calc-spread-mode',
  '.view-turn',
].join(', ');

let installed = false;

function place(host: HTMLElement, target: HTMLElement) {
  // The highlight is the host's ::before, placed from the host's own corner.
  // Some groups are pinned `position: static` by older rules (the docked
  // inspector tabs are), and then ::before would measure from some ancestor
  // instead, landing off the tabs. Relative with no offsets moves nothing.
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const hostRect = host.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const fresh = !host.hasAttribute('data-glide');
  if (fresh) host.setAttribute('data-glide-jump', '');
  host.style.setProperty('--glide-x', `${rect.left - hostRect.left - host.clientLeft + host.scrollLeft}px`);
  host.style.setProperty('--glide-y', `${rect.top - hostRect.top - host.clientTop + host.scrollTop}px`);
  host.style.setProperty('--glide-w', `${rect.width}px`);
  host.style.setProperty('--glide-h', `${rect.height}px`);
  host.style.setProperty('--glide-r', getComputedStyle(target).borderRadius || '8px');
  host.setAttribute('data-glide', '');
  if (fresh) requestAnimationFrame(() => host.removeAttribute('data-glide-jump'));
}

function clear(host: HTMLElement) {
  host.removeAttribute('data-glide');
}

function segmentFor(target: EventTarget | null): { host: HTMLElement; segment: HTMLElement } | null {
  if (!(target instanceof Element)) return null;
  const segment = target.closest<HTMLElement>('button, [role="tab"], [role="radio"], a[href]');
  if (!segment) return null;
  const host = segment.parentElement?.closest<HTMLElement>(GLIDE_GROUPS);
  if (!host || !host.contains(segment)) return null;
  if (segment instanceof HTMLButtonElement && segment.disabled) return { host, segment: host };
  return { host, segment };
}

export function installGlide(doc: Document = document) {
  if (installed) return;
  installed = true;
  let current: HTMLElement | null = null;
  const move = (event: Event) => {
    const hit = segmentFor(event.target);
    if (current && (!hit || hit.host !== current)) {
      clear(current);
      current = null;
    }
    if (!hit || hit.segment === hit.host) return;
    current = hit.host;
    place(hit.host, hit.segment);
  };
  doc.addEventListener('pointerover', move, true);
  doc.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(':focus-visible')) return;
    move(event);
  });
  doc.addEventListener('pointerleave', () => {
    if (current) clear(current);
    current = null;
  });
  doc.addEventListener('focusout', (event) => {
    if (current && !current.contains(event.relatedTarget as Node | null) && !current.matches(':hover')) {
      clear(current);
      current = null;
    }
  });
}
