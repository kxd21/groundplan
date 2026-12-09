import { useEffect, useRef, useState } from 'react';
import type { UpdateOffer, UpdateOfferAnswer, UpdateOfferChoice } from '../../preload/index.js';
import { ChangeChip } from './ChangelogDialog.js';
import { formatBytes } from './UpdateProgressCard.js';
import './update-offer.css';

const api = window.groundplan;

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function IconDownload() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden focusable={false}>
      <path {...stroke} d="M12 15V3" />
      <path {...stroke} d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path {...stroke} d="m7 10 5 5 5-5" />
    </svg>
  );
}

function IconShieldAlert() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden focusable={false}>
      <path
        {...stroke}
        d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"
      />
      <path {...stroke} d="M12 8v4" />
      <path {...stroke} d="M12 16h.01" />
    </svg>
  );
}

function IconRestart() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden focusable={false}>
      <path {...stroke} d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path {...stroke} d="M21 3v5h-5" />
    </svg>
  );
}

function IconChevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`update-offer-chevron${open ? ' is-open' : ''}`}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      aria-hidden
      focusable={false}
    >
      <path {...stroke} d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** "Release v1.4.1 (2026-12-10)", or just the version when the date is unknown. */
export function releaseBadge(offer: Pick<UpdateOffer, 'version' | 'released'>): string {
  const date = offer.released && /^\d{4}-\d{2}-\d{2}/.test(offer.released) ? offer.released.slice(0, 10) : '';
  return date ? `Release v${offer.version} (${date})` : `Release v${offer.version}`;
}

function heading(offer: UpdateOffer): string {
  if (offer.required) return 'Update Required';
  if (offer.staged) return 'Update Ready to Install';
  return 'Update Available';
}

function description(offer: UpdateOffer): string {
  if (offer.required) {
    return `VenueDraft ${offer.currentVersion} can no longer be used. Update now to keep working; it takes about a minute and VenueDraft reopens by itself.`;
  }
  if (offer.staged) {
    return 'The new version is downloaded and checked. Restart now to use it, or keep working and it installs the next time you quit.';
  }
  return offer.canDefer
    ? 'A new version of VenueDraft is ready. Update now and VenueDraft restarts into it, or install it now and restart whenever suits you.'
    : 'A new version of VenueDraft is ready. Updating restarts VenueDraft into it.';
}

/**
 * The update prompt: icon, title, a green release badge, then a grey panel with
 * what changed, unsaved work and the buttons. Main sends `dialog:update-offer`
 * and waits for the answer; see askRendererUpdateOffer in main.
 */
export function UpdateOfferDialog({ preview }: { preview?: UpdateOffer } = {}) {
  const [offer, setOffer] = useState<UpdateOffer | null>(preview ?? null);
  const [saveWork, setSaveWork] = useState(true);
  const [showChanges, setShowChanges] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (preview) return;
    return api.onUpdateOffer?.((next) => {
      setSaveWork(true);
      setShowChanges(false);
      setOffer(next);
    });
  }, [preview]);

  useEffect(() => {
    if (!offer) return;
    if (!preview) api.ackUpdateOffer?.(offer.id);
    primary.current?.focus();
  }, [offer, preview]);

  const answer = (choice: UpdateOfferChoice) => {
    if (!offer) return;
    const reply: UpdateOfferAnswer = { choice, saveWork };
    if (!preview) api.resolveUpdateOffer?.(offer.id, reply);
    setOffer(null);
  };

  // Escape is the quiet way out: Later, or keep it for the quit. A required
  // update has no quiet way out.
  useEffect(() => {
    if (!offer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (offer.required) return;
      answer(offer.staged ? 'on-quit' : 'later');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer, saveWork]);

  if (!offer) return null;

  const changes = offer.changes ?? [];
  const hasDetails = changes.length > 0 || !!offer.notes;
  const facts = [
    `You're on ${offer.currentVersion}`,
    ...(offer.bytes && !offer.staged ? [`${formatBytes(offer.bytes)} download`] : []),
  ];
  const icon = offer.required ? <IconShieldAlert /> : offer.staged ? <IconRestart /> : <IconDownload />;

  return (
    <div className="update-offer-backdrop" role="presentation" data-testid="update-offer">
      <section
        className={`update-offer${offer.required ? ' is-required' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="update-offer-title"
        aria-describedby="update-offer-description"
      >
        <div className="update-offer-head">
          <div className="update-offer-icon">{icon}</div>
          <h2 id="update-offer-title">{heading(offer)}</h2>
          <span className="update-offer-badge">{releaseBadge(offer)}</span>
          {offer.title && <p className="update-offer-headline">{offer.title}</p>}
        </div>

        <div className="update-offer-body">
          <p id="update-offer-description" className="update-offer-description">
            {description(offer)}
          </p>
          <p className="update-offer-facts">
            {facts.join(' · ')}
            {!offer.required && !offer.staged && (
              <>
                {' · '}
                <button type="button" className="update-offer-link" onClick={() => answer('schedule')}>
                  Remind me at a set time…
                </button>
              </>
            )}
          </p>

          {hasDetails && (
            <div className="update-offer-changes">
              <button
                type="button"
                className="update-offer-changes-toggle"
                aria-expanded={showChanges}
                onClick={() => setShowChanges((open) => !open)}
              >
                What&rsquo;s new in {offer.version}
                <IconChevron open={showChanges} />
              </button>
              {showChanges && (
                <div className="update-offer-changes-list">
                  {offer.notes && <p className="update-offer-notes">{offer.notes}</p>}
                  {changes.length > 0 && (
                    <ul>
                      {changes.map((change, index) => (
                        <li key={index}>
                          <ChangeChip kind={change.kind} />
                          <span>{change.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {offer.unsavedWork.length > 0 && (
            <div className="update-offer-work">
              <label>
                <input type="checkbox" checked={saveWork} onChange={(event) => setSaveWork(event.target.checked)} />
                <span>Save my open work before restarting</span>
              </label>
              <p>
                {offer.unsavedWork.join(', ')}.{' '}
                {saveWork
                  ? 'Saved in place first. Anything that cannot be saved is kept and offered when VenueDraft reopens.'
                  : 'Not saved, but kept: VenueDraft offers it back when it reopens.'}
              </p>
            </div>
          )}

          <div className="update-offer-actions">
            {offer.required ? (
              <>
                <button type="button" className="update-offer-ghost" onClick={() => answer('quit')}>
                  Quit VenueDraft
                </button>
                <button ref={primary} type="button" className="update-offer-primary" onClick={() => answer('now')}>
                  Update Now
                </button>
              </>
            ) : offer.staged ? (
              <>
                <button type="button" className="update-offer-ghost" onClick={() => answer('on-quit')}>
                  Install When I Quit
                </button>
                <button ref={primary} type="button" className="update-offer-primary" onClick={() => answer('now')}>
                  Restart Now
                </button>
              </>
            ) : (
              <>
                <button type="button" className="update-offer-ghost" onClick={() => answer('later')}>
                  Remind Me Later
                </button>
                {offer.canDefer && (
                  <button
                    type="button"
                    className="update-offer-secondary"
                    title="Download and check it now; it installs the next time you quit"
                    onClick={() => answer('on-quit')}
                  >
                    Install, Restart Later
                  </button>
                )}
                <button ref={primary} type="button" className="update-offer-primary" onClick={() => answer('now')}>
                  Update Now
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
