import {makeProject} from '@motion-canvas/core';
import './fonts';
// One import per scene file, in playing order. Scene lengths come from src/storyboard.json.
// <scenes:imports>
import s1_leaf from './scenes/s1_leaf?scene';
import s2_process from './scenes/s2_process?scene';
import s3_equation from './scenes/s3_equation?scene';
import s4_close from './scenes/s4_close?scene';
// </scenes:imports>

// The editor plays this file as the sound track (mix.* wins over narration.*). The final render adds
// the audio with FFmpeg, see scripts/render-video.mjs in the motion-whiteboard skill.
const audio = Object.values(import.meta.glob('../audio/{mix,narration}.{wav,mp3,m4a}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>)[0];

export default makeProject({
  scenes: [s1_leaf, s2_process, s3_equation, s4_close],
  audio,
});
