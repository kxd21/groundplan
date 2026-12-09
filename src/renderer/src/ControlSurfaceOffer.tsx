import { useEffect, useState } from 'react';

const api = window.groundplan;

type Status = Awaited<ReturnType<typeof api.controlSurfaceStatus>>;

/** Which decks this computer has that still lack the Groundplan setup. */
function needsSetup(status: Status): { streamDeck: boolean; loupedeck: boolean } {
  return {
    streamDeck: status.streamDeckInstalled && !status.pluginInstalled,
    loupedeck: status.loupedeckInstalled && !status.loupedeckProfileInstalled,
  };
}

/**
 * A bottom-corner card when Stream Deck or Loupedeck software is on this
 * computer but the Groundplan buttons are not: one click sets up both (the
 * buttons and a Groundplan profile that comes up with Groundplan). "Not now"
 * puts it away for good; Settings → App keeps the same buttons.
 */
export function ControlSurfaceOffer() {
  const [need, setNeed] = useState<{ streamDeck: boolean; loupedeck: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    // After startup settles, so it never competes with opening a plan.
    const timer = window.setTimeout(() => {
      void Promise.all([api.controlSurfaceStatus(), api.settingsGet()])
        .then(([status, settings]) => {
          const dismissed = (settings as { controlSurfaces?: { offerDismissed?: boolean } })?.controlSurfaces
            ?.offerDismissed;
          const missing = needsSetup(status);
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
              ? 'Stream Deck: the Groundplan profile comes up whenever Groundplan is open.'
              : 'Stream Deck: installed. Open the Stream Deck app to load the buttons.'
            : `Stream Deck: ${reply.reason ?? 'could not be set up.'}`,
        );
      }
      if (need.loupedeck) {
        const reply = await api.installLoupedeckProfile();
        lines.push(
          reply.ok
            ? `Loupedeck: the Groundplan profile comes up whenever Groundplan is in front.${reply.restarted ? '' : ` ${reply.reason ?? ''}`}`
            : `Loupedeck: ${reply.reason ?? 'could not be set up.'}`,
        );
      }
      setDone(lines.join('\n'));
      window.setTimeout(() => setNeed(null), 9000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="control-surface-offer" role="dialog" aria-labelledby="control-surface-offer-title">
      <strong id="control-surface-offer-title">Set up your {names}</strong>
      {done ? (
        <p role="status" style={{ whiteSpace: 'pre-line' }}>
          {done}
        </p>
      ) : (
        <>
          <p>
            Add Groundplan buttons: New plan, Hand tool, Quick rotate, Export, New asset, Quick calculator and more. A
            Groundplan profile comes up on your {names} whenever Groundplan is open.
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
