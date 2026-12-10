import { useEffect, useState } from 'react';

import { CONTROL_SURFACE_ACTIONS, controlUrl } from '../../shell/control-surface.js';
import { LoupedeckSteps } from './LoupedeckSteps.js';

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

  const [loupedeckFiles, setLoupedeckFiles] = useState<string[] | null>(null);
  const [loupedeckError, setLoupedeckError] = useState<string | null>(null);
  const [loupedeckBusy, setLoupedeckBusy] = useState(false);
  const saveLoupedeck = async () => {
    setLoupedeckBusy(true);
    setLoupedeckError(null);
    try {
      const reply = await api.saveLoupedeckProfile();
      if (reply.status) setStatus(reply.status);
      if (reply.ok && reply.files) setLoupedeckFiles(reply.files);
      else setLoupedeckError(reply.reason ?? 'The Loupedeck profile could not be saved.');
    } finally {
      setLoupedeckBusy(false);
    }
  };
  const appName = status?.appName ?? 'VenueDraft';

  const [profiles, setProfiles] = useState<{ folder?: string; streamDeck: string[]; loupedeck: string[] } | null>(null);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [profilesBusy, setProfilesBusy] = useState(false);
  const saveProfiles = async () => {
    setProfilesBusy(true);
    setProfilesError(null);
    try {
      const reply = await api.saveDeckProfiles();
      if (reply.ok) setProfiles({ folder: reply.folder, streamDeck: reply.streamDeck ?? [], loupedeck: reply.loupedeck ?? [] });
      else setProfilesError(reply.reason ?? 'The deck profiles could not be saved.');
    } finally {
      setProfilesBusy(false);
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

      <div className="control-surface-block" data-setting-id="stream-deck">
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

      <div className="control-surface-block" data-setting-id="loupedeck">
        <strong>Loupedeck Live and Loupedeck CT</strong>
        <p className="settings-note">
          {status?.loupedeckProfileInstalled
            ? `Installed. The ${appName} profile comes up on your Loupedeck whenever ${appName} is in front.`
            : `Save the ${appName} profile to Downloads, then import it in the Loupedeck app: plan tools on the touch keys, Undo / Redo and rotate on the knobs, and it comes up whenever ${appName} is in front.`}
        </p>
        <div className="control-surface-actions">
          <button type="button" className="btn-primary" disabled={loupedeckBusy} onClick={() => void saveLoupedeck()}>
            {loupedeckBusy ? 'Saving…' : 'Set up Loupedeck'}
          </button>
        </div>
        {loupedeckError && (
          <p className="settings-note" role="status">
            {loupedeckError}
          </p>
        )}
        {loupedeckFiles && (
          <div role="status">
            <p className="settings-note">Saved to Downloads. Now, in the Loupedeck app:</p>
            <LoupedeckSteps appName={appName} files={loupedeckFiles} />
          </div>
        )}
      </div>

      <div className="control-surface-block" aria-labelledby="deck-profiles-title" data-setting-id="deck-profiles">
        <strong id="deck-profiles-title">Deck profiles</strong>
        <p className="settings-note">
          {appName} updates your Stream Deck and Loupedeck profiles by itself. If a deck ever loses its {appName}{' '}
          profile, download them all here and import the one for your deck again.
        </p>
        <div className="control-surface-actions">
          <button type="button" className="btn-outline" disabled={profilesBusy} onClick={() => void saveProfiles()}>
            {profilesBusy ? 'Saving…' : 'Download deck profiles'}
          </button>
        </div>
        {profilesError && (
          <p className="settings-note" role="status">
            {profilesError}
          </p>
        )}
        {profiles && (
          <div role="status" className="settings-note">
            <p>Saved to Downloads, in “{appName} deck profiles”.</p>
            <ul className="deck-profile-files">
              {profiles.streamDeck.map((file) => (
                <li key={file}>
                  <b>{file}</b>: Stream Deck. Double-click it, then choose your deck.
                </li>
              ))}
              {profiles.loupedeck.map((file) => (
                <li key={file}>
                  <b>{file}</b>: Loupedeck. In the Loupedeck app, Main Profile, then Import profile.
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="control-surface-block" data-setting-id="button-links">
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
