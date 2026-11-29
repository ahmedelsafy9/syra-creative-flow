# Directing a reel

This file has no list of shots or effects, on purpose. Anything named here would turn up in every reel.
It gives the questions a director asks and the limits that hold. The answers come from each reel's
voiceover.

## The truth and the guesses

- **The voiceover is the reel.** Everything said stays, in its order and in its voice. Nothing that
  isn't said may contradict it.
- **The script is a colleague's sketch.** Its visuals, cameras, scene timings and on-screen text were
  written before anyone heard the voice, and often by a model. Keep what serves the line, and replace
  what doesn't.
- Script **constraints** ("do not show X", "end on the problem") are binding. Write them into
  `reel.json → constraints`.

## Time

- **The first second decides the scroll.** The voice should start within about half a second, and the
  first frame should already mean something.
- **Re-time the voice for meaning.** Give a line that has to land a beat of silence after it. Tighten a
  list so it moves. Give the turn before a question room to breathe. Remove dead air the generator left.
  The script's durations don't bind you.
- A beat on screen longer than about 8 s needs something to change inside it, or it goes stale.
- Total length follows the voice and the pauses. Reels live roughly between 20 and 60 seconds.

## AI insert or motion graphics

Ask of every line: **what is its subject, and what can only this medium show?**

- **A generated insert** shows what only a camera can: a real place, an object, weather, light, a physical
  moment, and above all people: a face, a body, hands, someone's inner state. People are usually the heart
  of it; some shots are stronger without anyone. Decide from the line.
- **Motion graphics** show what must be exact or has no body: interfaces, words, numbers, a comparison, a
  system, the structure of an idea. Generated video renders text, screens and logos as plausible
  garbage, so anything that must be read is motion graphics.
- **Both:** a generated shot can carry the scene while any screen in it stays unreadable (turned
  away, blurred, a glow). The interface itself, when it matters, is a motion-graphics beat of its own, or
  an overlay card designed for that footage.
- Aim for about **60% AI inserts and 40% motion graphics** (`config.json → ai_share`, 50–70%). Choose each
  beat by its line, then check the balance. The builder warns when the reel drifts outside the range.
- An AI beat must fit inside one generated clip after its settle-in (`length` ≥ 0.5 s + the beat). A
  longer moment becomes two shots, a different beat split, or a motion-graphics beat.
- A generated clip is one continuous shot. If the script asks for cuts inside a moment, either make it
  several beats or find one shot that holds the whole moment.

## People in shots

- **People are central, but not in every shot.** Our reels are about people, so most AI shots usually show
  someone (a face, hands, a body in a place). Mix in shots of places, objects and details where the line
  is about those. A reel with no people at all is a mistake; so is the same framing of a person every time.
- **Each AI shot stands on its own by default.** A reel doesn't carry one character through every scene: free
  shots are simpler to make, look better, and let each moment show exactly what it needs. When a shot does
  show someone, describe them in that shot's own prompt.
- **A recurring person is the exception.** Use `cast` only when the story itself depends on seeing the same
  person again (a before and after of one learner, one person's journey). Then define them once and repeat
  the description word for word in those shots only.
- When people appear, they never speak on camera. The voiceover is the only voice, so lips stay closed.
- Cast for the story and the audience, and vary people across reels.

## Words on screen

- **A muted viewer must still follow the reel.** Every line should reach the eye somehow: captions,
  motion-graphics text, or an image that says it completely. Decide per moment which.
- Captions use the brand's fixed style. Use them where the words aren't already on screen and the
  footage has room for them, and leave them off where they would repeat or crowd the image.
- On-screen text suggested by the script is a suggestion. Short and exact beats long and complete.
- Card text stays inside the safe area (`config.json → safe`). The platform covers the top, the bottom and
  the right edge. `qa_reel.py` checks it.

## Light, and the series

- `light` is where this reel sits in the story: problems live darker and greyer, answers open up. It
  drives the grade on every AI clip, and cards can read it as `var(--light)`.
- The brand constants (palette, type, grade, the closing logo, caption style) make every reel
  recognisable. Everything else must be new. Before designing a beat, ask what is particular about
  *this* line: its words, its rhythm, its subject, the one word the voice leans on. The idea usually
  comes from there.
- When `build_reel.py` warns that an idea repeats an earlier reel, design a different idea for that
  moment. Don't reword the treatment.

## The closing

Every reel ends on the brand's logo (`brand/<brand>/assets/closing.png`), alone: no closing lines, no
sound mark. The final frame is fixed. How the reel arrives at it is yours, chosen for the last line's
mood and rhythm (`closing.transition`), and never the same by habit. A problem reel says its last line,
then the logo lands.
