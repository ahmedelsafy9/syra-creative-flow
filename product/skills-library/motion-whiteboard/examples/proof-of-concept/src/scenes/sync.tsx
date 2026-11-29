import {makeScene2D} from '@motion-canvas/2d';
import {Direction, all, slideTransition} from '@motion-canvas/core';
import {Whiteboard} from '../wb';

// Scene 6: sync. The beats of this scene point at spoken words (audio/words.json), so each numeral
// starts on "One", "Two", "Three". The wavy line is generated: it is the voice, drawn.
function wave(x0: number, x1: number, y: number) {
  let d = `M${x0} ${y}`;
  let i = 0;
  for (let x = x0 + 14; x <= x1; x += 14, i++) {
    const u = (x - x0) / (x1 - x0);
    // three bursts of speech, one under each numeral
    const burst = Math.exp(-Math.pow((u - 0.178) / 0.06, 2)) + Math.exp(-Math.pow((u - 0.5) / 0.06, 2)) + Math.exp(-Math.pow((u - 0.822) / 0.06, 2));
    const amp = (5 + 58 * burst) * (0.7 + 0.3 * Math.sin(i * 1.7));
    d += ` L${x} ${(y + (i % 2 ? amp : -amp)).toFixed(1)}`;
  }
  return d;
}

export default makeScene2D(function* (view) {
  const wb = new Whiteboard(view, {scene: 'sync'});
  const cols = [490, 960, 1430];
  const names = ['one', 'two', 'three'];
  const captions = ['say it', 'time it', 'draw it'];
  const colors = ['var(--accent-0)', 'var(--accent-3)', 'var(--accent-1)'];
  names.forEach((name, i) => {
    const digit = wb.write(String(i + 1), {x: cols[i], y: 350, size: 200, font: 'print', align: 'center', color: colors[i], at: name, lineWidth: 12});
    wb.ring(digit, {color: 'var(--text)', pad: 36, round: true, speed: 1.8});
    wb.write(captions[i], {x: cols[i], y: 590, size: 96, font: 'hand', align: 'center', speed: 1.5});
  });
  wb.draw(wave(230, 1690, 770), {at: 'wave', color: 'var(--accent-3)', lineWidth: 6, wobble: 0, duration: 0.9});
  wb.draw(cols.map(x => `M${x} 630 L${x} 715`), {at: 'ticks', color: 'var(--accent-0)', lineWidth: 6, dash: [2, 14]});
  wb.write('voice', {x: 560, y: 975, size: 124, font: 'script', at: 'voice', speed: 1.3});
  wb.arrow([840, 938], [1060, 938], {bend: 24, at: 'becomes', color: 'var(--accent-0)', lineWidth: 7});
  const drawing = wb.write('drawing', {x: 1110, y: 975, size: 124, font: 'script', at: 'drawing', speed: 1.6});
  wb.highlight(drawing, {color: 'var(--accent-2)', lineWidth: 96});
  yield* all(slideTransition(Direction.Right, 0.7), wb.play());
});
