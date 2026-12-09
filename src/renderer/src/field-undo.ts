/**
 * Decides who gets Cmd/Ctrl+Z when a text field has focus: the field or the plan.
 *
 * The plan's undo used to stand aside whenever any input had focus, so the
 * field could keep its own text undo. But Properties fields keep focus after
 * Enter commits them. Type 30 into Rotation, press Enter, press Cmd+Z: the
 * field went back to "0" while the table stayed turned, and the plan's undo
 * never ran. That read as "undo is broken".
 *
 * The rule now, as in Figma and Vectorworks: while you are part way through
 * typing, Cmd+Z undoes your typing. Once the value is committed (Enter, Tab,
 * or leaving the field) or you have not typed since focusing it, Cmd+Z undoes
 * the plan.
 */

/** Fields with typing that has not been committed yet. */
const typing = new WeakSet<EventTarget>();
let installed = false;

/** Starts tracking typing. Safe to call more than once. */
export function installFieldUndoTracking(doc: Document = document): void {
  if (installed) return;
  installed = true;
  // Capture phase, so a handler that stops propagation cannot hide an event.
  doc.addEventListener('input', (event) => {
    if (event.target) typing.add(event.target);
  }, true);
  // `change` is the browser saying the value was committed: Enter in a text
  // field, leaving it, or picking a value in a select / checkbox / colour.
  doc.addEventListener('change', (event) => {
    if (event.target) typing.delete(event.target);
  }, true);
  doc.addEventListener('focusin', (event) => {
    if (event.target) typing.delete(event.target);
  }, true);
  doc.addEventListener('focusout', (event) => {
    if (event.target) typing.delete(event.target);
  }, true);
  // Enter commits Properties fields even where the value ends up unchanged
  // (so no `change` fires); treat it as the end of typing too.
  doc.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Enter' && event.target && isTextLike(event.target)) {
      const target = event.target as HTMLElement;
      if (target.tagName !== 'TEXTAREA') typing.delete(target);
    }
  }, true);
}

function isTextLike(target: EventTarget): boolean {
  const el = target as HTMLElement;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.isContentEditable;
}

/** True when this field has typing that Cmd+Z should undo inside the field. */
export function fieldHasUncommittedTyping(target: EventTarget | null): boolean {
  return !!target && typing.has(target);
}

