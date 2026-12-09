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

interface PairingApp {
  id: string;
  label: string;
  file: string;
  installed: boolean;
  connected: boolean;
  stale: boolean;
  finish: string;
}

interface Pairing {
  apps: PairingApp[];
  instructions: string;
  claudeCode: string;
  firstPrompt: string;
}

type PairingReply = { ok: true; file: string; finish: string } | { ok: false; reason: string };

/** Plain monograms, not vendor logos. */
const APP_MONOGRAM: Record<string, string> = {
  'claude-desktop': 'Cl',
  chatgpt: 'GPT',
  cursor: 'Cu',
  windsurf: 'Ws',
};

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
  const [copied, setCopied] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadPairing = () =>
    void api
      .agentPairing()
      .then((value) => setPairing(value as Pairing))
      .catch(() => undefined);
  useEffect(loadPairing, [enabled]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((now) => (now === key ? null : now)), 1600);
    } catch {
      setCopied(null);
    }
  };

  const pair = async (app: PairingApp, connect: boolean) => {
    setBusy(app.id);
    setNotice(null);
    try {
      const reply = (await (connect ? api.agentConnectApp(app.id) : api.agentDisconnectApp(app.id))) as PairingReply;
      if (reply.ok) {
        setNotice({
          text: connect
            ? `${app.label} is connected. ${reply.finish}`
            : `Groundplan was removed from ${app.label}. ${reply.finish}`,
        });
        if (connect && !enabled) onChange(true);
      } else {
        setNotice({ text: reply.reason, error: true });
      }
    } finally {
      setBusy(null);
      loadPairing();
    }
  };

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


  const ready = enabled && status?.listening === true;
  const connectedCount = (pairing?.apps ?? []).filter((app) => app.connected).length;

  return (
    <section className="settings-card ai-card" aria-labelledby="ai-assistants-title">
      <header className="ai-card-head">
        <span className="ai-card-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <defs>
              <linearGradient id="ai-spark" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#7cc4ff" />
                <stop offset="0.55" stopColor="#8e7dff" />
                <stop offset="1" stopColor="#ff8ad8" />
              </linearGradient>
            </defs>
            <path
              fill="url(#ai-spark)"
              d="M12 2.5c.6 4.6 2.9 6.9 7.5 7.5-4.6.6-6.9 2.9-7.5 7.5-.6-4.6-2.9-6.9-7.5-7.5 4.6-.6 6.9-2.9 7.5-7.5Zm6.5 11.5c.3 2 1.2 2.9 3.2 3.2-2 .3-2.9 1.2-3.2 3.2-.3-2-1.2-2.9-3.2-3.2 2-.3 2.9-1.2 3.2-3.2Z"
            />
          </svg>
        </span>
        <span className="ai-card-titles">
          <strong id="ai-assistants-title">AI assistants</strong>
          <span>Bring the AI you already use. No key, no account, and nothing leaves this computer.</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Let an AI assistant on this computer draw in Groundplan"
          className="ai-switch"
          onClick={() => onChange(!enabled)}
        >
          <span className="ai-switch-thumb" />
        </button>
      </header>

      <div className="ai-status" role="status">
        <span className={`ai-status-dot${ready ? ' is-on' : enabled ? ' is-wait' : ''}`} />
        <span>
          {ready
            ? connectedCount
              ? `Ready · ${connectedCount} app${connectedCount === 1 ? '' : 's'} connected`
              : 'Ready · connect an app below'
            : enabled
              ? 'Starting… if this stays, turn the switch off and on.'
              : 'Off · your assistant can’t see Groundplan until you connect it'}
        </span>
      </div>

      <ol className="ai-steps" aria-label="How to connect">
        <li><b>1</b>Connect your app</li>
        <li><b>2</b>Restart it</li>
        <li><b>3</b>Ask it to draw</li>
      </ol>

      <ul className="ai-app-grid" aria-label="AI apps on this computer">
        {(pairing?.apps ?? []).map((app) => (
          <li key={app.id} className={`ai-app${app.connected ? ' is-connected' : ''}${app.installed ? '' : ' is-missing'}`}>
            <span className={`ai-app-badge ai-app-badge-${app.id}`} aria-hidden="true">
              {APP_MONOGRAM[app.id] ?? app.label.slice(0, 1)}
            </span>
            <span className="ai-app-text">
              <strong>{app.label}</strong>
              <small>
                {app.connected
                  ? 'Connected'
                  : app.stale
                    ? 'Points at another copy'
                    : app.installed
                      ? 'Ready to connect'
                      : 'Not found'}
              </small>
            </span>
            {app.connected ? (
              <button type="button" className="ai-pill ghost" disabled={busy != null} onClick={() => void pair(app, false)}>
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                className={`ai-pill${app.installed || app.stale ? ' primary' : ''}`}
                disabled={busy != null}
                title={app.file}
                aria-label={`Connect ${app.label}`}
                onClick={() => void pair(app, true)}
              >
                {busy === app.id ? 'Connecting…' : 'Connect'}
              </button>
            )}
          </li>
        ))}
      </ul>

      {notice && (
        <p className={`ai-notice${notice.error ? ' is-error' : ''}`} role="status">
          {notice.text}
        </p>
      )}

      {pairing && (
        <div className="ai-prompt">
          <span className="ai-prompt-label">First thing to ask</span>
          <q>{pairing.firstPrompt}</q>
          <button type="button" className="ai-pill ghost" onClick={() => void copyText('first', pairing.firstPrompt)}>
            {copied === 'first' ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}

      <div className="ai-other">
        <span className="ai-other-text">
          <strong>Using another assistant?</strong>
          <small>Paste these instructions into it. They have the exact setup for this copy of Groundplan.</small>
        </span>
        <div className="ai-other-actions">
          <button type="button" className="ai-pill primary" disabled={!pairing} onClick={() => pairing && void copyText('instructions', pairing.instructions)}>
            {copied === 'instructions' ? 'Copied' : 'Copy instructions for my AI'}
          </button>
          <button type="button" className="ai-pill ghost" disabled={!pairing} onClick={() => pairing && void copyText('claude-code', pairing.claudeCode)}>
            {copied === 'claude-code' ? 'Copied' : 'Claude Code command'}
          </button>
          <button type="button" className="ai-pill ghost" disabled={!config} onClick={() => void copyText('config', config)}>
            {copied === 'config' ? 'Copied' : 'Raw configuration'}
          </button>
        </div>
      </div>
    </section>
  );
}
