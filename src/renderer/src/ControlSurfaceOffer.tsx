import { useEffect, useState } from 'react';

const api = window.groundplan;

/**
 * A one-time card when the Stream Deck app is on this computer but the
 * Groundplan buttons are not: one click installs them (and the Groundplan
 * profile), "Not now" puts it away for good. Settings keeps the same button.
 */
export function ControlSurfaceOffer() {
  const [visible, setVisible] = useState(false);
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
          if (live && status.linksRegistered && status.streamDeckInstalled && !status.pluginInstalled && !dismissed) {
            setVisible(true);
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    void api.settingsPatch({ controlSurfaces: { offerDismissed: true } });
  };

  const install = async () => {
    setBusy(true);
    try {
      const reply = await api.installStreamDeckButtons();
      if (reply.ok) {
        setDone(
          reply.restarted
            ? 'Your Stream Deck now shows the Groundplan profile whenever Groundplan is open.'
            : 'Installed. Open the Stream Deck app to load the buttons.',
        );
        window.setTimeout(() => setVisible(false), 7000);
      } else {
        setDone(reply.reason ?? 'Stream Deck could not be set up. Try Settings → App → Stream Deck & Loupedeck.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="control-surface-offer" role="dialog" aria-labelledby="control-surface-offer-title">
      <strong id="control-surface-offer-title">Stream Deck found</strong>
      {done ? (
        <p role="status">{done}</p>
      ) : (
        <>
          <p>
            Add Groundplan buttons: New plan, Hand tool, Quick rotate, Export, New asset, Quick calculator. A Groundplan
            profile comes up on your deck whenever Groundplan is open. Stream Deck restarts once.
          </p>
          <div className="control-surface-offer-actions">
            <button type="button" className="btn-outline" onClick={dismiss} disabled={busy}>
              Not now
            </button>
            <button type="button" className="btn-primary" onClick={() => void install()} disabled={busy}>
              {busy ? 'Setting up…' : 'Add buttons'}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
