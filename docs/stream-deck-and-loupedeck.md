# Stream Deck and Loupedeck buttons

VenueDraft can put shortcuts on hardware button panels. The starter set is
**New plan, Hand tool, Quick rotate, Export, New asset and Quick calculator**.
More buttons are available: rotate left, select, undo, redo, zoom to fit, save,
place gear, export DXF, open plan and search.

A button press brings VenueDraft to the front, or starts it if it isn't running,
and runs the same command as the menu or ⌘K.

## Set up in one click

When VenueDraft starts and finds the Stream Deck app or the Loupedeck software
(Logi Options+) without the VenueDraft buttons, a card in the bottom corner
offers **Set up**. The same buttons are in **Settings → App → Stream Deck &
Loupedeck**. No marketplace is involved.

## Elgato Stream Deck

**Add buttons to Stream Deck** copies the VenueDraft plugin into Stream Deck's
Plugins folder and restarts Stream Deck once. The plugin brings its own
profiles for the XL (2 × 8), the regular 15-key deck and the Mini. When
VenueDraft starts, each deck switches to its VenueDraft profile, and when
VenueDraft quits, each deck goes back to what it showed before. The buttons
are also in the **VenueDraft** group of the action list.

The first time, Stream Deck may ask **Install Profile(s)?**. Click Install.
(After 1.4.0 the profiles are named "VenueDraft XL", "VenueDraft" and "VenueDraft
Mini"; you can delete the old "Groundplan" ones.)

### Pages that follow what you're doing

Each profile has five pages, and the deck flips to the one that fits:

- **Main**: nothing selected. New plan, Hand, Rotate, Export and the rest.
- **Item**: something selected. Rotate 90° and 15° both ways, Duplicate,
  Flip, Bring to front / Send to back, Group / Ungroup, nudge arrows (Option
  for a big nudge on the XL), and Done to deselect.
- **Wall**: editing a room wall. Previous / Next wall, Push out / Pull in,
  Push, Length, Curve, Edit room, Undo / Redo, Done.
- **View**: Hand (pan) tool on. Zoom in / out, Fit, rotate the view left /
  right, North up, 3D, Top, Grid, Snap.
- **Numbers**: the calculator is open. 0–9, point, + − × ÷, feet ('),
  inches ("), Delete, Tab and Enter. They type into the field that has focus.

Numbers wins over Wall, Wall over Item, Item over View.

To install on another computer by hand, use **Show plugin file** and
double-click `VenueDraft.streamDeckPlugin` there. The plugin is plain Node with
no dependencies, needs Stream Deck 6.6 or later, and never uses the network.

## Loupedeck Live and Loupedeck CT

**Set up Loupedeck** saves the VenueDraft profile to Downloads as
`VenueDraft for Loupedeck Live.lp5` (or `… CT.lp5`), shows it, and lists the
steps. Double-clicking an `.lp5` does nothing, so the steps go through the
Loupedeck app:

1. Open the Loupedeck app and click **Main Profile** at the top.
2. At the bottom of the list, click **Import profile**.
3. In Downloads, choose the `.lp5` file and click **Import**.
4. VenueDraft now shows under **Application Profiles**. With **Adapt to App**
   on, the profile comes up whenever VenueDraft is in front.

- 12 touch keys: New plan, Open plan, Save, Export / Hand, Select, Place gear,
  Quick calc / Rotate left, Rotate, Undo, Redo.
- Knobs: 1 turns through Undo / Redo and pressing it zooms to fit; 2 rotates
  and pressing it opens search; 3 and 4 presses are New asset and Export DXF.
- Round buttons: the starter set. The CT's square buttons are left free.
- Swipe the touch screen left or right for four more pages: **Item** (rotate
  15°, front/back, duplicate, flip, nudge arrows, Done), **Wall** (previous /
  next wall, push out / pull in, push, length, curve, edit room), **View**
  (zoom, fit, hand, rotate view, north, 3D, top, grid, snap) and **Numbers**
  (0–9, point, delete; press knob 5 for Enter). Loupedeck gives apps without a
  native plugin no way to change pages, so unlike Stream Deck these don't flip
  on their own.

## Updates and the Deck profiles section

When VenueDraft updates, it refreshes the Stream Deck plugin and restarts
Stream Deck if it's open, so the new profiles and pages load at once (1.4.1
copied the files but left Stream Deck running the old plugin). It also
rewrites the VenueDraft Loupedeck profile you imported with the new buttons,
keeping its own id, and restarts Logi Plugin Service. That happens once per
version, so a Loupedeck button you change by hand stays changed until the
next update.

**Settings → Deck profiles → Download deck profiles** saves every profile to
`Downloads/VenueDraft deck profiles`: the three `.streamDeckProfile` files
(double-click one to import it) and both `.lp5` files (import from the
Loupedeck app).

## Other panels (Logi Options+, Razer, X-keys, Companion…)

Each button is a link:

| Button | Link |
| --- | --- |
| New plan | `groundplan://run/new-plan` |
| Hand tool | `groundplan://run/hand` |
| Quick rotate | `groundplan://run/rotate` |
| Export | `groundplan://run/export` |
| New asset | `groundplan://run/new-asset` |
| Quick calculator | `groundplan://run/calculator` |

Make an action that opens a link (in Loupedeck, a **Custom action** of type
**Run**), paste the link and put it on a button. Settings lists every link with
a Copy button.

## How it works (for developers)

- `src/shell/control-surface.ts` is the single list of buttons. It maps each
  button key to a command ID, and only the commands on that list can be reached
  by a link. A web page can also open a `groundplan://` link (the browser asks
  the user first), so the list holds nothing that deletes data or reaches the
  AI bridge.
- The installed app registers the `groundplan` link type:
  - macOS and Linux get it from electron-builder `protocols`.
  - Windows gets it from `app.setAsDefaultProtocolClient` when the app starts.
  - Development copies never register it, so they never take links away from the installed app.
- Links arrive at `open-url` on macOS and on the command line on Windows and
  Linux, including `second-instance`. A press during startup waits until the
  window's renderer is listening, and only the latest press is kept.
- `resources/stream-deck/com.groundplan.controls.sdPlugin` is generated by
  `npm run make:stream-deck`, except `bin/plugin.js`.
  `npm run pack:stream-deck` also writes `release/VenueDraft.streamDeckPlugin`.
- `tools/control-surface-test.ts` does three things:
  - checks the links against the commands;
  - checks that the committed plugin matches the button list, and checks the zip;
  - runs `plugin.js` against a stand-in Stream Deck WebSocket server, on both the
    plugin's own WebSocket client (Node 20) and Node's built-in one.
- `src/main/stream-deck.ts` installs the plugin folder and restarts Stream
  Deck. Bundled profile pages must sit in a folder named after the page UUID
  in Stream Deck's base-32 form (`profilePageFolder`); any other name fails
  the import with "no pages in umbrella".
- The plugin switches one deck at a time, 6 s after Stream Deck starts, and
  retries each deck until one of its buttons appears there (`willAppear`):
  right after start-up, and while the one-time "Install Profile(s)" prompt is
  open, Stream Deck drops switches.
- Context pages: the renderer reports `pickControlContext(...)` over
  `control-surface:context`; main keeps the focused window's value and writes
  `context.json` (`{context}`) into the installed plugin folder
  (`writeStreamDeckContext`, atomic rename, skipped when the plugin isn't
  installed). `plugin.js` watches it and sends `switchToProfile` with
  `page` = index in `CONTROL_CONTEXTS` to decks already showing the profile.
  Number-pad and nudge buttons are keystroke actions: main types them into the
  focused VenueDraft window with `sendInputEvent`.
- `src/main/loupedeck.ts` builds the `.lp5` (a zip with ApplicationIcon.png,
  ApplicationInfo.json, ProfileInfo.json and metadata/LoupedeckPackage.yaml at
  its root, the yaml `name` equal to the profile name; read from a real export).
  It can also write
  `LogiPluginService/Applications/<Loupedeck20|Loupedeck30>/com.groundplan.app/`
  (`groundplan` on Windows) with the service stopped. Each button is a macro
  `$@Generic___@ExecuteApplication___groundplan://run/<key>`.
