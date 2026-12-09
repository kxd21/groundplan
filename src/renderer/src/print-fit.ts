/**
 * The scale and orientation a print opens at.
 *
 * Export used to open at 1/8″ landscape whatever the plan, so a long ballroom
 * opened cropped by 91% and the first thing anyone saw was a warning. Now the
 * dialog keeps the saved choice when it fits, and otherwise turns the sheet
 * and steps down to the largest measurable scale that shows the whole plan.
 * Only when no fixed scale fits does it fall back to Fit to page.
 *
 * Pure, so tools/print-fit-test.ts can check it without a renderer.
 */

/** Plan units per foot (Room Viewer stores tenths of an inch). */
const UNITS_PER_FOOT = 120;
/** Sheet margin, and the title block's extra height, in inches. */
const MARGIN_WIDTH = 1;
const MARGIN_HEIGHT = 1.85;

export type PrintScaleChoice = { id: string; inchesPerFoot: number };

export function printFits(
  drawingWidth: number,
  drawingHeight: number,
  paper: { width: number; height: number },
  inchesPerFoot: number,
  landscape: boolean,
): boolean {
  if (!inchesPerFoot) return true;
  const pageWidth = landscape ? paper.height : paper.width;
  const pageHeight = landscape ? paper.width : paper.height;
  const frameWidth = Math.max(0.1, pageWidth - MARGIN_WIDTH);
  const frameHeight = Math.max(0.1, pageHeight - MARGIN_HEIGHT);
  const width = (drawingWidth / UNITS_PER_FOOT) * inchesPerFoot;
  const height = (drawingHeight / UNITS_PER_FOOT) * inchesPerFoot;
  return Math.max(width / frameWidth, height / frameHeight) <= 1.001;
}

export function fittingPrintSetup(options: {
  drawingWidth: number;
  drawingHeight: number;
  paper: { width: number; height: number };
  scales: readonly PrintScaleChoice[];
  scaleId: string;
  landscape: boolean;
}): { scaleId: string; landscape: boolean } {
  const { drawingWidth, drawingHeight, paper, scales, scaleId, landscape } = options;
  const chosen = scales.find((scale) => scale.id === scaleId);
  // Fit to page always fits; a saved scale that fits is the user's to keep.
  if (!chosen || !chosen.inchesPerFoot) return { scaleId, landscape };
  if (printFits(drawingWidth, drawingHeight, paper, chosen.inchesPerFoot, landscape)) {
    return { scaleId, landscape };
  }
  // The same scale on the sheet turned the other way keeps the drawing measurable at the size they chose.
  if (printFits(drawingWidth, drawingHeight, paper, chosen.inchesPerFoot, !landscape)) {
    return { scaleId, landscape: !landscape };
  }
  // Otherwise the largest fixed scale that fits, preferring the orientation that matches the drawing's shape.
  const wide = drawingWidth >= drawingHeight;
  const orientations = wide === landscape ? [landscape, !landscape] : [!landscape, landscape];
  const fixed = scales
    .filter((scale) => scale.inchesPerFoot > 0 && scale.inchesPerFoot < chosen.inchesPerFoot)
    .sort((a, b) => b.inchesPerFoot - a.inchesPerFoot);
  for (const scale of fixed) {
    for (const turned of orientations) {
      if (printFits(drawingWidth, drawingHeight, paper, scale.inchesPerFoot, turned)) {
        return { scaleId: scale.id, landscape: turned };
      }
    }
  }
  const fit = scales.find((scale) => !scale.inchesPerFoot);
  return { scaleId: fit?.id ?? scaleId, landscape: wide };
}
