/**
 * Render harness: the page scripts/render-video.mjs & friends open in a headless browser.
 * It drives Motion Canvas' own playback and renderer, so a video can be made without the editor UI.
 *
 *   render.html?mode=info                       timings + what the pen does in every scene
 *   render.html?mode=stills                     then call window.__wbApi.still(seconds) per frame
 *   render.html?mode=render&exporter=png|ffmpeg render the whole project through an exporter
 * Common: w, h, fps, scale, from, to (seconds).
 */
import {PlaybackManager, PlaybackState, PlaybackStatus, Renderer, SharedWebGLContext, Stage, Vector2} from '@motion-canvas/core';
// not re-exported from the package root in 3.17
import {ReadOnlyTimeEvents} from '@motion-canvas/core/lib/scenes/timeEvents';
import project from '../src/project?project';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.get(k) != null && q.get(k) !== '' ? Number(q.get(k)) : d);
const W = window as any;
const state: any = (W.__wb = {state: 'starting', frame: 0, total: 0, logs: [], error: null});
project.logger.onLogged.subscribe((p: any) => {
  if (p.level === 'error' || p.level === 'warn') state.logs.push({level: p.level, message: String(p.message), stack: p.stack});
});

const size = new Vector2(num('w', 1920), num('h', 1080));
const fps = num('fps', 30);
const scale = num('scale', 1);

async function makePlayback() {
  const playback = new PlaybackManager();
  const status = new PlaybackStatus(playback);
  const gl = new SharedWebGLContext(project.logger);
  const scenes = project.scenes.map(
    (d: any) =>
      new d.klass({...d, meta: d.meta.clone(), logger: project.logger, playback: status, size, resolutionScale: scale, timeEventsClass: ReadOnlyTimeEvents, sharedWebGLContext: gl, experimentalFeatures: project.experimentalFeatures}),
  );
  playback.setup(scenes);
  playback.fps = fps;
  playback.state = PlaybackState.Rendering;
  project.scenes.forEach((d: any, i: number) => {
    scenes[i].reload({config: d.onReplaced.current.config, size, resolutionScale: scale});
    scenes[i].meta.set(d.meta.get());
    scenes[i].variables.updateSignals(project.variables ?? {});
  });
  await playback.recalculate();
  await playback.reset();
  return {playback, scenes};
}

function info(playback: PlaybackManager, scenes: any[]) {
  return {
    name: project.name,
    fps,
    width: size.x,
    height: size.y,
    frames: playback.duration,
    duration: playback.duration / fps,
    audio: project.audio ?? null,
    scenes: scenes.map(s => ({name: s.name, firstFrame: s.firstFrame, lastFrame: s.lastFrame, start: s.firstFrame / fps, end: s.lastFrame / fps})),
    reports: W.__wbReports ?? {},
  };
}

async function main() {
  const mode = q.get('mode') ?? 'info';
  const {playback, scenes} = await makePlayback();
  state.info = info(playback, scenes);
  state.total = playback.duration;
  if (state.logs.some((l: any) => l.level === 'error')) throw new Error('a scene logged an error while it was being calculated');

  if (mode === 'stills') {
    const stage = new Stage();
    stage.configure({size, resolutionScale: scale, colorSpace: 'srgb', background: null});
    W.__wbApi = {
      async still(seconds: number, type = 'image/png', quality = 0.92) {
        const frame = Math.max(0, Math.min(playback.duration - 1, Math.round(seconds * fps)));
        await playback.seek(frame);
        await stage.render(playback.currentScene, playback.previousScene);
        return {frame, scene: playback.currentScene.name, data: stage.finalBuffer.toDataURL(type, quality)};
      },
    };
    state.state = 'done';
    return;
  }

  if (mode === 'render') {
    const renderer = new Renderer(project);
    const png = q.get('exporter') === 'png';
    const settings: any = {
      ...project.meta.getFullRenderingSettings(),
      name: q.get('name') ?? project.name,
      size,
      fps,
      resolutionScale: scale,
      colorSpace: 'srgb',
      background: null,
      range: [num('from', 0), q.get('to') ? Number(q.get('to')) : Infinity],
      exporter: png ? {name: '@motion-canvas/core/image-sequence', options: {fileType: 'image/png', quality: 100, groupByScene: false}} : {name: '@motion-canvas/ffmpeg', options: {fastStart: true, includeAudio: false}},
    };
    renderer.onFrameChanged.subscribe((f: number) => (state.frame = f));
    renderer.onFinished.subscribe((r: number) => (state.result = r));
    state.state = 'rendering';
    await renderer.render(settings);
    if (state.result !== 0) throw new Error(`Motion Canvas renderer finished with result ${state.result} (1 = error, 2 = aborted)`);
  }
  state.state = 'done';
}

main().catch(e => {
  state.error = String(e?.stack ?? e?.message ?? e);
  state.state = 'error';
});
