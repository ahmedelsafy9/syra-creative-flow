# SYRA: brand for the reel series

**SYRA: Human Signal Revealed.** The logo (`assets/closing.png`) ends every reel. The palette is black,
white and silver. Beyond the constants below, nothing about how a reel looks is fixed.

## Constants: identical in every reel (this is how viewers know it's the same author)

| constant | where it lives | notes |
|---|---|---|
| Palette: space black, starlight white, silver, muted grey | `brand.json → palette` | Only these, unless the user names a secondary colour for a reel (`reel.json → accent`) |
| Type: Montserrat (display), JetBrains Mono (labels, data), IBM Plex Sans Arabic (Arabic) | `brand.json → fonts` | No other faces |
| The house grade on every AI clip | `brand.json → grade`, applied by `ingest.py` | Footage from different prompts must look like one world |
| Light as the story's language | `reel.json → light` (0 dark … 1 bright) | Drives the grade and is available to motion graphics as `var(--light)` |
| The closing logo | `brand.json → closing.image`, built by `build_reel.py` | Every reel ends held on `assets/closing.png` (orb + SYRA + Human Signal REVEALED), alone: no lines, no sound. Only the way into it varies |
| The sound signature | `brand.json → signature` | **Off** until the company approves a sound mark (`enabled: false`) |
| Caption style, when captions are used | `brand.json → caption` | Where and whether captions appear is decided per moment |

## Variables: different in every reel

Everything else: what the AI inserts show (people only where a moment needs them), what the motion
graphics are and how they move, how the reel is paced, where the pauses fall, the sound bed's mood. Nothing outside the constants
should look like a previous reel. `build_reel.py` warns when a motion-graphics idea repeats an earlier
one.


## Rules

- Inside the body of a reel, the logo, the name SYRA and the product (assistant / coach) appear only when
  the reel allows it (`reel.json → show_brand`); problem reels often must not. The closing logo always ends the reel.
- Light means meaning for the AI footage: the house grade is darker and greyer for a problem, more open for an answer (`reel.json → light`).
