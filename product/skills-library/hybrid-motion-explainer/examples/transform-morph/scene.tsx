import {makeScene2D} from '@motion-canvas/2d';
import bulb from '../sketches/bulb.svg?raw';
import rocket from '../sketches/rocket.svg?raw';
import {Whiteboard} from '../wb';

// A transition with no cut: a finished drawing (`drawn: true`, as if carried over from the scene
// before) whose lines flow into a new drawing while the camera pushes in. Then the pen adds to it.
// Between scene files, use Motion Canvas' own transitions (slideTransition, fadeTransition ...):
//   yield* all(slideTransition(Direction.Left, 0.7), wb.play());
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 8});
  const idea = wb.sketch(bulb, {x: 660, y: 150, width: 600, drawn: true});
  const launch = wb.sketch(rocket, {x: 660, y: 150, width: 600, parallel: true});
  wb.morph(idea, launch, {at: 1.6, duration: 1.3});
  wb.look({at: 1.6, duration: 1.3, x: 960, y: 520, zoom: 1.12});
  wb.look({at: 3.2, duration: 1.2, x: 960, y: 540, zoom: 1});
  wb.draw(['M560 830 L560 930', 'M610 800 L610 960', 'M1310 800 L1310 960', 'M1360 830 L1360 930'], {at: 3.3, color: 'var(--muted)', lineWidth: 6, speed: 1.4});
  wb.write('lift-off', {x: 1400, y: 690, size: 110, font: 'script', color: 'var(--accent-0)', at: 5, speed: 1.3});
  yield* wb.play();
});
