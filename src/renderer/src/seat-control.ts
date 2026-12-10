/**
 * Where the window finds the 3D view's seat view (seat-view.ts) for the AI
 * bridge. Kept apart from seat-view.ts so App does not pull three.js into its
 * own bundle: the 3D view stays lazy-loaded.
 */
import type { SeatView } from './seat-view.js';

/** The seat view of the 3D view on screen; null while the 3D view is closed. */
export const seatControl: { current: SeatView | null } = { current: null };
