import { useEffect, useState } from 'react';

import { CONTROL_SURFACE_ACTIONS, controlUrl } from '../../shell/control-surface.js';
import { LoupedeckPreview } from './LoupedeckPreview.js';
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
            ? 'Done. The VenueDraft buttons are on your Stream Deck.'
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
          Put VenueDraft commands on hardware buttons. A press brings VenueDraft forward and runs it.
        </span>
      </div>

      {status && !status.linksRegistered && (
        <p className="settings-note is-dependency-warning" role="status">
          Development copy: button presses go to the installed VenueDraft.
        </p>
      )}

      <div className="control-surface-block" data-setting-id="stream-deck">
        <strong>Elgato Stream Deck</strong>
        <p className="settings-note">
          {status?.streamDeckInstalled === false
            ? 'Stream Deck app not found. Install it from elgato.com, or save the plugin for later.'
            : status?.pluginInstalled
              ? 'Installed. The profile shows whenever VenueDraft is open.'
              : 'Installs the buttons and a profile. Stream Deck restarts once.'}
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
        <strong>Loupedeck Live and CT</strong>
        <p className="settings-note">
          {status?.loupedeckProfileInstalled
            ? `Installed. These keys come up whenever ${appName} is in front.`
            : `Every key has its own icon. Save the profile, then import it in the Loupedeck app.`}
        </p>
        <LoupedeckPreview />
        <div className="control-surface-actions">
          <button type="button" className="btn-primary" disabled={loupedeckBusy} onClick={() => void saveLoupedeck()}>
            {loupedeckBusy ? 'Saving…' : status?.loupedeckProfileInstalled ? 'Save profile again' : 'Set up Loupedeck'}
          </button>
        </div>
        {loupedeckError && (
          <p className="settings-note" role="status">
            {loupedeckError}
          </p>
        )}
        {loupedeckFiles && (
          <div role="status" className="loupedeck-saved">
            <p className="settings-note">Saved to Downloads. Now:</p>
            <LoupedeckSteps appName={appName} files={loupedeckFiles} />
          </div>
        )}
      </div>

      <div className="control-surface-block" aria-labelledby="deck-profiles-title" data-setting-id="deck-profiles">
        <strong id="deck-profiles-title">Deck profiles</strong>
        <p className="settings-note">
          Profiles update by themselves. If a deck loses its profile, download and import it again.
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
          Other panels (Logi Options+, Razer, X-keys, Companion): make an action that opens a link and paste one below. In Loupedeck use a Custom action of type <b>Run</b>.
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
