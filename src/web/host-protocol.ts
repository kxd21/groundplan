/**
 * Messages between the browser build and a page that embeds it in an iframe
 * (NIM's Show plans). Both sides are the same origin; each checks
 * `event.origin` and `event.source` before reading anything.
 *
 * NIM keeps a copy of this file at `src/lib/groundplan/host-protocol.ts`.
 * Change both together and bump `GROUNDPLAN_HOST_PROTOCOL`.
 */
export const GROUNDPLAN_HOST_PROTOCOL = 1;

export interface PlanFile {
  /** File name only, e.g. `Ballroom.rv4` or `Ballroom.rv4.groundplan.json`. */
  name: string;
  bytes: ArrayBuffer;
}

/** Editor to host. */
export type EditorMessage =
  | { source: 'groundplan'; protocol: number; type: 'ready'; version: string }
  | { source: 'groundplan'; protocol: number; type: 'opened'; planName: string }
  | { source: 'groundplan'; protocol: number; type: 'dirty'; dirty: boolean }
  | {
      source: 'groundplan';
      protocol: number;
      type: 'saved';
      requestId: string;
      planName: string;
      /** The plan first, then its sidecars. */
      files: PlanFile[];
    };

/** Host to editor. */
export type HostMessage =
  | {
      source: 'groundplan-host';
      protocol: number;
      type: 'open';
      planName: string;
      files: PlanFile[];
      readOnly?: boolean;
    }
  | { source: 'groundplan-host'; protocol: number; type: 'new'; readOnly?: boolean }
  | {
      source: 'groundplan-host';
      protocol: number;
      type: 'save-result';
      requestId: string;
      ok: boolean;
      message?: string;
    };

export function isHostMessage(value: unknown): value is HostMessage {
  return (
    !!value &&
    typeof value === 'object' &&
    (value as { source?: unknown }).source === 'groundplan-host' &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}
