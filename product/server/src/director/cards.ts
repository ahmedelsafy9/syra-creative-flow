// The task card Claude receives from flow_next: the goal, how to do it (with the exact tools of the MCP servers the
// person has connected), the skills to follow, and the output flow_submit expects. Kept precise and short: Claude
// already knows how to use tools; the card says which, in what order, and what "done" means here.

import { join } from "node:path";
import type { Production, Task, TaskKind } from "@syra-flow/shared";

export interface CardContext {
  p: Production;
  t: Task;
  inboxDir: string;
  assetsDir: string;
  voiceRoute: "fish" | "ai-studio" | "own";
}

const STUDIO_RULES = `SYRA Studio rules (its MCP server "syra-studio"): pass projectId on every call; every change happens between begin_task("<short label>") and end_task() (call end_task also when something fails); group related edits with begin_group/end_group; never retry an edit blindly; if a tool answers interrupted_by_user, the person took over: stop, call get_project, and tell flow_fail the step needs review.`;

const VOICE_HOW: Record<CardContext["voiceRoute"], string> = {
  fish: `Fish Audio connector: search_voices(language "ar", or query words such as "egyptian", "مصري"); prefer voices with many uses whose language is Arabic and that sound Egyptian. text_to_speech(text, voice_id, model "s2.1-pro" or "drama-3" for expressive delivery) returns an audio URL; long texts return status=running with a task_id: collect it with get_speech. Never call text_to_speech twice for the same text after a timeout: find it with list_speech_history. Use dry_run=true first for a free quote when the text is long.`,
  "ai-studio": `Google AI Studio in the browser (your agent's browser tools): open aistudio.google.com → Generate speech, pick a voice, give the style line and the text, run, download the WAV. The person must be signed in themselves; never sign in for them. The file lands in Downloads: register it with flow_add_asset(path).`,
  own: `The person's own recording: ask them (flow_ask, kind choice) to drop the voice-over file into the production's inbox folder, then flow_wait; register it with flow_add_asset(path).`,
};

/**
 * Realistic scenes (Google Flow clips mixed into the motion graphics), when the person turned them on with a credit
 * budget. Footage is an add-on inside the chosen design, never the whole look (owner's rule).
 */
function realScenes(p: Production): { budget: number; left: number; clips: number } | undefined {
  const budget = p.input.realScenes?.budget;
  if (!budget) return undefined;
  const left = Math.max(0, budget - (p.flowCredits?.spent ?? 0));
  return { budget, left, clips: Math.max(1, Math.floor(budget / 12)) };
}

const FOOTAGE_RULE = `Footage is an add-on inside the chosen look, never the look itself: each clip sits in a frame, shape or window of the design, graded toward its palette, with the look's type and motion graphics over it, and its own sound muted. Every other scene is motion graphics in the look.`;

/** How a clip is paid for: priced by a dry run, booked inside the budget, then generated with that exact request. */
const CLIP_STEPS = `For each clip: flow_generate_video(the request, auto_confirm false) gives its price (credit_estimate) and an approval_token; then flow_spend(credits = credit_estimate, what = "scene N: <shot>") books it inside the person's budget; only if it is booked, flow_generate_video(the same request, auto_confirm true, approval_token). If flow_spend refuses, make no more clips: those scenes become motion graphics (say so with flow_report). Never spend Flow credits any other way.`;

/** The title of the voice-over the person uploaded on the start screen (tracker.prepare). */
export const OWN_RECORDING = "Your recording";

/** The voice-over the person uploaded with the production, if any: it is the narration, used as it is. */
export function ownRecording(p: Production) {
  return p.assets.find((a) => a.kind === "voice" && a.source === "You" && a.title === OWN_RECORDING);
}

/** A line that names the person's uploaded recording for a card, with its file path. */
function ownLine(c: CardContext): string | undefined {
  const rec = ownRecording(c.p);
  if (!rec) return undefined;
  return `The person uploaded their own voice-over with the production: asset ${rec.id} "${rec.title}", file ${join(c.assetsDir, rec.file ?? "")}${rec.durationSec ? `, ${Math.round(rec.durationSec)} s` : ""}. It is the narration, as it is: never ask for it, never record another voice, and never change its words or timing.`;
}

const HOW: Record<TaskKind, (c: CardContext) => string> = {
  analyze_script: (c) => `Read the script in the brief twice.${c.p.input.directionPrompt ? " Read the person's direction (brief.directionPrompt) as carefully: the plan, the length, the pace and the skills you pick serve it." : ""} Follow the script-analysis skill (included below) and the egyptian-arabic-explainer skill when the script is Arabic (flow_skill). Report progress with flow_report in plain sentences. Then flow_submit the analysis AND the production plan: every task after this one, from the kinds listed in script-analysis, with ids, dependencies and the skill ids each task should start with. Plan one build_scene per expected scene (number them with "scene"); the plan is adjusted to the real scene count after plan_scenes. Always include preview_gate before render.${realScenes(c.p) ? ` Realistic scenes are on (${realScenes(c.p)!.budget} Google Flow credits approved): include one image task titled "Realistic scenes from Google Flow" after plan_scenes and before the build_scene tasks.` : ""}`,

  creative_direction: (c) => `Invent and direct the video's creative concept, inside ONE look from SYRA Studio's style library (creative-direction skill below: work its nine stages in order and read each reference file with flow_skill(id "creative-direction", path "references/…") when its stage starts).${c.p.input.directionPrompt ? ` Start from the person's own direction (brief.directionPrompt): "${c.p.input.directionPrompt.replace(/\s+/g, " ").slice(0, 600)}". The concept, look, tone, pacing and voice must match it; in the direction check, say in one line how your choice follows it.` : ""}
1. Concept: script intelligence, at least five candidate concepts through different lenses, critique, and the chosen concept (stages 1–3). Report the idea in one plain sentence with flow_report.
2. Look: syra-studio list_styles(query) with 2–3 queries from the script's world and the concept's world (Arabic search words work), then get_style(id) for 2–3 candidates and read their DESIGN.md as a grammar. Pick the one that best carries the concept; the style is authoritative (adapt the concept to it, never the reverse). To show it, call flow_capture_style(styleId) — it registers the look's thumbnail and returns its asset id. Then the visual world, the film's shape and one intention per beat, and the critique until it passes (stages 5–8).
3. Voice (route "${c.voiceRoute}"): ${ownLine(c) ? `${ownLine(c)} There is no voice to choose or audition: in the direction, the voice is the person's own recording.` : `${VOICE_HOW[c.voiceRoute]} Audition 1–2 candidates with the script's first sentence; register each sample with flow_add_asset(kind "voice", title "<voice name>: sample", url or path).`}
4. ${c.p.input.approvals === "guided" ? `Show the person: flow_ask(kind "direction", question "Is this the right direction?", why = "Idea: <the concept in one line>. Opening: <the hook in one line>.", options continue / look / voice, assetIds [thumbnail, sample]) and flow_wait. If they want a change, change it and ask again.` : "Autopilot: decide yourself and record it with flow_decide."}
5. flow_decide for the concept (with the runners-up you rejected), the look and the voice, then flow_submit, with the whole concept (idea, interpretation, journey, motifs, styleGrammar, camera, motion, hook, peaks, payoff, variety, one beat intention per beat, rejected, production): it is what every scene is planned and built from.`,

  voice: (c) =>
    ownLine(c)
      ? `${ownLine(c)} Register it as the narration: flow_add_asset(kind "voice", title "Narration", path = that file). Listen-check what you can (its length against the script's estimate; if it clearly reads a different script, say so with flow_report). flow_submit its assetId and duration; the next step plays it to the person.`
      : `Record the whole narration (analysis.narration in the brief, exactly those words) with the chosen voice (direction.voice). ${VOICE_HOW[(c.p.direction?.voice as { route?: CardContext["voiceRoute"] })?.route ?? c.voiceRoute]} Split very long texts at idea boundaries only if the service requires it, then register every part. Register the narration with flow_add_asset(kind "voice", title "Narration"). Listen-check what you can (length vs the estimate). flow_submit its assetId and duration; the next step plays it to the person.`,

  voice_review: () => `The person listens to the whole narration before anything is built on it. Ask in the app: flow_ask(kind "voice", question "Listen to the narration", why "Everything is timed to this voice, so this is the moment to change it", options continue "Sounds good, continue" (recommended) / redo "Record it again", assetIds [the newest "Narration" asset]). Tell them in the chat too, then flow_wait. If they choose redo, their note says what to change (voice, speed, pronunciation, a word, the feeling): record the whole narration again with the change (same tools as the voice step), register it with flow_add_asset(kind "voice", title "Narration"), and ask again with the new asset. flow_submit approved: true with the approved narration's assetId and duration once they say continue.`,

  studio_setup: (c) => `Create the production's project in SYRA Studio. ${STUDIO_RULES}
1. syra-studio get_style_picks: if picks from an earlier session are there, tell the person with flow_report (they get attached to the new project's look).
2. create_project(title "${c.p.title.replace(/"/g, "'")} ${c.p.id.slice(-4)}", format "${{ "16:9": "landscape", "9:16": "vertical", "1:1": "square" }[c.p.input.aspect]}", fps 30). Note projectId and dir.
3. begin_task("Bringing in the narration"), import_media([the narration's full path from the brief's assets]), end_task().
4. flow_submit projectId, projectDir and the narration's path in the project.`,

  transcribe_voice: () => `Time every word of the narration in SYRA Studio: syra-studio transcribe(projectId, mediaId = the narration's path in the project). If it starts a job, follow job_status(id) every 10–30 s (report progress with flow_report now and then). Then get_transcript(projectId, mediaId). Save the words for later with flow_add_asset(kind "data", title "Word timing", text = the transcript JSON). flow_submit the word count and the asset id.`,

  plan_scenes: (c) => `Split the narration into ${c.p.direction?.sceneCount ?? "the planned number of"} scenes (explainer-video skill), each starting on the word that introduces it, using the word timing (its asset path is in the brief). ${c.p.direction?.concept ? "Plan from the direction's concept (brief.direction.concept): each scene carries one of its beat intentions (merge or split beats to fit the words), its motifs return where the concept says, the hook opens and the payoff closes. " : ""}For each scene: the words it covers, start/end seconds from the timing, the one visual idea (from its beat's image), the key on-screen words, the motion that carries the meaning, whether it is pure motion graphics (default), needs a still image, or a clip, its purpose (what the viewer understands or feels), and its variety tags: composition, camera move and transition in a few words, plus the metaphor and the direction's motif it carries, if any. The plan is refused if neighbouring scenes share a composition or a camera move, if one composition fills more than a third of the scenes, or if a metaphor returns without being one of the direction's motifs; repeating the look's signature transition is fine when the direction names it. ${realScenes(c.p) ? `Realistic scenes are on: ${realScenes(c.p)!.budget} Google Flow credits are approved, about 7-15 per clip, so mark at most ${realScenes(c.p)!.clips} scene(s), and never more than a third of them, as "clip", each with a one-line shot (who or what, the action, the place, the camera). Choose the moments where real footage says more than graphics can: a real place, a person doing something, a texture. ${FOOTAGE_RULE}` : "Realistic scenes are off: no clips; every scene is motion graphics (a still only when the person's references call for one)."} flow_submit the scenes; the plan then gets one build task per scene.`,

  image: (c) => `Make the stills the scenes ask for in Google Flow (google-flow MCP): flow_status first; if signed out or no project open, ask the person to fix it in Flow's own Chrome window (never sign in yourself). flow_generate_image(prompt, project_url, output_dir "${c.inboxDir}", ratio "${c.p.input.aspect}", auto_confirm true for stills). ${realScenes(c.p) ? `Make a clip for every scene marked "clip" (Omni Flash, ${c.p.input.aspect}, about 6-8 s, no speech in the shot). ${CLIP_STEPS} ${realScenes(c.p)!.left} of ${realScenes(c.p)!.budget} credits are left now.` : `Clips (flow_generate_video) spend credits: ask first with flow_ask(kind "spend") showing the amount, and never spend more than approved.`} Look at every result before using it: a clip with a wrong action, garbled text, broken hands or a person speaking is not used (that scene becomes motion graphics). Register each with flow_add_asset(path) and bring it into the project with syra-studio import_media. flow_submit the asset ids and their project paths.`,

  build_scene: (c) => `Build scene ${c.t.sceneId?.replace("sc-", "") ?? "?"} in SYRA Studio, following the hyperframes-motion-design skill (included below). ${STUDIO_RULES}
1. Read the scene in the brief (words, timing, visual idea, on-screen words, motion, purpose, composition, camera, transition, and its metaphor or motif) and the direction: its look (and its DESIGN.md via get_style if you need it again)${c.p.direction?.concept ? ", its concept (the idea, the motifs and how each is drawn in this look, the camera and motion language) and this scene's beat intention. Build the scene's purpose and feeling, keep its composition and camera move (the plan was checked for variety), and hand over to the next scene with its transition" : ""}.${realScenes(c.p) ? ` If this scene has a clip (its asset is in the brief), design the scene around it: ${FOOTAGE_RULE}` : ""}
2. begin_task("Building scene N"); create_composition(name "scene-N", width/height of the project, duration = scene length) if it doesn't exist; write_file(path, content, label) with the scene's HTML/CSS/GSAP; add_clip(src, start = scene start, track 1) so it plays under the narration; end_group/end_task. Read write_file's lint and fix every error.
3. Look at it: flow_capture_frame(sceneIndex, time in the middle of the scene) — it renders a frame through Studio and shows it in the app — and judge it against the skill's self-review. Redesign anything that fails before submitting.
4. flow_submit sceneIndex, the composition path and a one-line summary.`,

  assemble: () => `Make the sound and timing whole in SYRA Studio. ${STUDIO_RULES} Set the root composition's length to the narration (index.html data-duration) if it isn't already; check every scene sits on its words (get_project); add a soft music bed from list_sounds/add_sound if it suits the direction, duck_music under the narration, and set levels with get_mix (measure: true) aiming near −14 LUFS with peaks below −1 dB. flow_submit a one-line summary.`,

  review: (c) => `Check the whole video as a viewer would (quality-control skill below): syra-studio lint (fix every error through the tools), contact_sheet with one time per scene, get_mix(measure: true). Look at every frame: text inside the safe area, readable on a phone, Arabic right-to-left and unbroken, one focal point, the look kept, nothing the narration doesn't support.${c.p.direction?.concept ? " Against the direction's concept: the hook raises its question, the motifs return as planned and changed, no two neighbouring scenes look alike, the peaks land, the payoff answers the hook." : ""} Fix what you can (each fix as its own Studio task) and record it as fixed. flow_submit passed + findings.`,

  preview_gate: () => `The person watches the video in SYRA Studio before anything is final. First end any Studio task. Then flow_ask(kind "preview", question "Have a look in SYRA Studio before the final render", options render "Looks good, render it" (recommended) / change "Change something", why "Rendering takes a few minutes; anything you change now costs nothing"), tell them in the chat where to look (times of the key moments), and flow_wait. If they ask for changes, make them in Studio (each request its own task), then ask again. flow_submit approved: true once they say render.`,

  render: () => `Render the final video in SYRA Studio: syra-studio render(projectId, preset "high"). If it returns lint errors, fix them and render again. Follow job_status(id) every 10–30 s, reporting progress with flow_report. When complete, the answer's file.path is relative to the project folder: register the MP4 with flow_add_asset(kind "video", title "Final video", path = full path). flow_submit its asset id, its duration and the full path.`,
};

export interface CardSkill {
  id: string;
  title: string;
  body: string;
  /** Added by the person and its folder holds more than SKILL.md: the skill may point to its scripts or assets. */
  dir?: string;
}

export function taskCard(c: CardContext, skills: CardSkill[]): string {
  return [
    `## Task: ${c.t.title}  (id ${c.t.id}, kind ${c.t.kind})`,
    `Why: ${c.t.why}`,
    "",
    HOW[c.t.kind](c),
    "",
    `Files: put anything you generate or download for this production in ${c.inboxDir} (then flow_add_asset). Registered files live in ${c.assetsDir}.`,
    ...skills.map((s) => `\n## Skill: ${s.title}  (id ${s.id})\n${s.dir ? `Its folder, with any files it mentions: ${s.dir}\n\n` : ""}${s.body}`),
  ].join("\n");
}

/** The production brief: everything known so far, compact. */
export function brief(p: Production, assetsDir: string, skills: { id: string; title: string; whole: boolean }[] = []): Record<string, unknown> {
  return {
    productionId: p.id,
    title: p.title,
    script: p.input.script,
    format: p.input.aspect,
    checkWithPerson: p.input.approvals === "guided" ? "guided: ask at the key moments (direction check, preview)" : "autopilot: decide yourself; still ask before spending credits and before the final render",
    ...(p.input.style ? { requestedLook: p.input.style } : {}),
    ...(p.input.voice ? { requestedVoice: p.input.voice } : {}),
    ...(p.input.directionPrompt
      ? { directionPrompt: { text: p.input.directionPrompt, rule: "The person's own direction for this video. It comes before your own taste and before a skill's defaults: plan, choose the look and voice, write and build every scene to match it. If something in it can't be done, say so with flow_report and do the closest thing." } }
      : {}),
    ...(p.input.instructions ? { personNotes: p.input.instructions } : {}),
    ...(p.input.realScenes
      ? { realisticScenes: { creditsApproved: p.input.realScenes.budget, creditsBooked: p.flowCredits?.spent ?? 0, rule: "Google Flow clips mixed into the motion graphics, paid only through flow_spend, never past the approved credits." } }
      : {}),
    ...(skills.length
      ? {
          skills: {
            chosen: skills.map((s) => `${s.id}: ${s.title}${s.whole ? " (whole video)" : ""}`),
            rule: "The person chose these skills for this production; follow them. Task cards include the ones each task needs. Skills marked whole video apply to everything: if you haven't read them in this chat, read them with flow_skill before your next step.",
          },
        }
      : {}),
    ...(p.analysis ? { analysis: p.analysis } : {}),
    ...(p.direction ? { direction: p.direction } : {}),
    ...(p.scenes.length ? { scenes: p.scenes } : {}),
    ...(p.studio.projectId ? { studio: { projectId: p.studio.projectId, projectDir: p.studio.projectDir, media: p.studio.media, transcriptAssetId: p.studio.transcriptAssetId } } : {}),
    assets: p.assets.filter((a) => a.file).map((a) => ({ id: a.id, kind: a.kind, title: a.title, path: `${assetsDir}\\${a.file}`, ...(a.durationSec ? { durationSec: a.durationSec } : {}), ...(a.sceneId ? { sceneId: a.sceneId } : {}) })),
    ...(p.decisions.length ? { decisions: p.decisions.map((d) => `${d.topic}: ${d.choice} (${d.reason})`) } : {}),
    plan: p.plan?.tasks.map((t) => `${t.id} [${t.status}] ${t.kind}: ${t.title}`),
  };
}
