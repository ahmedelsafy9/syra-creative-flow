import {makeScene2D} from '@motion-canvas/2d';
import {Whiteboard} from '../wb';

// Hand following a path: the pen tip is pinned to the stroke while the hand turns like a forearm
// pivoting from the elbow and leans a little into fast movement. Four pieces join end to start, so
// the pen never lifts between them; a pale dashed guide (drawn by nobody) shows the tip never leaves it.
const CURVE = 'M170 800 C290 420 560 300 760 520 C860 630 900 770 1010 730';
const LOOP = 'M1010 730 C1130 690 1200 540 1100 460 C1000 380 920 500 1020 580 C1100 640 1210 610 1270 530';
const TURN = 'M1270 530 L1340 300 L1410 580 L1480 270 L1550 540 L1620 250';
const SPIRAL = 'M1620 250 C1710 205 1815 265 1800 372 C1786 470 1664 486 1646 404 C1634 344 1706 322 1736 372';

export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 10});
  wb.draw([CURVE, LOOP, TURN, SPIRAL], {at: 0.5, duration: 1.6, parallel: true, color: 'var(--muted)', lineWidth: 4, dash: [4, 16], wobble: 0});
  wb.draw(CURVE, {at: 2.8, duration: 1.75, color: 'var(--accent-0)', lineWidth: 9, wobble: 0});
  wb.draw(LOOP, {at: 4.55, duration: 0.85, color: 'var(--accent-3)', lineWidth: 9, wobble: 0});
  wb.draw(TURN, {at: 5.4, duration: 1.25, color: 'var(--accent-1)', lineWidth: 9, wobble: 0});
  wb.draw(SPIRAL, {at: 6.9, duration: 1.4, color: 'var(--accent-0)', lineWidth: 9, wobble: 0});
  yield* wb.play();
});
