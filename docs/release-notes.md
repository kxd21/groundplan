## Groundplan __VERSION__

Installers for a first-time setup. Existing copies can update from
**Help → Check for Updates** or from a signed update folder on a USB drive.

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

- **macOS 15/26 and later:** open Groundplan once, click Done, then use
  **System Settings → Privacy & Security → Open Anyway**.
- **macOS 14 and earlier:** Control-click Groundplan → **Open** → **Open**.
- **Windows:** SmartScreen → **More info** → **Run anyway**.

Full instructions: [docs/installation.md](https://github.com/kxd21/groundplan/blob/main/docs/installation.md)
