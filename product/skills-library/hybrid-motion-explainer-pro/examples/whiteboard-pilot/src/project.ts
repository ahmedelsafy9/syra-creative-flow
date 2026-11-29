import {makeProject} from '@motion-canvas/core';
import './fonts';
// One import per scene file, in playing order. Scene lengths come from src/storyboard.json.
// <scenes:imports>
import w1_fear from './scenes/w1_fear?scene';
import w2_question from './scenes/w2_question?scene';
import w3_source from './scenes/w3_source?scene';
import w4_examples from './scenes/w4_examples?scene';
import w5_climate from './scenes/w5_climate?scene';
import w6_bridge from './scenes/w6_bridge?scene';
// </scenes:imports>

// The editor plays this file as the sound track (mix.* wins over narration.*). The final render adds
// the audio with FFmpeg, see scripts/render-video.mjs in the motion-whiteboard skill.
const audio = Object.values(import.meta.glob('../audio/{mix,narration}.{wav,mp3,m4a}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>)[0];

export default makeProject({
  scenes: [w1_fear, w2_question, w3_source, w4_examples, w5_climate, w6_bridge],
  audio,
});
