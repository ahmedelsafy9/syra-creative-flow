import {makeScene2D} from '@motion-canvas/2d';
import leaf from '../sketches/leaf.svg?raw';
import section from '../sketches/section.svg?raw';
import {Whiteboard} from '../wb';

// A + B: a leaf drawn whole, then a magnifier opens a layered cross-section beside it.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'leaf'});
  const S = {x: 940, y: 380, width: 900};
  wb.sketch(leaf, {x: 70, y: 330, width: 640, at: 'leaf', duration: 2.25, only: ['outline', 'veins']});
  wb.ring({x: 325, y: 500, w: 115, h: 105}, {at: 'inside', duration: 0.3, color: 'var(--accent-2)', round: true});
  wb.arrow([448, 548], [925, 590], {bend: -40, duration: 0.22, color: 'var(--accent-2)'});
  // sketch-to-final: light pencil construction lines lay out the layers, then fade once the ink is done
  wb.sketch(section, {...S, at: 'guides', duration: 0.5, parallel: true, only: ['guides']});
  wb.sketch(section, {...S, at: 'skin', duration: 0.62, only: ['skin']});
  wb.sketch(section, {...S, at: 'skin', duration: 0.6, parallel: true, only: ['skincells']});
  wb.sketch(section, {...S, at: 'cells', duration: 1.05, only: ['palisade']});
  // detail reveal: the chloroplasts appear in their cells without the pen
  wb.sketch(section, {...S, at: 'chloro', duration: 0.7, parallel: true, only: ['chloro']});
  wb.sketch(section, {...S, at: 'spongy', duration: 1.5, only: ['spongy']});
  wb.sketch(section, {...S, at: 'spongy', duration: 0.8, parallel: true, only: ['lower']});
  wb.sketch(section, {...S, duration: 0.22, only: ['stoma']});
  wb.draw(
    [
      'M1470 210 L1490 250 L1470 290 L1490 330 L1476 372 M1460 354 L1476 376 L1494 358',
      'M1590 200 L1610 240 L1590 280 L1610 320 L1596 372 M1580 354 L1596 376 L1614 358',
      'M1710 210 L1730 250 L1710 290 L1730 330 L1716 372 M1700 354 L1716 376 L1734 358',
    ],
    {at: 'rays', color: 'var(--accent-2)', lineWidth: 5, duration: 0.38},
  );
  yield* wb.play();
});
