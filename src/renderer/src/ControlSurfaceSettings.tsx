import { useEffect, useState } from 'react';

import { CONTROL_SURFACE_ACTIONS, controlUrl } from '../../shell/control-surface.js';

const api = window.groundplan;

interface Status {
  streamDeckInstalled: boolean;
  linksRegistered: boolean;
  platform: string;
}

/**
 * Settings → Stream Deck & Loupedeck.
 *
 * Stream Deck: one click hands the bundled plugin to the Stream Deck app,
 * which installs a "Groundplan" group of buttons. Loupedeck (and Logi
 * Options+, Razer, X-keys, Companion…): each button is a `groundplan://` link
 * pasted into that app's "Run" / "Open URL" action.
 */
export function ControlSurfaceSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .controlSurfaceStatus()
      .then((value) => live && setStatus(value))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const installStreamDeck = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const reply = await api.installStreamDeckButtons();
      setMessage(
        reply.ok
          ? 'Stream Deck is adding the buttons. Find them under “Groundplan” in its action list and drag them onto keys.'
          : (reply.reason ?? 'Stream Deck could not open the plugin.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const copy = async (key: string) => {
    try {
      await navigator.clipboard.writeText(controlUrl(key));
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1600);
    } catch {
      setCopied(null);
    }
  };

  const starter = CONTROL_SURFACE_ACTIONS.filter((action) => action.starter);
  const more = CONTROL_SURFACE_ACTIONS.filter((action) => !action.starter);
  const row = (action: (typeof CONTROL_SURFACE_ACTIONS)[number]) => (
    <li key={action.key} className="control-surface-link">
      <span className="control-surface-link-name">{action.title.replace('\n', ' ')}</span>
      <code>{controlUrl(action.key)}</code>
      <button type="button" onClick={() => void copy(action.key)} aria-label={`Copy the ${action.title.replace('\n', ' ')} link`}>
        {copied === action.key ? 'Copied' : 'Copy'}
      </button>
    </li>
  );

  return (
    <section className="settings-card" aria-labelledby="control-surface-title">
      <div className="settings-card-title">
        <strong id="control-surface-title">Stream Deck &amp; Loupedeck</strong>
        <span>
          Put Groundplan shortcuts on hardware buttons: New plan, Hand tool, Quick rotate, Export, New asset, Quick
          calculator and more. A press brings Groundplan forward and runs the command.
        </span>
      </div>

      {status && !status.linksRegistered && (
        <p className="settings-note is-dependency-warning" role="status">
          This is a development copy, so it does not receive button presses. The installed Groundplan does.
        </p>
      )}

      <div className="control-surface-block">
        <strong>Elgato Stream Deck</strong>
        <p className="settings-note">
          {status?.streamDeckInstalled === false
            ? 'The Stream Deck app was not found on this computer. Install it from elgato.com first, or save the plugin file for later.'
            : 'Adds a “Groundplan” group to the Stream Deck app. Drag the buttons you want onto keys.'}
        </p>
        <div className="control-surface-actions">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void installStreamDeck()}>
            {busy ? 'Opening Stream Deck…' : 'Add buttons to Stream Deck'}
          </button>
          <button type="button" className="btn-outline" onClick={() => void api.revealStreamDeckPlugin()}>
            Show plugin file
          </button>
        </div>
        {message && (
          <p className="settings-note" role="status">
            {message}
          </p>
        )}
      </div>

      <div className="control-surface-block">
        <strong>Loupedeck, Logi Options+ and other button panels</strong>
        <p className="settings-note">
          In Loupedeck, create a Custom action of type <b>Run</b>, paste a link below, and drag the action onto a
          button. Any app that can open a link works the same way.
        </p>
        <ul className="control-surface-links">{starter.map(row)}</ul>
        <details className="control-surface-more">
          <summary>More buttons</summary>
          <ul className="control-surface-links">{more.map(row)}</ul>
        </details>
      </div>
    </section>
  );
}
