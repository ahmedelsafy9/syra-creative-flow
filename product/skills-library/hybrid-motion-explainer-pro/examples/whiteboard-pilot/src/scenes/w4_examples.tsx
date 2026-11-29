import {makeScene2D} from '@motion-canvas/2d';
import {studioScene} from '../studio';

export default makeScene2D(function* (view) {
  yield* studioScene(view, 'w4_examples');
});
