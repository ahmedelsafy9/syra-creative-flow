import {makeScene2D} from '@motion-canvas/2d';
import {Direction, all, slideTransition} from '@motion-canvas/core';
import drawing from '../sketches/NAME.svg?raw';
import {Whiteboard} from '../wb';

// One scene = one board. Copy this file to src/scenes/<id>.tsx, add it to src/project.ts,
// and give it an entry with the same id in src/storyboard.json (start, end, beats).
//
// Everything is declared first and played once: `yield* wb.play()` runs the scene clock from the
// scene's start to its end in the storyboard. Cues are beat ids from the storyboard ('desk'),
// seconds on the scene clock (2.5), wb.after(piece, gap) / wb.with(piece, offset), or nothing
// (the piece follows the one declared before it). Declare pen pieces in the order they are drawn.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'SCENE_ID'});

  // a drawing from a sketch file; each data-part can start on its own beat
  const art = wb.sketch(drawing, {x: 260, y: 220, width: 900, cues: {main: 'draw'}});

  // words: Latin text is traced letter by letter, Arabic / display fonts are revealed along the ink
  const title = wb.write('Title', {x: 960, y: 160, size: 120, align: 'center', at: 'title'});
  wb.underline(title);

  // marks that depend on another piece: underline, frame, ring, strike, highlight; plus arrows
  wb.arrow([1300, 520], [1180, 600], {bend: 30, at: wb.after(art, 0.2)});
  wb.write('label', {x: 1320, y: 520, size: 64, font: 'print'});

  // camera (optional): wb.look({at: 'zoom', duration: 1.2, x: 700, y: 500, zoom: 1.4});
  // leave (optional):  wb.fade('all', {at: 'out', duration: 0.5});

  // The first scene of a video plays alone: `yield* wb.play();`
  // Every later scene arrives with a transition so there is never a hard cut:
  yield* all(slideTransition(Direction.Right, 0.7), wb.play());
});
