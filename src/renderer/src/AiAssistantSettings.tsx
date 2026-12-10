import { useEffect, useState, type ReactNode } from 'react';
import { CLOUD_ONLY_ASSISTANTS, SAMPLE_ASKS } from '../../agent/assistants.js';

const api = window.groundplan;

interface AgentStatus {
  enabled: boolean;
  listening: boolean;
  port?: number;
  command: string;
  args: string[];
  mcpConfig: unknown;
  /** Tool calls an assistant has made since the app started. */
  calls?: number;
  lastCallAt?: number;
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
  'gemini-cli': 'Ge',
  'grok-cli': 'Gk',
  'copilot-cli': 'Co',
  'lm-studio': 'LM',
};

/** Remembers "I've restarted it" between visits to Settings. */
const RESTARTED_KEY = 'groundplan.ai.restarted';

interface Props {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

/* Line icons, 24px grid, drawn here so the card needs no icon package. */
const ICONS: Record<string, ReactNode> = {
  power: <path d="M12 3v8M7.05 6.05a7 7 0 1 0 9.9 0" />,
  plug: (
    <>
      <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4" />
    </>
  ),
  restart: (
    <>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v5h-5" />
    </>
  ),
  spark: <path d="M12 3c.7 4.8 3.2 7.3 8 8-4.8.7-7.3 3.2-8 8-.7-4.8-3.2-7.3-8-8 4.8-.7 7.3-3.2 8-8Z" />,
  check: <path d="M5 12.5 10 17 19 7.5" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </>
  ),
};

function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

function ago(at: number | undefined, now: number): string {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} minute${m === 1 ? '' : 's'} ago` : 'over an hour ago';
}

interface Step {
  key: string;
  title: string;
  description: ReactNode;
  icon: string;
  done: boolean;
  /** Shown while the step is the one to do. */
  body?: ReactNode;
  /** Shown once it is done (a way back, or what happened). */
  doneBody?: ReactNode;
}

/**
 * Settings → AI assistants, as a setup checklist.
 *
 * VenueDraft has no AI of its own and never asks for an API key. Four steps
 * take someone from nothing to their own assistant drawing: turn the bridge
 * on, connect their app in one click, restart it, ask it something. Steps
 * tick themselves off from what the app can see (the switch, the app's
 * settings file, the first tool call coming in).
 */
export function AiAssistantSettings({ enabled, onChange }: Props) {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [restarted, setRestarted] = useState(() => window.localStorage.getItem(RESTARTED_KEY) === '1');
  const [now, setNow] = useState(() => Date.now());

  const loadPairing = () =>
    void api
      .agentPairing()
      .then((value) => setPairing(value as Pairing))
      .catch(() => undefined);
  useEffect(loadPairing, [enabled]);

  // Watch for the assistant's first call while the card is open.
  useEffect(() => {
    let live = true;
    const load = () =>
      void api
        .agentStatus()
        .then((value) => {
          if (!live) return;
          setStatus(value as AgentStatus);
          setNow(Date.now());
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 2000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const config = status ? JSON.stringify(status.mcpConfig, null, 2) : '';

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1600);
    } catch {
      setCopied(null);
    }
  };

  const markRestarted = (value: boolean) => {
    setRestarted(value);
    if (value) window.localStorage.setItem(RESTARTED_KEY, '1');
    else window.localStorage.removeItem(RESTARTED_KEY);
  };

  const pair = async (app: PairingApp, connect: boolean) => {
    setBusy(app.id);
    setNotice(null);
    try {
      const reply = (await (connect ? api.agentConnectApp(app.id) : api.agentDisconnectApp(app.id))) as PairingReply;
      if (reply.ok) {
        setNotice(connect ? null : { text: `VenueDraft was removed from ${app.label}. ${reply.finish}` });
        if (connect) {
          setChoosing(false);
          markRestarted(false);
          if (!enabled) onChange(true);
        }
      } else {
        setNotice({ text: reply.reason, error: true });
      }
    } finally {
      setBusy(null);
      loadPairing();
    }
  };

  const apps = pairing?.apps ?? [];
  const connected = apps.filter((app) => app.connected);
  const heard = (status?.calls ?? 0) > 0;
  const on = enabled && status?.listening === true;
  const finish = connected[0]?.finish ?? 'Quit your AI app completely and open it again.';
  const names = connected.map((app) => app.label).join(' and ');

  const appTiles = (
    <ul className="ai-app-grid" aria-label="AI apps on this computer">
      {[...apps]
        // Apps on this computer first; the rest keep their order.
        .sort((a, b) => Number(b.connected || b.installed || b.stale) - Number(a.connected || a.installed || a.stale))
        .map((app) => (
        <li key={app.id} className={`ai-app${app.connected ? ' is-connected' : ''}${app.installed ? '' : ' is-missing'}`}>
          <span className={`ai-app-badge ai-app-badge-${app.id}`} aria-hidden="true">
            {APP_MONOGRAM[app.id] ?? app.label.slice(0, 1)}
          </span>
          <span className="ai-app-text">
            <strong>{app.label}</strong>
            <small>
              {app.connected ? 'Connected' : app.stale ? 'Points at another copy' : app.installed ? 'Ready to connect' : 'Not found'}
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
  );

  const steps: Step[] = [
    {
      key: 'on',
      title: 'Turn on AI assistants',
      icon: 'power',
      done: on,
      description: 'VenueDraft listens on this computer only, with a key that changes every launch. Web pages can’t connect.',
      body: (
        <button type="button" className="ai-step-action" onClick={() => onChange(true)}>
          <Icon name="power" />
          {enabled ? 'Starting…' : 'Turn on'}
        </button>
      ),
      doneBody: (
        <button type="button" className="ai-step-link" onClick={() => onChange(false)}>
          Turn off
        </button>
      ),
    },
    {
      key: 'connect',
      title: 'Connect your AI app',
      icon: 'plug',
      done: connected.length > 0,
      description:
        connected.length > 0
          ? `Connected to ${names}.`
          : 'One click adds VenueDraft to your app’s tool settings and leaves everything else there alone.',
      body: appTiles,
      doneBody: choosing ? (
        appTiles
      ) : (
        <button type="button" className="ai-step-link" onClick={() => setChoosing(true)}>
          Connect another app or disconnect
        </button>
      ),
    },
    {
      key: 'restart',
      title: `Restart ${connected[0]?.label ?? 'your AI app'}`,
      icon: 'restart',
      done: heard || (restarted && connected.length > 0),
      description: `It reads its tools when it starts. ${finish}`,
      body: (
        <button type="button" className="ai-step-action" onClick={() => markRestarted(true)}>
          <Icon name="check" />
          I’ve restarted it
        </button>
      ),
    },
    {
      key: 'ask',
      title: 'Ask it to draw',
      icon: 'spark',
      done: heard,
      description: heard ? (
        `Your assistant is working in VenueDraft. Last heard from ${ago(status?.lastCallAt, now)}.`
      ) : (
        <>
          Send it this first, then ask for anything: a room, seating for 200, a stage, a PDF of the plan.
          <q className="ai-step-quote">{pairing?.firstPrompt}</q>
        </>
      ),
      body: (
        <button
          type="button"
          className="ai-step-action"
          disabled={!pairing}
          onClick={() => pairing && void copyText('first', pairing.firstPrompt)}
        >
          <Icon name="copy" />
          {copied === 'first' ? 'Copied' : 'Copy the first prompt'}
        </button>
      ),
    },
  ];

  const doneCount = steps.filter((step) => step.done).length;
  const active = steps.findIndex((step) => !step.done);
  const allDone = active < 0;

  return (
    <section className="settings-card ai-card" aria-labelledby="ai-assistants-title">
      <header className="ai-card-head">
        <span className="ai-card-titles">
          <strong id="ai-assistants-title">Set up your AI assistant</strong>
          <span>Let the AI you already use draw for you. No key, no account, and nothing leaves this computer.</span>
        </span>
      </header>

      <div className="ai-progress" role="status">
        <span>
          {allDone ? (
            <b className="ai-progress-done">All set. Your assistant can draw.</b>
          ) : (
            <>
              <b>{doneCount}</b> of {steps.length} completed
            </>
          )}
        </span>
        <div className="ai-progress-track" aria-hidden="true">
          <div className="ai-progress-fill" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
      </div>

      <ol className="ai-steps-list">
        {steps.map((step, index) => {
          const isActive = index === active;
          return (
            <li
              key={step.key}
              className={`ai-step${isActive ? ' is-active' : ''}${step.done ? ' is-done' : ''}`}
              aria-current={isActive ? 'step' : undefined}
            >
              <span className="ai-step-indicator" aria-hidden="true">
                {step.done ? <Icon name="check" /> : index + 1}
              </span>
              <div className="ai-step-main">
                <p className="ai-step-title">
                  {step.title}
                  {step.done && <span className="sr-only"> (done)</span>}
                </p>
                <p className="ai-step-desc">{step.description}</p>
                {isActive && step.body && <div className="ai-step-body">{step.body}</div>}
                {step.done && step.doneBody && <div className="ai-step-body">{step.doneBody}</div>}
                {step.key === 'connect' && notice && (
                  <p className={`ai-notice${notice.error ? ' is-error' : ''}`} role="status">
                    {notice.text}
                  </p>
                )}
              </div>
              <Icon name={step.icon} className="ai-step-icon" />
            </li>
          );
        })}
      </ol>

      <div className="ai-asks">
        <strong>Try asking</strong>
        <ul>
          {SAMPLE_ASKS.map((ask, index) => (
            <li key={ask}>
              <q>{ask}</q>
              <button type="button" className="ai-pill ghost" onClick={() => void copyText(`ask-${index}`, ask)}>
                {copied === `ask-${index}` ? 'Copied' : 'Copy'}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <details className="ai-cloud">
        <summary>Using ChatGPT, Gemini, Grok, Muse or Copilot in a browser or on your phone?</summary>
        <p>
          Those run in the cloud and can’t reach apps on your computer, so they can’t draw in VenueDraft. Use the same
          AI through an app that runs here:
        </p>
        <ul>
          {CLOUD_ONLY_ASSISTANTS.map((assistant) => (
            <li key={assistant.name}>
              <strong>{assistant.name}</strong>
              <span>{assistant.instead}</span>
            </li>
          ))}
        </ul>
      </details>

      <div className="ai-other">
        <span className="ai-other-text">
          <strong>Using another assistant?</strong>
          <small>Paste these instructions into it. They have the exact setup for this copy of VenueDraft.</small>
        </span>
        <div className="ai-other-actions">
          <button
            type="button"
            className="ai-pill primary"
            disabled={!pairing}
            onClick={() => pairing && void copyText('instructions', pairing.instructions)}
          >
            {copied === 'instructions' ? 'Copied' : 'Copy instructions for my AI'}
          </button>
          <button
            type="button"
            className="ai-pill ghost"
            disabled={!pairing}
            onClick={() => pairing && void copyText('claude-code', pairing.claudeCode)}
          >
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
