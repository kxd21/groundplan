/**
 * AI assistants that cannot connect to VenueDraft, and what to use instead.
 *
 * VenueDraft's tools run on the user's own computer (a local MCP server with
 * no account and no key). An assistant that lives only in the cloud, in a web
 * page or a phone app, cannot start a program on that computer, so it cannot
 * draw. Shown in Settings → AI assistants so nobody hunts for a switch that
 * does not exist. Checked December 2026; these change fast, so re-check before
 * a release and move an app to agent-pairing.ts when it gains local tools.
 *
 * No imports: the renderer and the main process both read this.
 */

export interface CloudOnlyAssistant {
  name: string;
  /** The closest way to use the same AI with VenueDraft. */
  instead: string;
}

export const CLOUD_ONLY_ASSISTANTS: readonly CloudOnlyAssistant[] = [
  { name: 'ChatGPT on the web or phone', instead: 'Use the ChatGPT desktop app (Connect above).' },
  { name: 'Gemini app and gemini.google.com', instead: 'Use Gemini CLI in a terminal (Connect above).' },
  { name: 'Grok on the web, X or phone', instead: 'Use the Grok CLI in a terminal (Connect above).' },
  { name: 'Meta AI and Muse', instead: 'Muse only reaches public web servers, not apps on your computer. Use another assistant here.' },
  { name: 'Copilot on the web or in Windows', instead: 'Use GitHub Copilot CLI in a terminal (Connect above).' },
  { name: 'Claude on the web or phone', instead: 'Use Claude Desktop or Claude Code (Connect above).' },
];

/** Things to ask first, shown in Settings and the AI guide. Short, real show asks. */
export const SAMPLE_ASKS: readonly string[] = [
  'Set this room for 240 at 60" rounds with a 16 x 8 stage on the short wall.',
  'Put a Kiva hang on a Genie lift each side of the stage and check the weight.',
  'Save a pull sheet and a hang plot for this plan to my Desktop.',
];
