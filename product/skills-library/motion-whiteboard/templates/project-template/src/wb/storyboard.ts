/**
 * The storyboard is the creative plan (src/storyboard.json): scenes on the narration's timeline and the
 * beats inside them. Scenes read their start, length and cue times from it, so planning and animation
 * code stay separate: move a beat in the JSON and the drawing moves with it.
 *
 * Times are seconds on the audio timeline. A beat can instead point at a spoken word:
 *   {"id": "desk", "word": 42}            -> starts as word 42 of audio/words.json is spoken
 *   {"id": "desk", "word": 42, "lead": 0.2}  -> 0.2 s before it
 */
export interface Beat {
  id: string;
  at?: number;
  word?: number;
  lead?: number;
  note?: string;
}
export interface StoryScene {
  id: string;
  start: number;
  end: number;
  title?: string;
  intent?: string;
  beats?: Beat[];
}
export interface Storyboard {
  version: number;
  title?: string;
  style?: string;
  hand?: string | false;
  canvas?: {width: number; height: number; fps: number};
  audio?: {narration?: string; duration?: number; tail?: number};
  scenes: StoryScene[];
}
export interface Word {
  i: number;
  text: string;
  start: number;
  end: number;
}

const boards = import.meta.glob('/src/storyboard.json', {eager: true, import: 'default'}) as Record<string, Storyboard>;
const wordFiles = import.meta.glob('/audio/words.json', {eager: true, import: 'default'}) as Record<string, Word[] | {words: Word[]}>;

export const storyboard: Storyboard | null = Object.values(boards)[0] ?? null;
const rawWords = Object.values(wordFiles)[0];
export const words: Word[] = rawWords ? (Array.isArray(rawWords) ? rawWords : rawWords.words) : [];

export function findScene(id: string): StoryScene {
  const scene = storyboard?.scenes.find(s => s.id === id);
  if (!scene) throw new Error(`whiteboard: no scene "${id}" in src/storyboard.json`);
  return scene;
}

/** Absolute time (seconds on the audio timeline) of a beat. */
export function beatTime(scene: StoryScene, id: string): number {
  const beat = scene.beats?.find(b => b.id === id);
  if (!beat) throw new Error(`whiteboard: scene "${scene.id}" has no beat "${id}" in src/storyboard.json`);
  if (beat.at != null) return beat.at - (beat.lead ?? 0);
  if (beat.word != null) {
    const w = words.find(x => x.i === beat.word) ?? words[beat.word];
    if (!w) throw new Error(`whiteboard: beat "${id}" points at word ${beat.word}, but audio/words.json has no such word`);
    return w.start - (beat.lead ?? 0);
  }
  throw new Error(`whiteboard: beat "${id}" needs "at" (seconds) or "word" (index)`);
}
