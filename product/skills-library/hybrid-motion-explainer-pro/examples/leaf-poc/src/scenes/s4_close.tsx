import {makeScene2D} from '@motion-canvas/2d';
import leaf from '../sketches/leaf.svg?raw';
import peep from '../sketches/peep.svg?raw';
import {Whiteboard} from '../wb';

// E: the board carries over from D (a cut), the hand wipes it, and redraws the opening leaf. A person
// (Open Peeps, CC0) looks on, and the leaf is coloured in with scribbles as the voice says "cooking with sunlight".
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'close'});
  const title = wb.write('photosynthesis', {x: 960, y: 250, size: 64, align: 'center', color: 'var(--accent-0)', at: 0, parallel: true, duration: 0.01});
  const eq = wb.equation('6CO_2 + 6H_2O -> C_6H_{12}O_6 + 6O_2', {x: 960, y: 450, size: 72, align: 'center', at: 0, parallel: true, duration: 0.01});
  const ar1 = wb.write('البناء', {x: 1000, y: 690, size: 120, align: 'left', dir: 'rtl', at: 0, parallel: true, duration: 0.01});
  const ar2 = wb.write('الضوئي', {x: 930, y: 690, size: 120, align: 'right', dir: 'rtl', at: 0, parallel: true, duration: 0.01});
  const g1 = wb.write('building', {x: 1150, y: 810, size: 48, align: 'center', color: 'var(--muted)', at: 0, parallel: true, duration: 0.01});
  const g2 = wb.write('of light', {x: 775, y: 810, size: 48, align: 'center', color: 'var(--muted)', at: 0, parallel: true, duration: 0.01});
  wb.erase([title, eq, ar1, ar2, g1, g2], {at: 'erase', duration: 0.95, rows: 3});
  wb.sketch(leaf, {x: 260, y: 340, width: 560, at: 'leaf', duration: 1.05, only: ['outline', 'veins']});
  wb.sketch(peep, {x: 1180, y: 300, width: 300, at: 'peep', duration: 1.3});
  wb.sketch(leaf, {x: 260, y: 340, width: 560, at: 'colour', duration: 0.9, only: ['colour']});
  wb.look({at: 3.6, duration: 2.0, x: 880, y: 540, zoom: 1.08});
  yield* wb.play();
});
