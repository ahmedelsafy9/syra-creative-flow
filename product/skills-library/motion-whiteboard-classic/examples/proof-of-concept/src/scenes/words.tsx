import {makeScene2D} from '@motion-canvas/2d';
import {all, fadeTransition} from '@motion-canvas/core';
import {Whiteboard} from '../wb';

// Scene 4: writing. Script and print are traced letter by letter along single-line fonts;
// the display title and the Arabic line are set by the browser and revealed along their ink.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'words'});
  wb.write('written,', {x: 230, y: 250, size: 160, font: 'script', at: 'written', speed: 1.3});
  const typed = wb.write('typed', {x: 1180, y: 236, size: 110, font: 'tech', color: 'var(--muted)', at: 'typed', speed: 2.2});
  wb.strike(typed, {color: 'var(--accent-0)', lineWidth: 7, speed: 2});

  const title = wb.write('How ideas grow', {x: 960, y: 520, size: 150, family: 'Caveat', color: 'var(--accent-3)', align: 'center', at: 'title', speed: 1.4});
  wb.underline(title, {color: 'var(--accent-0)', speed: 1.6});

  // a label: a tiny sprout, an arrow, two words
  wb.draw(['M330 800 C326 760 336 716 330 672', 'M330 730 C290 722 270 688 280 656 C316 664 334 696 330 730', 'M332 704 C370 694 394 660 386 628 C352 636 328 668 332 704'], {at: 'label', color: 'var(--accent-1)', lineWidth: 7, speed: 1.3});
  wb.arrow([600, 734], [430, 716], {bend: -24, color: 'var(--accent-0)', speed: 1.5});
  wb.write('a sprout', {x: 624, y: 756, size: 76, font: 'print', speed: 1.4});

  const formula = wb.write('a^2 + b^2 = c^2', {x: 1180, y: 760, size: 104, font: 'print', at: 'formula', speed: 1.4});
  wb.frame(formula, {color: 'var(--accent-1)', pad: 26, speed: 2.2});

  const arabic = wb.write('من اليمين إلى اليسار', {x: 1760, y: 990, size: 104, color: 'var(--accent-0)', at: 'arabic'});
  wb.underline(arabic, {rtl: true, color: 'var(--text)'});
  yield* all(fadeTransition(0.45), wb.play());
});
