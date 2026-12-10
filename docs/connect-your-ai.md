# Let your own AI draw in VenueDraft

VenueDraft has no AI built in and never asks for an API key. If you already
use an AI assistant that can connect to tools over MCP (Claude Desktop,
ChatGPT desktop, Cursor, and others), you can let it draw in the plan you have
open. Whatever it costs runs on your own assistant account.

Once connected, your assistant can call `help` for a short guide. The same guide,
with every tool listed, is in [AI quick start](ai-quick-start.md).

## Connect in one click

1. Open VenueDraft and go to **Settings → App → AI assistants**.
2. Press **Connect** next to your AI app: **Claude Desktop**, **ChatGPT
   desktop / Codex**, **Cursor**, **Windsurf**, **Gemini CLI**, **Grok CLI**,
   **GitHub Copilot CLI** or **LM Studio** (free models that run on your own
   computer). VenueDraft turns the
   assistant switch on and adds itself to that app's tool settings. Nothing
   else in that file changes, and the file as it was is kept beside it as
   `…before-groundplan`.
3. Restart the AI app (VenueDraft tells you how for each one).
4. Ask it: *"Use the VenueDraft tools. Call help first, then get_plan, and
   tell me what is in the plan I have open."*

**Disconnect** takes VenueDraft out of that app again. If you move or
reinstall VenueDraft, the row says so: press **Connect** once more.

## Any other assistant: let it set itself up

Press **Copy instructions for my AI** and paste them into your assistant.
They contain the exact command for your copy of VenueDraft, where each app
keeps its settings, and what to do first once connected. An assistant that
can edit files or run commands (Claude Code, Codex, Cursor's agent) does the
setup itself; any other walks you through it.

- **Claude Code:** press **Copy Claude Code command** and run it in a
  terminal. It looks like
  `claude mcp add --scope user venuedraft -- /Applications/VenueDraft.app/Contents/MacOS/VenueDraft --mcp`.
- **By hand:** **Copy configuration** gives the JSON block for apps that keep
  an `mcpServers` list:

```json
{
  "mcpServers": {
    "venuedraft": {
      "command": "/Applications/VenueDraft.app/Contents/MacOS/VenueDraft",
      "args": ["--mcp"]
    }
  }
}
```

ChatGPT desktop and Codex use `~/.codex/config.toml` instead:

```toml
[mcp_servers.venuedraft]
command = "/Applications/VenueDraft.app/Contents/MacOS/VenueDraft"
args = ["--mcp"]
```

On Windows the command is the path of `VenueDraft.exe`. Use the copy from
Settings rather than typing it, because it has the exact path of the copy you
are running.

| App | Settings file |
| --- | --- |
| Claude Desktop | Mac `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json` |
| ChatGPT desktop / Codex | `~/.codex/config.toml` |
| Cursor | `~/.cursor/mcp.json` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` (`mcpServers`) |
| Grok CLI | `~/.grok/config.toml` (same table as Codex) |
| GitHub Copilot CLI | `~/.copilot/mcp-config.json` (add `"type": "local"` and `"tools": ["*"]`) |
| LM Studio | `~/.lmstudio/mcp.json` (`mcpServers`) |

## Assistants that can't connect

VenueDraft's tools run on your computer. An assistant that only lives in the
cloud cannot start a program on your computer, so it cannot draw:

| You use | Do this instead |
| --- | --- |
| ChatGPT on the web or phone | The ChatGPT desktop app |
| Gemini app or gemini.google.com | Gemini CLI in a terminal |
| Grok on the web, X or phone | The Grok CLI in a terminal |
| Meta AI / Muse | Muse only reaches public web servers. Use another assistant listed above |
| Copilot on the web or in Windows | GitHub Copilot CLI in a terminal |
| Claude on the web or phone | Claude Desktop or Claude Code |

Settings → AI assistants shows the same list.

## What to ask

Keep VenueDraft open while you talk to the assistant. Everything it does shows
up in the window as it happens, and every change is on VenueDraft's own Undo.

- "Start a new plan called Grand Ballroom, 132 by 69 feet."
- "Put double doors on the back wall at 40 and 92 feet, and one on the left wall."
- "Put a 40 foot airwall across the room at 44 feet and label both halves."
- "Hang the projector 14 feet up and show me the side view."
- "Show me the room in 3D from the back of the house."
- "Save a version called Before changes, then switch to metric."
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
  A name VenueDraft does not know is drawn as a labelled box.

## Tools the assistant gets

About sixty tools: reading the plan back, pictures of it to check its work,
rooms, doors, seating, stages, drape and truss runs, AV, layers, reports,
export to PDF, SVG, DXF, PNG and CSV, and Undo. The full list, with what each
does, is in [AI quick start](ai-quick-start.md).

## Privacy and safety

- It is **off by default** and only runs while the switch is on.
- VenueDraft listens on this computer only (`127.0.0.1`), with a random key
  that changes every launch. The key is kept in VenueDraft's settings folder,
  readable by your user account only. Web pages cannot connect.
- **Connect** writes one `venuedraft` entry into that app's settings file and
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
