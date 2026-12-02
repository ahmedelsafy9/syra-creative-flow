# Categories and subcategories: the course's two palettes

Courses sit in a hierarchy, and each level gives its colours:

```
category          primary palette: the hero colours and the frame (background, surfaces, text, accents)
└─ subcategory    secondary palette: support colours (diagrams, charts, icons, highlights, secondary cards)
   └─ course      uses both: course.json -> category, subcategory
```

Every course of a category shares its primary palette, so the category is recognisable; every course of a
subcategory also shares its secondary palette, so sibling courses read as a family inside it. The user gives each
palette at the start of the first course that needs it; the course session saves it here and every later course reuses
it.

```
categories/<category>/palette.json                   primary
categories/<category>/<subcategory>/palette.json     secondary
```

## Primary (`categories/<category>/palette.json`)

```json
{
  "name": "Soft Skills",
  "colors": {
    "bg": "#0E1726",
    "surface": "#16233A",
    "text": "#F4F1EA",
    "muted": "#9AA7BD",
    "stroke": "#2A3A55",
    "on_accent": "#0E1726",
    "accent": ["#F2B84B", "#5CC8C2", "#E8735A", "#9C8CF0"]
  },
  "notes": "what the user said about it: which colour is the hero, what to avoid",
  "source": "how the user gave it (pasted hex codes, a brand file, a link), and the date"
}
```

## Secondary (`categories/<category>/<subcategory>/palette.json`)

```json
{
  "name": "Presentation Skills",
  "colors": {
    "support": ["#7FB3FF", "#B9E4C9", "#FFD6A5", "#C3B6F2"],
    "support_surface": "#1C2C48"
  },
  "notes": "what the user said about it",
  "source": "how the user gave it, and the date"
}
```

- `support`: 2–6 colours, in the order the user gave them. They become `--support-0`, `--support-1`… (exactly as
  many as given).
- `support_surface` (optional): a fill for secondary cards and panels (`--support-surface`).

## How the two are used on screen

- **Primary is the hero and the frame:** the background, the intro, the outro, the overlay, titles, the one thing
  each scene is about (`--accent-0` first). The category is recognised from it.
- **Secondary supports:** the parts of a diagram or chart, the steps of a process, icons, the marker behind a key
  word, the fill of a supporting card, the second side of a comparison. Never the frame, never the hero of a scene,
  never body text unless its contrast on the ground is ≥ 4.5 (the build prints `support_N_on_bg`).
- A scene leans on one primary accent plus whatever support colours it needs: it should never look like the
  subcategory's colours took over the category's.
- `style.md → Colour` spells out, for this course, which support colour plays which role (for example: steps in
  `--support-0`, wrong/right in `--support-2`/`--support-1`, icons in `--support-3`), so every lesson uses them the
  same way.

## Rules for both

- Copy the user's hex values **exactly**. Map them to the roles above (`references/design-system.md` → mapping rules);
  when the user gave only a few colours, derive nothing new without saying so: show the mapping at the frame
  checkpoint and let them correct it.
- Slugs: lowercase, hyphens (`soft-skills/presentation-skills`). `course.json -> category, subcategory` name them.
- `python <SKILL>/scripts/course.py palette <course>` merges the two into the `colors` block of the course style's
  `tokens.json`.
- A changed palette applies to courses started after the change. Courses already made keep theirs (each course style
  has its own copy in `tokens.json`).
