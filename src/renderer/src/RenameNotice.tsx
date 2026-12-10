import { useEffect, useRef, useState } from 'react';
import { BrandTile } from './icons.js';
import './rename-notice.css';

const api = window.groundplan;

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function IconVdFile() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden focusable={false}>
      <path {...stroke} d="M4 1.75h5.25L12.5 5v9.25H4z" />
      <path {...stroke} d="M9.25 1.75V5h3.25" />
      <rect x="5.75" y="8.5" width="5" height="1.6" rx="0.4" fill="var(--rn-accent)" />
    </svg>
  );
}

function IconRoomViewer() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden focusable={false}>
      <rect {...stroke} x="2" y="2.75" width="12" height="10.5" rx="1.25" />
      <path {...stroke} d="M5 9.25l2 2 4-4.5" />
    </svg>
  );
}

function IconCarried() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden focusable={false}>
      <path {...stroke} d="M2.5 5.5h9m0 0L9 3m2.5 2.5L9 8" />
      <path {...stroke} d="M13.5 10.5h-9m0 0L7 8m-2.5 2.5L7 13" />
    </svg>
  );
}

/**
 * Shown once, to people who used the app when it was called Groundplan: the
 * name changed, nothing else did. New installs never see it. Main decides
 * (app:rename-notice) and remembers the Continue in settings.
 */
export function RenameNotice({ preview = false }: { preview?: boolean }) {
  const [open, setOpen] = useState(preview);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (preview) return;
    let live = true;
    void api
      .renameNotice()
      .then((reply) => {
        if (live && reply.show) setOpen(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [preview]);

  useEffect(() => {
    if (!open) return;
    button.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  function close() {
    setOpen(false);
    if (!preview) void api.settingsPatch({ notices: { renameSeen: true } });
  }

  return (
    <div className="rename-notice-backdrop" role="presentation" data-testid="rename-notice">
      <section className="rename-notice" role="dialog" aria-modal="true" aria-labelledby="rename-notice-title">
        <div className="rename-notice-hero">
          <div className="rename-notice-mark">
            <BrandTile size={72} />
          </div>
          <div className="rename-notice-names" aria-hidden>
            <span className="rename-notice-old">Groundplan</span>
            <svg className="rename-notice-arrow" viewBox="0 0 16 16">
              <path {...stroke} d="M3 8h10m0 0L9.5 4.5M13 8l-3.5 3.5" />
            </svg>
            <span className="rename-notice-new">VenueDraft</span>
          </div>
          <h1 id="rename-notice-title">Groundplan is now VenueDraft</h1>
          <p className="rename-notice-lede">A new name for the same app. Your plans, gear and settings are all here.</p>
        </div>
        <ul className="rename-notice-points">
          <li>
            <span className="rename-notice-icon">
              <IconVdFile />
            </span>
            <div>
              <strong>Plans save as VD files</strong>
              <span>
                New plans are named like <code>VD.Marriott Ballroom</code> and open in VenueDraft with a double-click.
              </span>
            </div>
          </li>
          <li>
            <span className="rename-notice-icon">
              <IconRoomViewer />
            </span>
            <div>
              <strong>Room Viewer files still work</strong>
              <span>.rv4 plans open, edit and save just as before, so they still open in Room Viewer.</span>
            </div>
          </li>
          <li>
            <span className="rename-notice-icon">
              <IconCarried />
            </span>
            <div>
              <strong>Everything came with you</strong>
              <span>Inventory, recent plans, settings, AI assistants and Stream Deck or Loupedeck buttons.</span>
            </div>
          </li>
        </ul>
        <div className="rename-notice-actions">
          <button ref={button} type="button" className="rename-notice-continue" onClick={close}>
            Continue
          </button>
        </div>
      </section>
    </div>
  );
}
