import { useEffect, useState } from 'react';

const api = window.groundplan;

interface AgentStatus {
  enabled: boolean;
  listening: boolean;
  port?: number;
  command: string;
  args: string[];
  mcpConfig: unknown;
}

interface Props {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

/**
 * Settings → AI assistants.
 *
 * Groundplan has no AI of its own and never asks for an API key. This card
 * lets someone who already uses an assistant (Claude Desktop, ChatGPT desktop,
 * Cursor…) let it draw in the open plan, and shows the one block of
 * configuration that assistant needs.
 */
export function AiAssistantSettings({ enabled, onChange }: Props) {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () =>
      void api
        .agentStatus()
        .then((value) => live && setStatus(value as AgentStatus))
        .catch(() => undefined);
    load();
    // The switch starts or stops the bridge in the main process; re-read once it has.
    const timer = window.setTimeout(load, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  const config = status ? JSON.stringify(status.mcpConfig, null, 2) : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(config);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="settings-card" aria-labelledby="ai-assistants-title">
      <div className="settings-card-title">
        <strong id="ai-assistants-title">AI assistants</strong>
        <span>Use an AI you already have to draw for you. Groundplan has no AI of its own and never asks for a key.</span>
      </div>
      <div className="settings-check-grid">
        <label className="setting-check">
          <input type="checkbox" checked={enabled} onChange={(event) => onChange(event.target.checked)} />
          <span>
            <strong>Let an AI assistant on this computer draw in Groundplan</strong>
            <small>
              Your assistant can read the open plan, draw rooms, place items, lay out seating and save. Every change
              shows up here and can be undone. Only programs on this computer can connect.
            </small>
          </span>
        </label>
      </div>
      {enabled && status && (
        <div className="ai-assistant-connect">
          <p className="settings-note" role="status">
            {status.listening ? 'Ready for your assistant.' : 'Not listening yet. Try turning the switch off and on.'}
          </p>
          <p className="settings-note">
            Add this to your assistant’s MCP settings (in Claude Desktop: Settings → Developer → Edit Config), then
            restart the assistant and ask it something like “draw a 132 by 69 foot ballroom with banquet rounds for
            200”.
          </p>
          <pre className="ai-assistant-config" aria-label="MCP configuration">{config}</pre>
          <div className="settings-actions-row">
            <button type="button" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy configuration'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
