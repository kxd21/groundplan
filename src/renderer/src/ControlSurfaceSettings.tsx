import { useEffect, useState } from 'react';

import { CONTROL_SURFACE_ACTIONS, controlUrl } from '../../shell/control-surface.js';

const api = window.groundplan;

type Status = Awaited<ReturnType<typeof api.controlSurfaceStatus>>;

/**
 * Settings → Stream Deck & Loupedeck.
 *
 * Stream Deck: one click hands the bundled plugin to the Stream Deck app,
 * which installs a "VenueDraft" group of buttons. Loupedeck (and Logi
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
      if (reply.status) setStatus(reply.status);
      setMessage(
        reply.ok
          ? reply.restarted
            ? 'Done. Stream Deck restarted with the VenueDraft buttons, and the VenueDraft profile comes up whenever VenueDraft is open.'
            : `The buttons are installed. ${reply.reason ?? ''}`
          : (reply.reason ?? 'Stream Deck could not be set up.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const [loupedeckMessage, setLoupedeckMessage] = useState<string | null>(null);
  const [loupedeckBusy, setLoupedeckBusy] = useState(false);
  const installLoupedeck = async () => {
    setLoupedeckBusy(true);
    setLoupedeckMessage(null);
    try {
      const reply = await api.installLoupedeckProfile();
      if (reply.status) setStatus(reply.status);
      setLoupedeckMessage(
        reply.ok
          ? `Done. The VenueDraft profile comes up on your Loupedeck whenever VenueDraft is in front.${reply.reason ? ` ${reply.reason}` : ''}`
          : (reply.reason ?? 'Loupedeck could not be set up.'),
      );
    } finally {
      setLoupedeckBusy(false);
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
          Put VenueDraft shortcuts on hardware buttons: New plan, Hand tool, Quick rotate, Export, New asset, Quick
          calculator and more. A press brings VenueDraft forward and runs the command.
        </span>
      </div>

      {status && !status.linksRegistered && (
        <p className="settings-note is-dependency-warning" role="status">
          This is a development copy, so it does not receive button presses. The installed VenueDraft does.
        </p>
      )}

      <div className="control-surface-block">
        <strong>Elgato Stream Deck</strong>
        <p className="settings-note">
          {status?.streamDeckInstalled === false
            ? 'The Stream Deck app was not found on this computer. Install it from elgato.com first, or save the plugin file for later.'
            : status?.pluginInstalled
              ? 'Installed. A VenueDraft profile comes up on your Stream Deck whenever VenueDraft is open, and the buttons are under “VenueDraft” in the Stream Deck action list.'
              : 'One click installs the buttons and a VenueDraft profile that comes up whenever VenueDraft is open. Stream Deck restarts once to load them.'}
        </p>
        <div className="control-surface-actions">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void installStreamDeck()}>
            {busy
              ? 'Setting up Stream Deck…'
              : status?.pluginInstalled
                ? 'Reinstall Stream Deck buttons'
                : 'Add buttons to Stream Deck'}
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
        <strong>Loupedeck CT and Loupedeck Live</strong>
        <p className="settings-note">
          {status?.loupedeckInstalled === false
            ? 'The Loupedeck software (Logi Options+) was not found on this computer.'
            : status?.loupedeckProfileInstalled
              ? 'Installed. The VenueDraft profile comes up on your Loupedeck whenever VenueDraft is in front.'
              : 'One click adds a VenueDraft profile that comes up whenever VenueDraft is in front: plan tools on the touch keys, Undo / Redo and rotate on the knobs.'}
        </p>
        <div className="control-surface-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={loupedeckBusy || status?.loupedeckInstalled === false}
            onClick={() => void installLoupedeck()}
          >
            {loupedeckBusy
              ? 'Setting up Loupedeck…'
              : status?.loupedeckProfileInstalled
                ? 'Reinstall Loupedeck profile'
                : 'Add VenueDraft profile to Loupedeck'}
          </button>
        </div>
        {loupedeckMessage && (
          <p className="settings-note" role="status">
            {loupedeckMessage}
          </p>
        )}
      </div>

      <div className="control-surface-block">
        <strong>Other button panels</strong>
        <p className="settings-note">
          In Loupedeck, Logi Options+, Razer, X-keys or Companion, make an action that opens a link (Loupedeck: a
          Custom action of type <b>Run</b>), paste a link below, and put it on a button.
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
