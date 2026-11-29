import {makeScene2D} from '@motion-canvas/2d';
import office from '../sketches/office.svg?raw';
import {Whiteboard} from '../wb';

// A complex illustration: seven layers (room, desk, screen, lamp, plant, window, person), each a
// data-part in the SVG with its own cue. Small details inside a part carry data-speed so they are
// drawn faster; colour washes sit under the lines and soak in as each part is finished.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 19});
  wb.sketch(office, {
    x: 180,
    y: 50,
    width: 1560,
    speed: 1.9,
    cues: {room: 0.6, desk: 3.6, screen: 5.9, lamp: 8.1, plant: 9.6, window: 11.2, person: 14.4},
  });
  yield* wb.play();
});
