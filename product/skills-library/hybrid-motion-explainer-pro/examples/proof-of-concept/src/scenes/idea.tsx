import {makeScene2D} from '@motion-canvas/2d';
import bulb from '../sketches/bulb.svg?raw';
import {Whiteboard} from '../wb';

// Scene 1: one object, many paths. Each part of the sketch starts on its own beat.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'idea'});
  wb.sketch(bulb, {x: 660, y: 150, width: 600, cues: {glass: 'glass', sprout: 'sprout', rays: 'rays', glow: 'glow'}});
  yield* wb.play();
});
