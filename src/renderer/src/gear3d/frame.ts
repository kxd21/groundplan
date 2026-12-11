/**
 * Plan ↔ 3D world coordinates, in one place.
 *
 * The plan draws +y up the page. The 3D world is three.js's right-handed
 * frame (+y up off the floor), and seen from above +x runs right and +z runs
 * down the screen. So plan (x, y) sits at world (x, −y): with z = +y the
 * whole room came out as a mirror image (what was on the left in 2D showed
 * on the right in 3D).
 *
 * Every conversion between plan units and world metres goes through here.
 */
import { UNITS_PER_INCH } from '../../../format/units.js';
import { IN } from './kit.js';

/** World metres per plan unit. */
export const M = IN / UNITS_PER_INCH;

/** Plan x (units) → world x (metres). */
export const worldX = (x: number): number => x * M;
/** Plan y (units) → world z (metres). */
export const worldZ = (y: number): number => -y * M;
/** World x (metres) → plan x (units). */
export const planX = (x: number): number => x / M;
/** World z (metres) → plan y (units). */
export const planY = (z: number): number => -z / M;

/**
 * World yaw (rotation about +y, radians) that turns a model's local +z (its
 * front) onto the plan direction `facing` (atan2(dy, dx) on the plan).
 */
export const yawFacing = (facing: number): number => facing + Math.PI / 2;

/**
 * World yaw that turns local +x onto the plan direction `angle`. A plan turn
 * of +θ (counter-clockwise on the page) is a world yaw of +θ.
 */
export const yawAlong = (angle: number): number => angle;

/** Plan direction or offset (dx, dy) → world (dx, dz), same units. */
export const dirToWorld = (dx: number, dy: number): [number, number] => [dx, -dy];
