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
            ? `${app.label} is connected. ${reply.finish} Then ask it: “${pairing?.firstPrompt ?? 'Call help, then get_plan.'}”`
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
      <div className="ai-assistant-connect">
        <p className="settings-note">
          <strong>Connect in one click.</strong> Groundplan adds itself to the app’s tool settings and leaves everything
          else there as it was. Then restart that app.
        </p>
        <ul className="ai-pairing-list" aria-label="AI apps on this computer">
          {(pairing?.apps ?? []).map((app) => (
            <li key={app.id} className="settings-actions-row">
              <span>
                <strong>{app.label}</strong>
                <small>
                  {app.connected
                    ? 'Connected'
                    : app.stale
                      ? 'Set up for another copy of Groundplan. Connect again to point it here.'
                      : app.installed
                        ? 'Not connected'
                        : 'Not found on this computer'}
                </small>
              </span>
              {app.connected ? (
                <button type="button" disabled={busy != null} onClick={() => void pair(app, false)}>
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  className={app.installed ? 'primary' : undefined}
                  disabled={busy != null}
                  title={app.file}
                  onClick={() => void pair(app, true)}
                >
                  {busy === app.id ? 'Connecting…' : `Connect ${app.label.split(' /')[0]}`}
                </button>
              )}
            </li>
          ))}
        </ul>
        {notice && (
          <p className={`settings-note${notice.error ? ' is-dependency-warning' : ''}`} role="status">
            {notice.text}
          </p>
        )}
        {enabled && status && (
          <p className="settings-note" role="status">
            {status.listening ? 'Groundplan is ready for your assistant.' : 'Not listening yet. Try turning the switch off and on.'}
          </p>
        )}
        <p className="settings-note">
          <strong>Another assistant, or want it to set itself up?</strong> Copy these instructions and paste them into
          your AI. They have the exact command for this copy of Groundplan.
        </p>
        <div className="settings-actions-row">
          <button type="button" disabled={!pairing} onClick={() => pairing && void copyText('instructions', pairing.instructions)}>
            {copied === 'instructions' ? 'Copied' : 'Copy instructions for my AI'}
          </button>
          <button type="button" disabled={!pairing} onClick={() => pairing && void copyText('claude-code', pairing.claudeCode)}>
            {copied === 'claude-code' ? 'Copied' : 'Copy Claude Code command'}
          </button>
          <button type="button" disabled={!config} onClick={() => void copyText('config', config)}>
            {copied === 'config' ? 'Copied' : 'Copy configuration'}
          </button>
        </div>
        {pairing && (
          <p className="settings-note">
            Once connected, start with: “{pairing.firstPrompt}”{' '}
            <button type="button" className="link" onClick={() => void copyText('first', pairing.firstPrompt)}>
              {copied === 'first' ? 'Copied' : 'Copy'}
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
