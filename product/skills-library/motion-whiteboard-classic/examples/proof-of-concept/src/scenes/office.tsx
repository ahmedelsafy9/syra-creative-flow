import {makeScene2D} from '@motion-canvas/2d';
import {Direction, all, slideTransition} from '@motion-canvas/core';
import office from '../sketches/office.svg?raw';
import {Whiteboard} from '../wb';

// Scene 3: a detailed illustration in layers. Every part lands on the word that names it;
// small details inside a part are drawn faster (data-speed in the SVG).
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'office'});
  wb.sketch(office, {
    x: 180,
    y: 50,
    width: 1560,
    speed: 1.9,
    cues: {room: 'room', desk: 'desk', screen: 'screen', lamp: 'lamp', plant: 'plant', window: 'window', person: 'person'},
  });
  yield* all(slideTransition(Direction.Bottom, 0.7), wb.play());
});
