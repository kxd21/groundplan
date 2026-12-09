import { useEffect, useState } from 'react';

import type { UnitSystem } from '../../format/units.js';
import SpaceCalculator from './SpaceCalculator.js';

/**
 * The calculator as the whole page of its own window, so it can sit beside a
 * plan (or on another screen) while the person keeps drawing.
 *
 * It makes no plan calls. The plan window passes the units, the room size and
 * the theme in the page's address when it pops the calculator out, and again
 * when the person pops it out from a different plan.
 */
interface CalculatorSetup {
  units: UnitSystem;
  roomWidth?: number;
  roomHeight?: number;
  theme: 'dark' | 'light';
  /** Bumps when a new room arrives, so the calculator starts from it. */
  key: number;
}

function parseSetup(query: string, key: number): CalculatorSetup {
  const params = new URLSearchParams(query);
  const number = (name: string) => {
    const value = Number(params.get(name));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  return {
    units: params.get('units') === 'metric' ? 'metric' : 'imperial',
    roomWidth: number('w'),
    roomHeight: number('h'),
    theme: params.get('theme') === 'light' ? 'light' : 'dark',
    key,
  };
}

/** Query text the plan window sends: units, room size in plan units, theme. */
export function calculatorQuery(
  units: UnitSystem,
  roomWidth: number | undefined,
  roomHeight: number | undefined,
  theme: 'dark' | 'light',
): string {
  const params = new URLSearchParams({ units, theme });
  if (roomWidth && roomWidth > 0) params.set('w', String(Math.round(roomWidth)));
  if (roomHeight && roomHeight > 0) params.set('h', String(Math.round(roomHeight)));
  return params.toString();
}

export function CalculatorWindow({ initialQuery }: { initialQuery: string }) {
  const [setup, setSetup] = useState(() => parseSetup(initialQuery, 0));

  useEffect(
    () =>
      window.groundplan.onCalculatorUpdate((query: string) =>
        setSetup((current) => parseSetup(query, current.key + 1)),
      ),
    [],
  );

  useEffect(() => {
    document.title = 'Calculator — VenueDraft';
    // While this window is in front, a Stream Deck shows its number pad.
    window.groundplan.reportControlContext('numbers');
  }, []);

  return (
    <div
      className="app calculator-window"
      data-platform={window.groundplan.platform}
      data-theme={setup.theme}
    >
      <SpaceCalculator
        key={setup.key}
        open
        standalone
        units={setup.units}
        roomWidth={setup.roomWidth}
        roomHeight={setup.roomHeight}
        onClose={() => window.close()}
      />
    </div>
  );
}
