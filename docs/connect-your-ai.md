# Let your own AI draw in Groundplan

Groundplan has no AI built in and never asks for an API key. If you already
use an AI assistant that can connect to tools over MCP (Claude Desktop,
ChatGPT desktop, Cursor, and others), you can let it draw in the plan you have
open. Whatever it costs runs on your own assistant account.

Once connected, your assistant can call `help` for a short guide. The same guide,
with every tool listed, is in [AI quick start](ai-quick-start.md).

## Connect in one click

1. Open Groundplan and go to **Settings → App → AI assistants**.
2. Press **Connect** next to your AI app: **Claude Desktop**, **ChatGPT
   desktop / Codex**, **Cursor** or **Windsurf**. Groundplan turns the
   assistant switch on and adds itself to that app's tool settings. Nothing
   else in that file changes, and the file as it was is kept beside it as
   `…before-groundplan`.
3. Restart the AI app (Groundplan tells you how for each one).
4. Ask it: *"Use the Groundplan tools. Call help first, then get_plan, and
   tell me what is in the plan I have open."*

**Disconnect** takes Groundplan out of that app again. If you move or
reinstall Groundplan, the row says so: press **Connect** once more.

## Any other assistant: let it set itself up

Press **Copy instructions for my AI** and paste them into your assistant.
They contain the exact command for your copy of Groundplan, where each app
keeps its settings, and what to do first once connected. An assistant that
can edit files or run commands (Claude Code, Codex, Cursor's agent) does the
setup itself; any other walks you through it.

- **Claude Code:** press **Copy Claude Code command** and run it in a
  terminal. It looks like
  `claude mcp add --scope user groundplan -- /Applications/Groundplan.app/Contents/MacOS/Groundplan --mcp`.
- **By hand:** **Copy configuration** gives the JSON block for apps that keep
  an `mcpServers` list:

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

ChatGPT desktop and Codex use `~/.codex/config.toml` instead:

```toml
[mcp_servers.groundplan]
command = "/Applications/Groundplan.app/Contents/MacOS/Groundplan"
args = ["--mcp"]
```

On Windows the command is the path of `Groundplan.exe`. Use the copy from
Settings rather than typing it, because it has the exact path of the copy you
are running.

| App | Settings file |
| --- | --- |
| Claude Desktop | Mac `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json` |
| ChatGPT desktop / Codex | `~/.codex/config.toml` |
| Cursor | `~/.cursor/mcp.json` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |

ChatGPT in a web browser cannot reach programs on your computer, so use the
desktop app.

## What to ask

Keep Groundplan open while you talk to the assistant. Everything it does shows
up in the window as it happens, and every change is on Groundplan's own Undo.

- "Start a new plan called Grand Ballroom, 132 by 69 feet."
- "Put double doors on the back wall at 40 and 92 feet, and one on the left wall."
- "Draw air walls across the room at 44 and 88 feet and label them."
- "Build a 24 by 12 foot stage, 24 inches high, against the front wall."
- "Seat 200 at 72 inch rounds of 10, banquet style."
- "Show me the plan" (it takes a picture of the drawing to check its work).
- "Undo that" or "save the plan."

## How it finds its way around

- Lengths are in **feet**, measured from the **top-left corner of the room as
  it appears on screen**: x to the right, y down.
- The **front of the room is the bottom wall**. That is where stages are built
  and the way seating faces, the same as the Room and Seating panels.
- Items are looked up in your equipment library by name (`search_library`).
  A name Groundplan does not know is drawn as a labelled box.

## Tools the assistant gets

About sixty tools: reading the plan back, pictures of it to check its work,
rooms, doors, seating, stages, drape and truss runs, AV, layers, reports,
export to PDF, SVG, DXF, PNG and CSV, and Undo. The full list, with what each
does, is in [AI quick start](ai-quick-start.md).

## Privacy and safety

- It is **off by default** and only runs while the switch is on.
- Groundplan listens on this computer only (`127.0.0.1`), with a random key
  that changes every launch. The key is kept in Groundplan's settings folder,
  readable by your user account only. Web pages cannot connect.
- **Connect** writes one `groundplan` entry into that app's settings file and
  nothing else; it never sends anything anywhere.
- The assistant can only do what the window's own buttons do. Opening a plan
  or starting a new one still asks before throwing away unsaved work.

## For developers

From a checkout, `npm run mcp:live` runs the same server under `tsx`, and
`npm run test:agent` exercises it end to end. The code is in `src/agent/`
(protocol and stdio server), `src/main/agent-bridge.ts` (the local listener) and
`src/main/agent-tools.ts` (feet → plan units, routed through the IPC handlers).
The older headless server (`npm run mcp`) still edits `.rv4` files with no app
running; see [agent-commands.md](agent-commands.md).
