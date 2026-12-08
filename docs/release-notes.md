## Groundplan __VERSION__

**[Download Groundplan](https://kxd21.github.io/groundplan/download/)** picks
the right installer for your computer. Already installed? Use
**Help → Check for Updates**.

> **Mac, first launch only:** if macOS says it "could not verify" Groundplan,
> click **Done**, open **System Settings → Privacy & Security**, scroll to the
> bottom and click **Open Anyway**. Groundplan is free, so we don't pay
> Apple's $99 yearly fee that removes this warning.

### New in this build

- **New app icon:** a clean paper-plan design that matches macOS and
  Windows, with a simpler version at small sizes.
- **Smart snapping:** dragged items catch on nearby edges, walls and line
  ends, with blue guides and live distances. Hold ⌘ (Ctrl on Windows) to drag
  freely.
- **Measure across several points** with a running total.
- **Turn the plan view:** 90° steps, any angle, trackpad rotate, and a
  north-up reset.
- **Stream Deck and Loupedeck buttons:** New plan, Hand tool, Quick rotate,
  Export, New asset, Quick calculator and more. A press brings Groundplan
  forward and runs the command.
- **Item editing is split:** quick edits sit in the top bar, and exact numbers
  live in Properties, with ⓘ tips instead of long inline text. Dark mode loses
  its blue tint, and the last steel-blue greys are gone in every theme.
- **Reload gear** button, and Room Viewer's stock chair now counts in the
  pull sheet.
- **Shows on external drives** stay visible, and the list refreshes when a
  drive is plugged in.
- **Right-click menus** on the plan and in Layers, with submenus, Paste
  here, Paste to replace, and a picker for stacked items.
- **Dialogs follow dark mode**, and the calculator has a proper title bar and
  tabs.
- **Your own AI can do more:** it gets a report of what changed after each
  command, can make exact edits, and can lay cable runs.
- **Build a plan from a PDF:** File → Build Plan from PDF traces a venue
  drawing into a new plan.
- **Calmer Layers panel:** a Figma-style layer tree with an eye and a lock on
  each item, tool names beside the rail icons, and a tidier Properties panel.
- **Fixes from rebuilding a real show:** Delete works again, chair and table
  counts are right, Edit stage rebuilds in place, Front and Side views use real
  heights, and locked doors show an Unlock button when you point at them.

### Also in 1.3.7

- **Two plans side by side:** open a second plan next to the first one, and
  pop the calculator out into its own window.
- **Projector lens and screen calculators** in Calculate: throw distance from
  the lens ratio, and screen size from the image and the room.
- **Chairs and tables from Room Viewer's own shape libraries** now draw the way
  Room Viewer drew them in real shows, instead of as plain boxes.
- The Layers tab lines up, and the tool rail no longer runs off small screens.

### Also in 1.3.6

- **The plan window matches the new design:** a top bar with Plan, Gear and
  Inventory, a tool row, and a refreshed Room panel and New Plan dialog.
- **Open plan works again.** It could be refused with "request rejected from
  an untrusted renderer". The top bar no longer overlaps the Mac window
  buttons.
- **Groundplan remembers the files you open,** so it doesn't ask you to pick
  them again after a restart. A plan can no longer get stuck on "Opening…".
- **Updates show their progress:** the percent downloaded, then Verify and
  Restart.
- **Quit brings the save prompt to the front,** so a hidden window can't
  block it.
- **Moving several selected items together** works again after an Undo.

### A cleaner, faster workspace

- A new look throughout, with a Guide panel that walks through quick drawing
  and every tool.
- Placing gear needs no confirm step: click to drop. While placing, **R** /
  **Shift+R** turns the next piece 15° and **[ ]** turns it 90°.
- The gear list is grouped by category. Press **Tab** to hide the panels,
  **F** to focus one layer, and use Present mode to show the plan cleanly.
- A live **Pull sheet** tab compares what the plan needs with what you own.

### Gear

- Pull sheet gear, DXF symbol import, and a clear **Add gear** panel.

### Columns and curves

- Edit a column's exact size and position, and draw measured arcs: click
  both ends and the bow, or type a radius.

### Bring your own AI

- **Settings → App → AI assistants** lets an assistant you already use
  (Claude Desktop, ChatGPT desktop, Cursor or any MCP client) draw in
  Groundplan. There's no built-in AI and no API key, and it's off by default.
- Seat caps on table layouts now drop the tables left without chairs.

### Room Viewer plans open as Room Viewer drew them

- Walls draw at their real 4″ thickness, door openings cut through them, and
  dashed lines stay dashed: Groundplan now reads each line's own pen and fill
  from .rv4/.rs4 files instead of guessing. Files still save back byte for byte.
- Labels open at the size Room Viewer gave them, and zoom to fit keeps the
  room's dimension strings on the sheet.

### Equipment and catalog

- Room Viewer's own shape libraries (828 shapes, under their original names
  and categories) come with the app as starter equipment.
- Catalog updates download again; they had been reported as "offline".
- Starter icons such as chairs, 6′ tables and screens no longer drop in tilted.
- The banquet and arena starting layouts centre the stage and keep it clear of
  the tables.

### Security

- Updated Electron and Vite to versions with current security fixes.

### Easier to read, quicker to use

- Every panel is readable in the light theme. The selected room shape, **Save
  room**, the calculator's active tab, and its ÷ × − + ^ keys were near-white on
  white; the calculator's **=** key was invisible in the dark theme.
- Gear and Inventory follow the light theme instead of sitting on a black
  background, and use the same compact header as Plan, which gives the list
  almost 80px more room.
- Zoom to fit, and every newly opened plan, frames the room's own dimension
  strings instead of cutting them off at the sheet edge.
- New single-key tools: **L** line, **R** rectangle, **E** ellipse. **V**
  (Select), listed in Keyboard shortcuts all along, now works.
- The calculator no longer leaves an empty band beside itself when the side
  panel is closed, so the drawing keeps that width.
- New Plan's name and attendance fields match the rest of the dialog, and the
  starting-layout descriptions wrap inside their cards.

### Seating that matches how shows get built

- Three clear intents: **Fill the room**, **Place a bank**, and **One piece**
  (hands off to Place for a single chair or table).
- Furniture comes first, with hospitality defaults (banquet chair / round 60″)
  and a Merge starter path when the library is empty.
- Clearances stay on Spacing; style picks are chip buttons; Place shows the
  live seat count on the button.
- Starter inventory tops up placeable seating on Windows installs so Place
  seating is not stuck empty after a gear-first setup.

### Cleaner dialogs and menus

- Sheets, docks, Settings, New Plan, Insert, Stage, Trace, and Folder Workspace
  share one header language: mark, eyebrow, title, and square close.
- Ribbon Create/More menus, the plan context menu, and the command palette match
  the same chrome.

### Seating planner reliability

- Chair and table pickers now show only the correct top-down furniture; front,
  side, and rear elevations and unrelated production assets stay out.
- Live capacity uses the selected chair and table footprints, the room outline,
  aisle settings, stages, and ground-level objects already occupying the plan.
- Generated chairs are checked for outline overlap, not only center-point
  overlap. Impossible chair counts around a table are reduced and explained.
- Seating previews settle after typing instead of repeatedly clearing and
  repainting, and placed layouts no longer select thousands of objects at once.
- Spacing controls now use plain production terms such as **Wall to stage**,
  **Stage to first row**, **Cross-aisle width**, and **Table center-to-center**.

### Build the show, not just the drawing

- A real show brief now travels with the plan: client, venue, dates, attendance,
  layout goals, stage, screens, accessibility, rigging, power, and egress.
- Show Setup compares the drawing with that brief and gives every issue a direct
  route to the tool that resolves it.
- Room, stage, seating, gear, inventory, and issue/export work now follow one
  guided production flow.

### Faster room and layout work

- New Plan starts with the show and room, then lands directly on the drawing.
- Layout kits can place named, countable equipment with its real outline instead
  of anonymous boxes.
- Stage, seating, screen, and accessible-space requirements are recognized from
  the drawing and retained when the plan reopens.

### Cleaner professional workspace

- One permanent activity rail for Files, Assets, Room, Stage, Seating, Show
  Setup, Properties, and Calculate.
- Browse, Place, Inspect, Setup, and Draw share one resizable dock rather than
  repeatedly covering or shifting the plan.
- Tool icons, text entry, light/dark contrast, plan orientation, and compact
  window behavior received a full usability pass.

### Easier first install and sharing

- A redesigned download page detects the visitor’s computer and offers one
  primary installer, with a built-in Share action.
- The macOS disk image includes the complete drag-to-Applications and one-time
  Gatekeeper instructions in the installer window.

### Download page

Share [kxd21.github.io/groundplan/download](https://kxd21.github.io/groundplan/download/)
for an OS-detected installer button, or choose a file below.

| Machine | File |
| --- | --- |
| Mac, Apple silicon | `Groundplan-__VERSION__-mac-arm64.dmg` |
| Mac, Intel | `Groundplan-__VERSION__-mac-x64.dmg` |
| Windows 10/11 | `Groundplan-Setup-__VERSION__-win-x64.exe` |
| Windows, no admin | `Groundplan-Portable-__VERSION__-win-x64.exe` |
| Linux (x64) | `Groundplan-__VERSION__-linux-x64.AppImage` |

### First open

- **macOS 15/26 and later:** open Groundplan once, click Done, then open
  **System Settings → Privacy & Security**, scroll to the bottom and click
  **Open Anyway**.
- **Why Macs warn:** Groundplan is free, so we don't pay Apple's yearly developer subscription ($99 a year) that would make this warning go away.
- **macOS 14 and earlier:** Control-click Groundplan → **Open** → **Open**.
- **Windows:** SmartScreen → **More info** → **Run anyway**.

Full instructions: [docs/installation.md](https://github.com/kxd21/groundplan/blob/main/docs/installation.md)
