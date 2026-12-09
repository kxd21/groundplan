# Let your own AI draw in Groundplan

Groundplan has no AI built in and never asks for an API key. If you already
use an AI assistant that can connect to tools over MCP (Claude Desktop,
ChatGPT desktop, Cursor, and others), you can let it draw in the plan you have
open. Whatever it costs runs on your own assistant account.

Once connected, your assistant can call `help` for a short guide. The same guide,
with every tool listed, is in [AI quick start](ai-quick-start.md).

## Turn it on

1. Open Groundplan.
2. Go to **Settings → App → AI assistants** and tick
   **Let an AI assistant on this computer draw in Groundplan**.
3. Press **Copy configuration** and paste it into your assistant's MCP
   settings. In Claude Desktop that is **Settings → Developer → Edit Config**;
   merge it into the `mcpServers` section if you already have one.
4. Restart the assistant. Groundplan should appear in its list of tools.

The configuration points at Groundplan itself with `--mcp`, for example on a
Mac:

```json
{
  "mcpServers": {
    "groundplan": {
      "command": "/Applications/Groundplan.app/Contents/MacOS/Groundplan",
      "args": ["--mcp"]
    }
  }
}
```

Use the copy from Settings rather than typing it: it has the exact path of the
copy of Groundplan you are running.

## What to ask

Keep Groundplan open while you talk to the assistant. Everything it does shows
up in the window as it happens, and every change is on Groundplan's own Undo.

- "Start a new plan called Grand Ballroom, 132 by 69 feet."
- "Put double doors on the back wall at 40 and 92 feet, and one on the left wall."
- "Draw air walls across the room at 44 and 88 feet and label them."
- "Build a 24 by 12 foot stage, 24 inches high, against the front wall."
- "Seat 200 at 72 inch rounds of 10, banquet style."
- "Show me the plan" (it takes a screenshot to check its work).
- "Undo that" or "save the plan."

## How it finds its way around

- Lengths are in **feet**, measured from the **top-left corner of the room as
  it appears on screen**: x to the right, y down.
- The **front of the room is the bottom wall**. That is where stages are built
  and the way seating faces, the same as the Room and Seating panels.
- Items are looked up in your equipment library by name (`search_library`).
  A name Groundplan does not know is drawn as a labelled box.

## Tools the assistant gets

| Tool | What it does |
| --- | --- |
| `get_plan` | Room size, counts, and objects with their ids and positions |
| `get_plan_image` | A screenshot of the window |
| `new_plan`, `open_plan`, `save_plan` | Files |
| `set_room`, `set_room_outline` | Room as a standard shape or any polygon |
| `search_library`, `place_items` | Find and place equipment, doors, furniture |
| `fill_seating` | Whole-room seating in any Seating panel style |
| `add_stage` | Stage from stock decks with stairs |
| `read_pdf_plan`, `build_from_pdf` | Read a venue floor plan PDF (scale, room, airwalls, rounds, stages) and build a plan from it with the PDF locked underneath. For a picture-only PDF, pass `roomPoints` (clicks inside the room, as % of the page) and `roomWidthFt` |
| `add_label`, `draw`, `add_dimension` | Text, lines/rectangles/ellipses, dimensions |
| `move_objects`, `rotate_objects`, `duplicate_objects`, `array_grid`, `delete_objects` | Edit what is there |
| `undo`, `redo` | Same as the toolbar buttons |

## Privacy and safety

- It is **off by default** and only runs while the switch is on.
- Groundplan listens on this computer only (`127.0.0.1`), with a random key
  that changes every launch. The key is kept in Groundplan's settings folder,
  readable by your user account only. Web pages cannot connect.
- The assistant can only do what the window's own buttons do. Opening a plan
  or starting a new one still asks before throwing away unsaved work.

## For developers

From a checkout, `npm run mcp:live` runs the same server under `tsx`, and
`npm run test:agent` exercises it end to end. The code is in `src/agent/`
(protocol and stdio server), `src/main/agent-bridge.ts` (the local listener) and
`src/main/agent-tools.ts` (feet → plan units, routed through the IPC handlers).
The older headless server (`npm run mcp`) still edits `.rv4` files with no app
running; see [agent-commands.md](agent-commands.md).
