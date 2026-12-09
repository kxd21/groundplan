import { useEffect, useState } from 'react';
import { releaseFor } from '../../update/changelog.js';

const api = window.groundplan;

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

/**
 * One line, once, after VenueDraft updates itself: what is new, a Learn more
 * that opens the changelog, and a close. Main decides whether to show it
 * (app:whats-new-banner) and remembers that it was seen.
 */
export function WhatsNewBanner({
  onLearnMore,
  preview,
}: {
  onLearnMore: () => void;
  preview?: string;
}) {
  const [version, setVersion] = useState<string | null>(preview ?? null);

  useEffect(() => {
    if (preview) return;
    let live = true;
    // After the rename screen and the launch work have settled.
    const timer = window.setTimeout(() => {
      void api
        .whatsNewBanner?.()
        .then((reply) => {
          if (live && reply?.show) setVersion(reply.version);
        })
        .catch(() => undefined);
    }, 1500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [preview]);

  if (!version) return null;

  const release = releaseFor(version);
  const dismiss = () => {
    setVersion(null);
    if (!preview) void api.markWhatsNewSeen?.();
  };

  return (
    <div className="whats-new-banner" role="status" data-testid="whats-new-banner">
      <svg className="whats-new-banner-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden focusable={false}>
        <path
          {...stroke}
          d="M9.94 14.06 8.5 19.5l-1.44-5.44L1.5 12.5l5.56-1.56L8.5 5.5l1.44 5.44 5.56 1.56zM18 3v4M16 5h4M19 15v4M17 17h4"
        />
      </svg>
      <p>
        <strong>VenueDraft {version}</strong>
        {release ? `: ${release.title}.` : ' is installed.'}
      </p>
      <button
        type="button"
        className="whats-new-banner-more"
        onClick={() => {
          dismiss();
          onLearnMore();
        }}
      >
        Learn more
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden focusable={false}>
          <path {...stroke} d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
      <button type="button" className="whats-new-banner-close" aria-label="Close" onClick={dismiss}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden focusable={false}>
          <path {...stroke} d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
