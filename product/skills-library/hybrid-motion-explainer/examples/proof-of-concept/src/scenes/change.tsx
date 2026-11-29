import {makeScene2D} from '@motion-canvas/2d';
import {all, fadeTransition} from '@motion-canvas/core';
import bulb from '../sketches/bulb.svg?raw';
import rocket from '../sketches/rocket.svg?raw';
import {Whiteboard} from '../wb';

// Scene 5: no cut. The bulb from scene 1 is back, and its lines flow into a rocket while the
// camera pushes in; then the pen adds what the new drawing needs.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'change'});
  const idea = wb.sketch(bulb, {x: 660, y: 150, width: 600, drawn: true});
  const launch = wb.sketch(rocket, {x: 660, y: 150, width: 600, parallel: true});
  wb.morph(idea, launch, {at: 'morph', duration: 1.3});
  wb.look({at: 'morph', duration: 1.3, x: 960, y: 520, zoom: 1.12});
  wb.look({at: wb.cue('morph') + 1.6, duration: 1.2, x: 960, y: 540, zoom: 1});

  wb.draw(['M560 830 L560 930', 'M610 800 L610 960', 'M1310 800 L1310 960', 'M1360 830 L1360 930'], {at: 'speed', color: 'var(--muted)', lineWidth: 6, speed: 1.4});
  wb.draw(['M470 300 L470 340 M450 320 L490 320', 'M1450 240 L1450 280 M1430 260 L1470 260', 'M1400 520 L1400 548 M1386 534 L1414 534'], {color: 'var(--accent-2)', lineWidth: 6, parallel: true, at: wb.cue('speed') + 0.5, duration: 0.9});
  wb.write('lift-off', {x: 1400, y: 690, size: 110, font: 'script', color: 'var(--accent-0)', at: 'caption', speed: 1.3});
  yield* all(fadeTransition(0.6), wb.play());
});
