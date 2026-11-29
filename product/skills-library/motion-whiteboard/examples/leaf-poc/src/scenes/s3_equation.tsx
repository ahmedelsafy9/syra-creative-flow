import {makeScene2D} from '@motion-canvas/2d';
import {all, fadeTransition} from '@motion-canvas/core';
import {Whiteboard} from '../wb';

// D: handwriting. Title and equation traced letter by letter (stroke font, sub-scripts, drawn arrow);
// the Arabic name revealed right to left, joined (a reveal, not a traced pen path); glosses written under each word.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'equation'});
  const title = wb.write('photosynthesis', {x: 960, y: 250, size: 64, align: 'center', color: 'var(--accent-0)', at: 'title', duration: 0.55});
  const eq = wb.equation('6CO_2 + 6H_2O -> C_6H_{12}O_6 + 6O_2', {x: 960, y: 450, size: 72, align: 'center', duration: 1.35});
  const ar1 = wb.write('البناء', {x: 1000, y: 690, size: 120, align: 'left', dir: 'rtl', at: 'ar1', duration: 0.5});
  const ar2 = wb.write('الضوئي', {x: 930, y: 690, size: 120, align: 'right', dir: 'rtl', at: 'ar2', duration: 0.55});
  const g1 = wb.write('building', {x: 1150, y: 810, size: 48, align: 'center', color: 'var(--muted)', at: 'g1', duration: 0.38});
  const g2 = wb.write('of light', {x: 775, y: 810, size: 48, align: 'center', color: 'var(--muted)', at: 'g2', duration: 0.38});
  void [title, eq, ar1, ar2, g1, g2];
  yield* all(fadeTransition(0.6), wb.play());
});
