/**
 * Where the window finds the 3D view's seat view (seat-view.ts) for the AI
 * bridge. Kept apart from seat-view.ts so App does not pull three.js into its
 * own bundle: the 3D view stays lazy-loaded.
 */
import type { SeatView } from './seat-view.js';
import type { WalkView } from './walk-view.js';
import type { SavedView } from '../../format/saved-views.js';

/** What the 3D view on screen offers for saved views (Plan3DView). */
export interface ViewsControl {
  /** Saves where the camera is now. */
  save: (name?: string) => Promise<SavedView | null>;
  /** Reads the plan's views again after something else changed them. */
  reload: () => void;
  /** The plan's views, in order. */
  list: () => SavedView[];
}

/** The seat view of the 3D view on screen; null while the 3D view is closed. */
export const seatControl: { current: SeatView | null; views: ViewsControl | null; walk: WalkView | null } = {
  current: null,
  views: null,
  walk: null,
};
