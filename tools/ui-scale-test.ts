/** Interface size: Auto picks a zoom from the display's work area. */
import { autoUiScale, parseUiScaleMode, uiZoomFor } from '../src/main/ui-scale.js';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed++;
};

check('13" laptop stays at 100%', autoUiScale(1440, 875) === 1, String(autoUiScale(1440, 875)));
check('14" MacBook Pro stays at 100%', autoUiScale(1512, 944) === 1, String(autoUiScale(1512, 944)));
check('16" MacBook Pro grows a little', autoUiScale(1728, 1085) > 1 && autoUiScale(1728, 1085) <= 1.1, String(autoUiScale(1728, 1085)));
check('1080p monitor grows a little', autoUiScale(1920, 1040) >= 1 && autoUiScale(1920, 1040) <= 1.1, String(autoUiScale(1920, 1040)));
check('27" 1440p monitor is clearly larger', autoUiScale(2560, 1400) >= 1.25, String(autoUiScale(2560, 1400)));
check('ultrawide follows its height, not its width', autoUiScale(3440, 1400) === autoUiScale(2560, 1400));
check('never past 130%', autoUiScale(5120, 2880) === 1.3);
check('never below 100%', autoUiScale(1024, 700) === 1);
check('5% steps', Math.abs(autoUiScale(2000, 1300) * 20 - Math.round(autoUiScale(2000, 1300) * 20)) < 1e-9);
check('bad sizes are 100%', autoUiScale(0, 0) === 1 && autoUiScale(NaN, 900) === 1);
check('fixed sizes are their percentage', uiZoomFor(125, 1440, 900) === 1.25 && uiZoomFor(90, 2560, 1440) === 0.9);
check('mode parsing', parseUiScaleMode('auto') === 'auto' && parseUiScaleMode('110') === 110 && parseUiScaleMode(37) === 'auto' && parseUiScaleMode(null) === 'auto');

check('a small window on a big screen keeps room for the toolbar', uiZoomFor('auto', 2560, 1400, 1440, 872) < 1.3 && uiZoomFor('auto', 2560, 1400, 1440, 872) >= 1, String(uiZoomFor('auto', 2560, 1400, 1440, 872)));
check('a full-screen window on a big screen gets the display size', uiZoomFor('auto', 2560, 1400, 2560, 1400) === 1.3);
check('Auto never shrinks a small window below 100%', uiZoomFor('auto', 1440, 875, 900, 600) === 1);

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('ui scale: all checks passed');
