/**
 * Top / Front / Side editor view modes.
 *
 * Top is the familiar plan canvas. 3D stands the room and its gear up
 * (Plan3DView.tsx). Front and Side are elevation viewports:
 * horizontal axis follows plan X or plan Y; vertical axis is elevation.
 */

export type PlanViewMode = 'top' | 'front' | 'side' | '3d';

/**
 * Window event that aims the 3D camera for the user's AI assistant (set_view
 * camera / turnDeg / zoom / walls3d). Detail: { camera?: 'fit' | 'front' |
 * 'top' | 'left' | 'right'; turnDeg?: number; zoom?: number; walls3d?: 'auto' | 'up' | 'low' }.
 */
export const PLAN_3D_CAMERA_EVENT = 'venuedraft:3d-camera';

export function planViewLabel(v: PlanViewMode): string {
  switch (v) {
    case 'top':
      return 'Top';
    case 'front':
      return 'Front';
    case 'side':
      return 'Side';
    case '3d':
      return '3D';
  }
}

/**
 * Which plan axis drives the horizontal position in an elevation view.
 * Front looks along plan Y (uses X); side looks along plan X (uses Y).
 * Top has no elevation axis.
 */
export function elevationAxis(v: PlanViewMode): 'x' | 'y' | null {
  if (v === 'front') return 'x';
  if (v === 'side') return 'y';
  return null;
}
