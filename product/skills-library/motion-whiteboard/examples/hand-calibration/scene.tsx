import {makeScene2D} from '@motion-canvas/2d';
import {Whiteboard} from '../wb';

// Hand calibration: the hand drawn with its calibration overlay (handDebug).
//   red dashed box   = the picture's bounds as placed on the board
//   red cross+circle = the pen-tip anchor from hand.json, which is also the rotation origin
//   green dashes     = the tip's real path over the last 0.8 s
// Check on stills: the cross sits on the nib, on the ink head, on every stroke and at every angle;
// the hand turns about the cross, not about the picture's centre; between strokes it lifts and travels.
// Paths: a long horizontal (rotation at the left and right of the board), a circle (every direction),
// a zigzag (sharp turns), short dashes (many lifts), and corners (the hand far up-left and down-right).
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 10.6, handDebug: true});
  wb.draw('M160 200 H1760', {at: 0.3, duration: 1.2, color: 'var(--accent-0)', lineWidth: 7, wobble: 0});
  wb.draw('M560 560 m-200 0 a200 200 0 1 0 400 0 a200 200 0 1 0 -400 0', {duration: 1.3, color: 'var(--accent-1)', lineWidth: 7, wobble: 0});
  wb.draw('M900 760 L1000 420 L1100 760 L1200 420 L1300 760 L1400 420', {duration: 1.1, color: 'var(--accent-3)', lineWidth: 7, wobble: 0});
  wb.draw(['M1500 520 h80', 'M1620 520 h80', 'M1500 600 h80', 'M1620 600 h80'], {duration: 0.9, lineWidth: 7, wobble: 0});
  wb.draw(['M90 90 l60 0 l0 60', 'M1830 990 l-60 0 l0 -60'], {duration: 0.9, color: 'var(--accent-2)', lineWidth: 7, wobble: 0});
  wb.write('tip = ink head', {x: 960, y: 960, size: 56, align: 'center'});
  yield* wb.play();
});
