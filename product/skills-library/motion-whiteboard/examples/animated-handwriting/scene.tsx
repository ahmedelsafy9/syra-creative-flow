import {makeScene2D} from '@motion-canvas/2d';
import {Whiteboard} from '../wb';

// Handwriting, both ways.
//  - Stroke mode (default for Latin text, digits and simple maths): the text is set in a single-line
//    font and the pen traces every letter along its centre line. Fonts: hand, print, script, tech.
//  - Reveal mode (any font, any script): the browser shapes the text, so Arabic stays joined and
//    right-to-left; the ink is uncovered in writing direction while the pen rides the letters.
// Pieces without `at` follow the piece before them.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 18});
  wb.write('written,', {x: 230, y: 250, size: 160, font: 'script', at: 0.7});
  const typed = wb.write('typed', {x: 1180, y: 236, size: 110, font: 'tech', color: 'var(--muted)', at: 3});
  wb.strike(typed, {color: 'var(--accent-0)', lineWidth: 7});

  const title = wb.write('How ideas grow', {x: 960, y: 520, size: 150, family: 'Caveat', color: 'var(--accent-3)', align: 'center', at: 5.8});
  wb.underline(title, {color: 'var(--accent-0)'});

  wb.write('a label, in print', {x: 250, y: 756, size: 76, font: 'print', at: 8.3});
  const formula = wb.write('a^2 + b^2 = c^2', {x: 1180, y: 760, size: 104, font: 'print', at: 10.4});
  wb.frame(formula, {color: 'var(--accent-1)', pad: 26, speed: 1.6});

  const arabic = wb.write('من اليمين إلى اليسار', {x: 1760, y: 990, size: 104, color: 'var(--accent-0)', at: 13.6});
  wb.underline(arabic, {rtl: true, color: 'var(--text)'});
  yield* wb.play();
});
