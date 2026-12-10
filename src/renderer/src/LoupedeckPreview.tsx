import { useMemo, useState } from 'react';

import { CONTROL_SURFACE_ACTIONS } from '../../shell/control-surface.js';
import { deckTileSvg } from '../../shell/control-glyphs.js';
import { LOUPEDECK_KNOB_TITLES, LOUPEDECK_KNOBS, LOUPEDECK_PAGES, LOUPEDECK_ROUND_BUTTONS } from '../../shell/loupedeck-layout.js';

const actionOf = (key: string) => CONTROL_SURFACE_ACTIONS.find((action) => action.key === key);
const titleOf = (key: string) => actionOf(key)?.title ?? LOUPEDECK_KNOB_TITLES[key] ?? key;
const plain = (title: string) => title.replace('\n', ' ');

/** The same key picture the Loupedeck shows (drawn from the Stream Deck icons). */
function Tile({ keyName, size }: { keyName: string; size: number }) {
  const src = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(deckTileSvg(keyName, titleOf(keyName), size * 2))}`,
    [keyName, size],
  );
  return <img className="lpd-tile" src={src} width={size} height={size} alt="" draggable={false} />;
}

/** One knob: its picture on the screen edge, and what turning and pressing do. */
function Knob({ index }: { index: number }) {
  const knob = LOUPEDECK_KNOBS[index]!;
  const turn = knob.turn ? `Turn: ${plain(titleOf(knob.turn[1]))} / ${plain(titleOf(knob.turn[2]))}` : null;
  const press = knob.press ? `Press: ${plain(titleOf(knob.press))}` : null;
  const label = [turn, press].filter(Boolean).join('. ') || 'Free';
  return (
    <div className="lpd-knob" title={label}>
      <span className="lpd-knob-cap" aria-hidden="true" />
      <span className="sr-only">
        Knob {index + 1}: {label}
      </span>
    </div>
  );
}

/**
 * Settings → Loupedeck: a picture of the Loupedeck Live with the VenueDraft
 * profile on it, one tab per touch page. Hover a key or knob for what it does.
 */
export function LoupedeckPreview() {
  const [page, setPage] = useState(0);
  const keys = LOUPEDECK_PAGES[page]!.keys;
  const knobColumn = (from: number) => (
    <div className="lpd-knobs">
      {[0, 1, 2].map((offset) => (
        <Knob key={offset} index={from + offset} />
      ))}
    </div>
  );
  const knobScreen = (from: number) => (
    <div className="lpd-side" aria-hidden="true">
      {[0, 1, 2].map((offset) => {
        const knob = LOUPEDECK_KNOBS[from + offset]!;
        const art = knob.turn?.[0] ?? knob.press;
        return <div key={offset} className="lpd-side-cell">{art ? <Tile keyName={art} size={44} /> : null}</div>;
      })}
    </div>
  );
  return (
    <figure className="lpd-preview">
      <div className="ds-tabs lpd-tabs" role="tablist" aria-label="Loupedeck pages">
        {LOUPEDECK_PAGES.map((touchPage, index) => (
          <button
            key={touchPage.title}
            type="button"
            role="tab"
            aria-selected={index === page}
            className={index === page ? 'is-on' : undefined}
            onClick={() => setPage(index)}
          >
            {touchPage.title}
          </button>
        ))}
      </div>
      <div className="lpd-device" role="tabpanel" aria-label={`${LOUPEDECK_PAGES[page]!.title} page`}>
        <div className="lpd-top">
          {knobColumn(0)}
          <div className="lpd-screen">
            {knobScreen(0)}
            <ul className="lpd-grid">
              {keys.map((key, index) => (
                <li key={`${page}-${index}`} title={actionOf(key)?.tooltip ?? plain(titleOf(key))}>
                  <Tile keyName={key} size={58} />
                  <span className="sr-only">{plain(titleOf(key))}</span>
                </li>
              ))}
            </ul>
            {knobScreen(3)}
          </div>
          {knobColumn(3)}
        </div>
        <ul className="lpd-round" aria-label="Round buttons">
          {LOUPEDECK_ROUND_BUTTONS.map((key, index) => (
            <li key={key} title={actionOf(key)?.tooltip}>
              <span className="lpd-round-cap" aria-hidden="true">
                {index + 1}
              </span>
              <span className="lpd-round-label">{plain(titleOf(key))}</span>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className="settings-note">
        {page === 0 ? 'Swipe the screen for the other pages.' : page === 4 ? 'Press knob 5 for Enter.' : 'Swipe back to Main any time.'}
      </figcaption>
    </figure>
  );
}
