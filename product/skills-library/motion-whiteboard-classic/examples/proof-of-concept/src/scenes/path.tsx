import {makeScene2D} from '@motion-canvas/2d';
import {Direction, all, slideTransition} from '@motion-canvas/core';
import {Whiteboard} from '../wb';

// Scene 2: the pen tip stays on a changing path. Four pieces that join end to start,
// so the hand never lifts: a wide curve, a loop, sharp zigzags, a closing spiral.
const CURVE = 'M170 800 C290 420 560 300 760 520 C860 630 900 770 1010 730';
const LOOP = 'M1010 730 C1130 690 1200 540 1100 460 C1000 380 920 500 1020 580 C1100 640 1210 610 1270 530';
const TURN = 'M1270 530 L1340 300 L1410 580 L1480 270 L1550 540 L1620 250';
const SPIRAL = 'M1620 250 C1710 205 1815 265 1800 372 C1786 470 1664 486 1646 404 C1634 344 1706 322 1736 372';

export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'path'});
  // the guide: pale, dashed, and nobody draws it
  wb.draw([CURVE, LOOP, TURN, SPIRAL], {at: 'guide', duration: 1.6, parallel: true, color: 'var(--muted)', lineWidth: 4, dash: [4, 16], wobble: 0});
  wb.draw(CURVE, {at: 'curve', color: 'var(--accent-0)', lineWidth: 9, wobble: 0, duration: 1.75});
  wb.draw(LOOP, {at: 'loop', color: 'var(--accent-3)', lineWidth: 9, wobble: 0, duration: 0.85});
  wb.draw(TURN, {at: 'turn', color: 'var(--accent-1)', lineWidth: 9, wobble: 0, duration: 1.25});
  wb.draw(SPIRAL, {at: 'spiral', color: 'var(--accent-0)', lineWidth: 9, wobble: 0, duration: 1.4});
  // quiet labels that appear with each piece (no pen: the hand is busy on the line)
  wb.write('curve', {x: 420, y: 300, size: 58, font: 'print', color: 'var(--muted)', parallel: true, at: 'curve', duration: 0.6});
  wb.write('loop', {x: 1010, y: 350, size: 58, font: 'print', color: 'var(--muted)', parallel: true, at: 'loop', duration: 0.5});
  wb.write('sharp turns', {x: 1300, y: 690, size: 58, font: 'print', color: 'var(--muted)', parallel: true, at: 'turn', duration: 0.8});
  yield* all(slideTransition(Direction.Right, 0.7), wb.play());
});
