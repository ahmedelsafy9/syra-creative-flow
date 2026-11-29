import {makeScene2D} from '@motion-canvas/2d';
import {Direction, all, slideTransition} from '@motion-canvas/core';
import plant from '../sketches/plant.svg?raw';
import sun from '../sketches/sun.svg?raw';
import {Whiteboard} from '../wb';

// C: the process diagram. The plant builds itself (layer reveal); the hand draws every input and output on its word.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'process'});
  wb.sketch(plant, {x: 740, y: 160, width: 440, at: 'plant', duration: 1.0, parallel: true});
  wb.sketch(sun, {x: 150, y: 70, width: 230, at: 'sun', duration: 0.45, ink: 'var(--accent-2)'});
  wb.arrow([390, 250], [835, 362], {bend: 30, at: 'light', duration: 0.32, color: 'var(--accent-2)'});
  wb.write('light', {x: 640, y: 248, size: 46, align: 'center', color: 'var(--accent-2)', duration: 0.4});
  wb.arrow([995, 690], [995, 445], {bend: 0, at: 'water', duration: 0.32, color: 'var(--accent-1)'});
  wb.equation('H_2O', {x: 1065, y: 585, size: 50, color: 'var(--accent-1)', duration: 0.4});
  wb.arrow([420, 480], [828, 398], {bend: -25, at: 'co2', duration: 0.32});
  wb.equation('CO_2', {x: 420, y: 545, size: 50, duration: 0.4});
  wb.arrow([902, 418], [948, 560], {bend: -30, at: 'sugar', duration: 0.3, color: 'var(--accent-2)'});
  wb.write('sugar', {x: 860, y: 600, size: 46, align: 'right', color: 'var(--accent-2)', duration: 0.42});
  wb.arrow([1088, 298], [1415, 205], {bend: -30, at: 'o2', duration: 0.25, color: 'var(--accent-0)'});
  wb.equation('O_2', {x: 1435, y: 222, size: 54, color: 'var(--accent-0)', duration: 0.26});
  yield* all(slideTransition(Direction.Right, 0.6), wb.play());
});
