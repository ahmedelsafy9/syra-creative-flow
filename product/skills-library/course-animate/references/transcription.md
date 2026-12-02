# Transcription: faster-whisper large-v2, code-switched Arabic/English

## Why these settings

| setting | value | why |
|---|---|---|
| model | `large-v2` | the user's choice, and the same model CapRoughCut uses, so every step hears the speech the same way. v3 is often reported to hallucinate and translate more on code-switched audio |
| `language` | the course's (`course.json → language`), else auto | an English-only course passes `en` (an English prompt, no Arabic bias). Auto when the narrator may switch languages: Forcing `ar` makes Whisper write English terms in Arabic letters, and forcing `en` translates the Arabic |
| `multilingual` | True | re-detects language per 30 s window instead of once for the whole file |
| `initial_prompt` | a mixed AR/EN sentence + glossary | Whisper copies the prompt's style, so a mixed prompt keeps English terms in Latin script |
| `condition_on_previous_text` | False | stops the model locking into one language and repeating phrases |
| `task` | transcribe | never translate |
| `vad_filter` | on, 300 ms | skips silence, so no hallucinated text in pauses |
| `word_timestamps` | on | every graphic is cued to a word |
| `hallucination_silence_threshold` | 2.0 | drops invented text over long silences |

GPU: `device=auto` uses CUDA when CTranslate2 sees a GPU (float16), otherwise CPU int8. On CPU, large-v2 runs at roughly realtime to 3× realtime. Fine for a voiceover, slow for raw footage.

Use the same Python as CapRoughCut (its `.venv312`), set in `config.local.json → python`. It already has faster-whisper with CUDA.

## Output

- `transcript.json`: a flat list of `{i, text, start, end, prob, script, lang}`. `script` comes from the characters (`ar`, `en`, `mixed` like `الـdashboard`, `num`, `other`), so it's reliable even when Whisper's language guess isn't.
- `segments.json` / `transcript.txt`: sentences split at pauses (≥ 0.7 s), sentence ends, or 8 s. `[AR+EN]` marks mixed lines.
- `transcript.report.json`: the detected language, low-confidence words (prob < 0.45) and suspicious spans (repeated phrases, likely hallucination).

## Fixing the transcript

Edit `text` only. Never change `start`, `end` or `i`, because cues depend on them.

Common fixes:

- English term transliterated: `داشبورد` → `dashboard`, `بروديكت` → `product`, `كلاود` → `Claude`
- English term translated: `لوحة التحكم` when they clearly said "dashboard". Listen to that moment if you can (`ffmpeg -ss <t> -t 3 -i public/voiceover.wav clip.wav`), or ask the user.
- Brand spelling: use the glossary form
- Numbers: `اربعين في المية` can stay as spoken in the transcript. On screen you may show `40%`.

If more than ~5% of words are low confidence, or English terms keep coming out in Arabic script, re-run with more glossary terms. Only if that fails, try `--language ar` with a richer `--prompt` that contains the exact English terms. Compare both transcripts and keep the better one.

## Troubleshooting

- "faster-whisper is not installed" → run with the rough-cut venv Python, or `pip install faster-whisper`.
- CUDA errors (cuBLAS/cuDNN missing) → `--device cpu`, or install the CUDA 12 runtime libraries that CTranslate2 needs.
- Out of GPU memory → `--compute-type int8_float16`.
- Words drift late on long files → this is usually caused by VAD. Re-run and check the times with `find_words.py --at`.

## In a course

- `transcribe_all.py` transcribes every lesson's **raw voiceover** (`--raw`) one after another, before the course
  style exists, into `lessons/LNN/raw/`. Times there are the voiceover's own; `prepare.py` moves them onto the lesson's
  timeline (+ the intro's length). A lesson session never transcribes again unless its transcript is missing.
- Whisper's prompt is the course glossary plus the first ~600 characters of that lesson's script, so names and terms
  come out spelled as the script writes them.
- The script is the spelling, the voice is the timing: fix words in `transcript.json → text` from the script, never
  `start`/`end`; where the narrator said something else than the script, keep what they said.
- Only one Whisper runs at a time across a course (a GPU slot in `_course/locks/`); a second waits.
