/**
 * What an assistant reads before a big job: the `help` tool returns this, and
 * docs/ai-quick-start.md carries the same text for people setting one up.
 *
 * Written for a model that has never seen VenueDraft. Every rule in here was
 * checked against the running app by rebuilding a real show through the
 * bridge alone; keep it that way when tools change.
 */
export const AGENT_GUIDE = `# Driving VenueDraft

VenueDraft draws floor plans for live events: the room, staging, seating, AV, rigging, drape and the paperwork that goes with them. Your tools act on the plan open in the user's window, through the same code as a click, so everything you do shows up live and is on the app's Undo.

## Coordinates
- Every length is in FEET. Positions are measured from the top-left corner of the room as it looks on screen: x to the right, y DOWN.
- The bottom wall is the default "front" (stage end). Seating faces it unless you say otherwise (fill_seating front: "top" | "left" | "right", or a point with faceXFt/faceYFt).
- Positions you read (get_plan, get_object) and positions you set (place_items, set_object) are the centre of the object AS DRAWN, so a value you read can be written straight back.
- rotationDeg is clockwise on screen. Labels and objects outside the walls (negative x or y) are fine: room names and "PRE FUNCTION" notes usually sit outside.

## How to work
1. get_plan first. It gives the room size, counts by name and object ids. Use nameContains or nearXFt/nearYFt to look at part of a big plan.
2. search_library to find exact names ("60in round", "double door", "6ft x 30 table", "truss", "projector"). Use the name it returns; a made-up name is drawn as a labelled box.
3. Build with the specific tools, and batch with run_steps (up to 100 calls in one round trip, each still its own Undo).
4. Look at your work: get_plan_image returns a picture of the drawing. Give region to zoom in and labelIds: true to print ids on every object so you can fix the right one. Do this after every major step; it catches what numbers do not.
5. Check the numbers: get_report kind "seating" (chairs, tables, target), "counts" (the pull sheet), "load", "cables", "av", "brief".
6. save_plan when the user is happy (path makes a copy), export_plan for pdf/svg/dxf/png/csv without dialogs.

## Which tool for which job
- Room: new_plan (rectangle, rounded, circle, L, U), set_room, set_room_outline (any polygon), add_columns, draw_arc for curved walls, dimension_room.
- From a venue PDF: read_pdf_plan then build_from_pdf (walls at true size, PDF underneath, tables and airwalls).
- Air walls and partitions: draw shape "line". Areas: draw "rect"/"ellipse".
- Seating: fill_seating for the whole floor (theatre, classroom, banquet, crescent, cabaret, U-shape, reception...). maxSeats caps it; seatsPerTable is the chairs actually set ("crescent rounds of 6" = 6). frontClearanceFt keeps rows off the stage end. Re-running it replaces the previous layout. For one block in one place, place one table + chairs and array_grid/duplicate_objects. set_table_seats and number_tables fix up tables afterwards.
- Stage: add_stage with the CENTRE, size and facing (where the audience is: "top" by default, "bottom" for a stage near the top wall). It returns the deck and leg build list.
- Gear: place_items (up to 200 per call, rotation optional). Items that would overlap are refused with what they hit: move them, or set allowOverlap for things that sit on others (a podium on a stage).
- Drape and truss runs: place one section, then add_section on it (count for a straight run, turnDeg to turn a corner about the joint). get_object shows a section's joints and run. Where a family has no joints yet, array_grid with gapXFt 0 lays sections end to end.
- AV: calculate_projection (screen size for the back row, throw distances per lens, brightness, sight-line warnings), place_projector (at the right throw from a screen), add_led_wall, add_cable_run (power, audio, video, network, fiber, dmx).
- Editing: set_object (exact centre, facing, size, name), move_objects / rotate_objects / set_height / duplicate_objects / delete_objects, align_objects, flip_objects, set_stacking, group_objects / ungroup_objects, set_color, set_wall_distance, copy_objects + paste_objects (also between windows).
- Lights hang on truss or a light tree when moved onto it (move_objects to its centre line); moved off, they stand on the floor. check_clearance lists overlaps and blocked exits before you hand a plan back.
- Text: add_label, then edit_text for size (points), bold, rotation. Dimensions: add_dimension.
- Layers: list_layers, set_layer (show, hide, lock, leave off print, or show one layer only). set_object_state hides or locks single objects. Objects land on a layer by what they are; your tools can still edit locked layers.
- Show paperwork: set_show_info (client, venue, dates, headcount) prints in the title block and drives the reports.
- Old shows: show_health scores the plan and lists what needs a look (lone drape, chairs facing away, items drawn twice, gear with no 3D model); select_objects the ids to show the user. fix_show {path} removes items drawn twice and saves a copy, never over the original.
- The window: get_selection (what the user has selected, for "this" and "these"), select_objects (show the user what you mean), set_view (fit, turn the view, interfaceSize for bigger or smaller text and buttons when the user asks), run_command (any menu command by id; "list" shows them), list_windows / use_window / open_plan_beside for two plans side by side.
- Mistakes: undo (steps) and redo, exactly like the user's Undo.

## Good habits
- Say what you are about to change before a big edit, and never save over a plan the user opened without asking.
- Prefer one fill_seating or array_grid to hundreds of single placements.
- Ids can change after undo, reopening or a seating re-run. If an id is refused, call get_plan again.
- When a tool refuses, its reason says what to do next. Read it rather than retrying the same call.

## Example: a 300-seat banquet with a stage
1. new_plan {name: "Gala", widthFt: 80, depthFt: 120}
2. add_stage {xFt: 40, yFt: 114, widthFt: 32, depthFt: 12}   (against the bottom wall, audience above)
3. search_library {query: "72in round"}, then fill_seating {style: "banquet", chair: "Banquet Chair 18\\" × 20\\"", table: "Round 72\\"", seatsPerTable: 10, maxSeats: 300, frontClearanceFt: 20}
4. get_plan_image {} to look, get_report {kind: "seating"} to count
5. place_items for the bars, FOH table and doors, add_label for the room names, dimension_room
6. export_plan {format: "pdf", path: "~/Desktop/Gala.pdf", scale: "fit"}
`;
