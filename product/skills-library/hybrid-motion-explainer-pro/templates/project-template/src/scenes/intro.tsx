import {makeScene2D} from '@motion-canvas/2d';
import {Whiteboard} from '../wb';

// A placeholder scene: replace it. Times here are seconds from the start of the scene because this
// scene has no entry in src/storyboard.json; see templates/scene-template in the skill for the
// storyboard-driven form.
export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {duration: 6});
  const title = wb.write('Hello, whiteboard', {x: 960, y: 480, size: 150, align: 'center', at: 0.8});
  wb.underline(title, {double: true});
  wb.arrow([700, 760], [1180, 700], {bend: 40, color: 'var(--accent-1)'});
  yield* wb.play();
});
