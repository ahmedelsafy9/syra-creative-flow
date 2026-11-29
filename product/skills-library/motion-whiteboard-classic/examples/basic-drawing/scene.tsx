import {makeScene2D} from '@motion-canvas/2d';
import bulb from '../sketches/bulb.svg?raw';
import {Whiteboard} from '../wb';

// Basic drawing: one sketch, drawn stroke by stroke in file order, each part on its own cue.
// The outline comes first, the hatching is shaded quickly, colour soaks in after the line.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 10.5});
  wb.sketch(bulb, {
    x: 660,
    y: 150,
    width: 600,
    // seconds from the start of the scene. With a storyboard these would be beat ids: {glass: 'glass', ...}
    cues: {glass: 0.8, sprout: 5.4, rays: 7.4, glow: 8.2},
  });
  yield* wb.play();
});
