import { useEffect, useState } from 'react';

import { LoupedeckSteps } from './LoupedeckSteps.js';

const api = window.groundplan;

type Status = Awaited<ReturnType<typeof api.controlSurfaceStatus>>;

/** Which decks this computer has that still lack the VenueDraft setup. */
function needsSetup(status: Status): { streamDeck: boolean; loupedeck: boolean } {
  return {
    streamDeck: status.streamDeckInstalled && !status.pluginInstalled,
    loupedeck: status.loupedeckInstalled && !status.loupedeckProfileInstalled,
  };
}

/**
 * A bottom-corner card when Stream Deck or Loupedeck software is on this
 * computer but the VenueDraft buttons are not: one click sets up both (the
 * buttons and a VenueDraft profile that comes up with VenueDraft). "Not now"
 * puts it away for good; Settings → App keeps the same buttons.
 */
export function ControlSurfaceOffer() {
  const [need, setNeed] = useState<{ streamDeck: boolean; loupedeck: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [loupedeckFiles, setLoupedeckFiles] = useState<string[] | null>(null);
  const [appName, setAppName] = useState('VenueDraft');

  useEffect(() => {
    let live = true;
    // After startup settles, so it never competes with opening a plan.
    const timer = window.setTimeout(() => {
      void Promise.all([api.controlSurfaceStatus(), api.settingsGet()])
        .then(([status, settings]) => {
          const dismissed = (settings as { controlSurfaces?: { offerDismissed?: boolean } })?.controlSurfaces
            ?.offerDismissed;
          const missing = needsSetup(status);
          if (status.appName) setAppName(status.appName);
          if (live && status.linksRegistered && !dismissed && (missing.streamDeck || missing.loupedeck)) {
            setNeed(missing);
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, []);

  if (!need) return null;

  const names = [need.streamDeck && 'Stream Deck', need.loupedeck && 'Loupedeck'].filter(Boolean).join(' and ');

  const dismiss = () => {
    setNeed(null);
    void api.settingsPatch({ controlSurfaces: { offerDismissed: true } });
  };

  const install = async () => {
    setBusy(true);
    const lines: string[] = [];
    try {
      if (need.streamDeck) {
        const reply = await api.installStreamDeckButtons();
        lines.push(
          reply.ok
            ? reply.restarted
              ? `Stream Deck: the ${appName} profile comes up whenever ${appName} is open.`
              : 'Stream Deck: installed. Open the Stream Deck app to load the buttons.'
            : `Stream Deck: ${reply.reason ?? 'could not be set up.'}`,
        );
      }
      let files: string[] | null = null;
      if (need.loupedeck) {
        const reply = await api.saveLoupedeckProfile();
        if (reply.ok && reply.files) {
          files = reply.files;
          lines.push('Loupedeck: the profile is saved to Downloads. Now, in the Loupedeck app:');
        } else {
          lines.push(`Loupedeck: ${reply.reason ?? 'the profile could not be saved.'}`);
        }
      }
      setLoupedeckFiles(files);
      setDone(lines.join('\n'));
      // Set up once; Settings → App keeps the same buttons.
      void api.settingsPatch({ controlSurfaces: { offerDismissed: true } });
      // The Loupedeck steps stay until the person closes the card.
      if (!files) window.setTimeout(() => setNeed(null), 9000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="control-surface-offer" role="dialog" aria-labelledby="control-surface-offer-title">
      <strong id="control-surface-offer-title">Set up your {names}</strong>
      {done ? (
        <div role="status">
          <p style={{ whiteSpace: 'pre-line' }}>{done}</p>
          {loupedeckFiles && (
            <>
              <LoupedeckSteps appName={appName} files={loupedeckFiles} />
              <div className="control-surface-offer-actions">
                <button type="button" className="btn-primary" onClick={() => setNeed(null)}>
                  Done
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <p>
            Add {appName} buttons: New plan, Hand tool, Quick rotate, Export, New asset, Quick calculator and more. A{' '}
            {appName} profile comes up on your {names} whenever {appName} is open.
            {need.streamDeck ? ' Stream Deck restarts once.' : ''}
          </p>
          <div className="control-surface-offer-actions">
            <button type="button" className="btn-outline" onClick={dismiss} disabled={busy}>
              Not now
            </button>
            <button type="button" className="btn-primary" onClick={() => void install()} disabled={busy}>
              {busy ? 'Setting up…' : 'Set up'}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
