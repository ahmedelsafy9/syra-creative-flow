import {defineConfig} from 'vite';
import motionCanvasModule from '@motion-canvas/vite-plugin';
import ffmpegModule from '@motion-canvas/ffmpeg';

// Both packages are CommonJS; depending on how Vite loads this config the
// default export is either the function or a namespace wrapping it.
const interop = <T,>(m: T): T => ((m as any).default ?? m) as T;
const motionCanvas = interop(motionCanvasModule);
const ffmpeg = interop(ffmpegModule);

export default defineConfig({
  plugins: [motionCanvas({project: './src/project.ts'}), ffmpeg()],
});
