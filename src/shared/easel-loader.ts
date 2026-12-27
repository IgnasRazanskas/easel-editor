/**
 * The bristle marks of a stroke. Each stroke mirrors them another way, so that they do not repeat.
 * @param transform Of an SVG that is 600 x 136.
 */
const stroke = (transform: string): string =>
  '<div class="el-stroke"><div class="el-window"><div class="el-paint">' +
  '<svg viewBox="0 0 600 136" preserveAspectRatio="none">' +
  `<g transform="${transform}" fill="none" stroke-linecap="round">` +
  '<path stroke="var(--paint)" stroke-width="96" stroke-linecap="butt" d="M20 68Q300 60 584 68"/>' +
  '<path stroke="var(--paint)" stroke-width="18" d="M30 18Q280 8 560 16M12 40Q300 30 588 38M22 64H592M8 90Q300 84 580 92M34 116Q300 124 566 114"/>' +
  '<path stroke="var(--groove)" stroke-width="5" d="M40 28Q250 18 430 26M150 50Q360 42 570 50M24 76Q200 70 330 76M390 80Q480 78 560 82M60 103Q300 98 520 104"/>' +
  '<path stroke="var(--groove)" stroke-width="8" d="M50 124Q300 133 550 122"/>' +
  '</g></svg></div></div></div>';

const STROKES = [
  'matrix(1 0 0 1 0 0)',
  'matrix(-1 0 0 1 600 0)',
  'matrix(1 0 0 -1 0 136)',
  'matrix(-1 0 0 -1 600 136)',
];

const OUTLINE =
  'fill="var(--paint)" stroke="var(--bg)" stroke-width="24" paint-order="stroke" stroke-linejoin="round"';

/**
 * The easel that is painted while something loads, see easel-loader.css. It has no text, so it belongs
 * beside one that says what is going on.
 */
export const EASEL_LOADER =
  '<div class="easel-loader" aria-hidden="true">' +
  '<svg viewBox="0 0 706 800" fill="var(--paint)" stroke="var(--paint)" stroke-width="12" stroke-linejoin="round">' +
  '<path d="M367 7H449L432 91H496L492 115H282L288 91H345Z"/>' +
  '<path d="M17 518H690L682 567H575L676 794H595L488 567H243L141 794H57L154 567H8Z"/>' +
  '<path d="M341 590H408L399 735H326Z"/>' +
  '</svg>' +
  `<div class="el-canvas"><div class="el-coat">${STROKES.map(stroke).join('')}<div class="el-full"></div></div></div>` +
  '<div class="el-brush"><div class="el-tilt">' +
  `<div class="el-hair"><svg viewBox="0 0 100 100"><path ${OUTLINE} d="M-32 0C-50 34-48 74-30 100Q2 112 32 96C50 70 50 34 32 0Z"/>` +
  '<path d="M-14 40Q-18 70-12 90M14 36Q19 66 13 88" fill="none" stroke="var(--groove)" stroke-width="6" stroke-linecap="round"/></svg></div>' +
  `<svg viewBox="0 0 100 100" ${OUTLINE}><path d="M-18-150C-34-210-20-260-9-410Q0-424 9-410C20-260 34-210 18-150Z"/><path d="M-28-148H28L34-102H-34Z"/></svg>` +
  '</div></div></div>';
