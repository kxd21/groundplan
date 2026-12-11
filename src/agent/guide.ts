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
- Positions you read (get_plan, get_object) and positions you set (place_items, set_object) are the center of the object AS DRAWN, so a value you read can be written straight back.
- rotationDeg is clockwise on screen. Labels and objects outside the walls (negative x or y) are fine: room names and "PRE FUNCTION" notes usually sit outside.

## How to work
1. help once (you are reading it), then get_plan. It gives the room size, counts by name and object ids. Use nameContains or nearXFt/nearYFt to look at part of a big plan.
2. search_library to find exact names ("60in round", "double door", "6ft x 30 table", "truss", "projector"). Use the name it returns; a made-up name is drawn as a labelled box.
3. Build with the specific tools, and batch with run_steps (up to 100 calls in one round trip, each still its own Undo).
4. Look at your work: get_plan_image returns a picture of the drawing. Give region to zoom in and labelIds: true to print ids on every object so you can fix the right one. Do this after every major step; it catches what numbers do not.
5. Check the numbers: get_report kind "seating" (chairs, tables, target), "counts", "load", "cables", "av", "brief", "allocation" (needs against owned stock).
6. save_plan when the user is happy (path makes a copy), export_plan for pdf/svg/dxf/png/csv, pull-sheet, hang-plot or report without dialogs.

## Which tool for which job
- Plans: new_plan, open_plan (list_recent_plans gives paths), save_plan. plan_versions save before a big change so the user can go back; restore brings a snapshot back as one Undo step; rename and delete tidy them.
- Old Room Viewer shows: fix_show lists items drawn twice on one spot; apply true removes them, then save_plan to a new path keeps a fixed copy.
- Gear list (Gear tab): gear_list import {path} reads a pull sheet PDF; status, add rows by department, tick prep, compare against the plan, link, export-csv.
- Wrong scale: scale_plan {dimensionId, lengthFt} rescales the whole plan to one known dimension.
- Stacks and stairs: stacks attach / attach-stairs so things move together; detach to free them.
- Saved seating looks: seating_presets list, or delete one by name.
- Teaching the user: point them to Help in the title bar (the tour, every tool, keyboard shortcuts, Quick actions, connecting their AI). run_command guide.open opens the tour; help.shortcuts opens the shortcut list.
- Schedule fields: schedule_field fills purpose, channel, power or notes on an item's schedule row.
- Layout kits (the app calls them ready-made layouts; the rail's Add gear panel places single pieces): layout_kits list (its suggested kit matches the brief's headcount and layout, else the biggest kit that fits the room), apply {id} builds a saved setup into this room, save {name} keeps this plan's setup for reuse.
- Plan folders: plan_folders list/create/rename/move/remove, add-current files the open plan; files never leave the disk.
- Gear inventory: edit_gear add/update/duplicate/remove changes the shop's own list; quantityOwned drives pull sheet shortfalls. Ask before removing.
- Room: new_plan (rectangle, rounded, circle, L, U), set_room, set_room_outline (any polygon), add_columns, draw_arc for curved walls, dimension_room.
- From a venue PDF: read_pdf_plan then build_from_pdf (walls at true size, PDF underneath, tables and airwalls).
- Tracing a picture: trace_image {path} puts a floor plan image or PDF faded and locked under the drawing. Scale it (widthFt, or scale with two points and their real length), check with get_plan_image, then draw the walls with set_room_outline.
- Airwalls and doors are library items: search_library "airwall" (runs 4' to 40', 16' tall, a pass door panel, a panel stack), "roll-up door" and "sectional door" (hotel load-in doors, 8'x8' to 20'x16'). Doors file as doors, so 3D opens them in the wall. A plain divider line: draw shape "line". Areas: draw "rect"/"ellipse".
- Seating: fill_seating for the whole floor (theatre, classroom, banquet, crescent, cabaret, U-shape, reception...). maxSeats caps it; seatsPerTable is the chairs actually set ("crescent rounds of 6" = 6). frontClearanceFt keeps rows off the stage end. Re-running it replaces the previous layout. For one block in one place, place one table + chairs and array_grid/duplicate_objects. set_table_seats and number_tables fix up tables afterwards.
- Stage: add_stage with the CENTER, size and facing (where the audience is: "top" by default, "bottom" for a stage near the top wall). It returns the deck and leg build list.
- Gear: place_items (up to 200 per call, rotation optional). Items that would overlap are refused with what they hit: move them, or set allowOverlap for things that sit on others (a podium on a stage).
- Drape and truss runs: place one section, then add_section on it (count for a straight run, turnDeg to turn a corner about the joint). get_object shows a section's joints and run. Where a family has no joints yet, array_grid with gapXFt 0 lays sections end to end.
- Drape rules the app applies for you: a drape's height comes from its name (8 ft when the name gives none) and nothing stands over 16 ft; a placed section is 10 ft unless the name gives a length. Tech drape ("10' x 4' Tech Drape", 3-5 ft) masks a FOH or tech table: it never takes screens and does not join regular runs. A screen placed in a drape run is cut into it, and in 3D the drape line stands 12 in over the tallest screen with a valance above and a skirt below each screen.
- Lifts: search_library "lift" (Genie personnel lifts; scissor lifts where the library has them) and place them like any gear; Front/Side and 3D show their height.
- Anywhere in space: place_items takes x, y, elevationFt (or onTopOf an id) and rotationDeg for every item, so gear can stand on a stage, ride a lift, sit on a table or hang in the air. get_object says what an item is, its width, depth and height, its height above the floor, its weight (estimated when the library has none), what it is rated to carry and what it rests on or clashes with.
- Clashes and weight: check_space finds objects that occupy the same space in 3D and supports carrying more than their maker rates them for: Genie SLA-5/10 1,000 lb, SLA-15/20 800 lb, SLA-25 and ST-25 Super Tower 650 lb (an unnamed "Genie Lift" counts as 650; these are at an 18 in load center and less further out), Sumner lifts by model, scissor lift 500 lb, stage deck 150 lb per square foot, tripod speaker stand 150 lb, folding table 150 lb of gear, drape carries fabric only. Touching truss sections are one run: its span sets the allowed load from the F34 12 in box, F33 triangle or 20.5 in box load tables, and a lift under a run carries its share of everything hung on it. Run it after placing gear up high or on other gear, and tell the user plainly about anything over or not rated. It is a planning check, never a rigging sign-off. Each copy keeps its own height, even stacked at one x/y (a line array on a lift). Truss weighs from makers' sheets (12 in box 4.2 lb/ft and 12.3 lb a corner block, 20.5 in box 8.8 lb/ft and 35 lb a block); velour drape and Da-Lite Fast-Fold 16:9 kits have real weights too. The plan and 3D view outline problem items in red. The user sees the same overloads and clashes as a warnings count in the status bar; clear them before calling a plan done.
- Heights: set_elevation puts objects at a height above the floor (a flown projector, a hung speaker, truss trim). get_object reports elevationFt (elevationGuessed means the app's usual height for that kind of thing).
- AV: calculate_projection (screen size for the back row, throw distances per lens, brightness, sight-line warnings), place_projector (at the right throw from a screen), add_led_wall, add_cable_run (power, audio, video, network, fiber, dmx; a point's heightFt counts a rise up a truss in the length).
- Editing: set_object (exact center, facing, size, name), move_objects / rotate_objects / set_height / duplicate_objects / delete_objects, align_objects, flip_objects, set_stacking, group_objects / ungroup_objects, set_color, set_wall_distance, copy_objects + paste_objects (also between windows).
- Lighting trees (place_items "Light Tree") are crank-up stands unless the name says truss ("Truss Light Tree") or pipe ("Pipe Light Tree", Schedule 40 on a base). A height in the name sets the crossbar (default 12 ft, pipe 10 ft). Lights hang under truss or a tree's crossbar when moved onto it (move_objects to its center line); moved off, they stand on the floor. check_clearance lists overlaps and blocked exits before you hand a plan back. After moving tall gear (speakers, cameras, truss) near the audience, seat_view rate shows any seats that lost their view of the screens. aim_lights points lights at a spot (beams show in 3D). If a 3D screenshot shows \"Graphics reset. Redrawing…\", wait a few seconds and take it again: the view rebuilds itself.
- Text: add_label, then edit_text for size (points), bold, rotation. Dimensions: add_dimension.
- Layers: list_layers, set_layer (show, hide, lock, leave off print, or show one layer only). set_object_state hides or locks single objects. Objects land on a layer by what they are; your tools can still edit locked layers.
- Company inventory: list_inventory (groups and departments in crew order, or the items in one; mounting "ground" or "flown" splits floor gear from flown gear, e.g. a ground-stacked Kiva from a flown one), get_inventory_item (one item's details: size, department, owned, notes, views), update_inventory_item (rename, change department, footprint, owned, notes). These change the library, not the plan.
- Show paperwork: set_show_info (client, venue, dates, headcount) prints in the title block and drives the reports.
- Old shows: show_health scores the plan and lists what needs a look (lone drape, chairs facing away, items drawn twice, gear with no 3D model); select_objects the ids to show the user. fix_show finds items drawn twice (apply: true removes them); then save_plan with a new path, never over the original.
- Floors: a plan can have several floors (a balcony, a mezzanine, a raised area, a second storey). floors add makes one at heightFt and switches to it; new items land on the active floor, floors switch changes it, move_items moves objects. floors add_stairs / add_elevator link two floors (stairs get 7 in risers, so a 14 ft climb is about 22 ft long; leave that much room). Front and side views show each floor's height and the difference between them. walk_3d walks at standing height in 3D, up the stairs (walk_to) and in elevators (ride), to show a client how guests get around.
- Views: set_view mode "top" | "front" | "side" | "3d" switches what the window shows; in 3D, camera (fit, front, top, left, right), turnDeg and zoom aim it (3D is the plan the same way round: plan left is 3D left, and left/right are the audience's) and walls3d sets how walls draw; present: true is Present mode for showing a client. get_plan_image view "front" | "side" | "3d" lets YOU see heights and the room in 3D (it switches back afterwards).
- The window: get_selection (what the user has selected, for "this" and "these"), select_objects (show the user what you mean; zoom: true takes them there, like clicking an item in the Layers list), set_view (fit, turn the view, interfaceSize for bigger or smaller text and buttons when the user asks), seat_view (sit in a chair in 3D to show a client the view from it, with distances to the screens and stage; measure pins a distance between two objects or points on screen; rate colors every chair by its view of the screens and lists the worst seats), list_views / save_view / go_to_view / delete_view (named 3D camera angles kept with the plan, for walking a client through the room), export_3d (a 3D picture, a video through the saved views, or the seat ratings PDF for the client), run_command (any menu command by id; "list" shows them), list_windows / use_window / open_plan_beside for two plans side by side.
- The app: get_settings / set_settings (units, snapping, print title block, default colors; the AI assistants section is the user's), get_app_info (version, what is new in recent releases, everything you can do; checkForUpdate asks for an update), control_surfaces (Stream Deck plugin, Loupedeck / deck profiles; "loupedeck-layout" says what each Loupedeck key and knob does).
- Starting over: clear_plan takes off all seating, gear, or the stage in one Undo step.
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
