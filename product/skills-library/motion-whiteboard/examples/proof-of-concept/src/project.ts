import {makeProject} from '@motion-canvas/core';
import './fonts';
import idea from './scenes/idea?scene';
import path from './scenes/path?scene';
import office from './scenes/office?scene';
import words from './scenes/words?scene';
import change from './scenes/change?scene';
import sync from './scenes/sync?scene';

// The editor plays this file as the sound track (mix.* wins over narration.*). The final render adds
// the audio with FFmpeg, see scripts/render-video.mjs.
const audio = Object.values(import.meta.glob('../audio/{mix,narration}.{wav,mp3,m4a}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>)[0];

export default makeProject({
  scenes: [idea, path, office, words, change, sync],
  audio,
});
