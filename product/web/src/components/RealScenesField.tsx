// "Realistic scenes from Google Flow": real footage mixed into the motion graphics, inside the chosen look. Clips spend
// Google Flow credits, and the video may be made with nobody watching, so the budget is approved here, up front: Claude
// books every clip inside it and can't spend past it.

import { Clapperboard } from "lucide-react";
import type { RealScenes } from "@syra-flow/shared";

const PRESETS = [50, 100, 200];

export function RealScenesField({ value, onChange, what = "this video" }: { value?: RealScenes; onChange: (v: RealScenes | undefined) => void; what?: string }) {
  const on = !!value;
  const clips = value ? Math.max(1, Math.floor(value.budget / 12)) : 0;
  return (
    <div className={`real-scenes${on ? " on" : ""}`}>
      <label className="rs-toggle">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? { budget: 100 } : undefined)} />
        <span>
          <span className="t">
            <Clapperboard aria-hidden /> Realistic scenes from Google Flow
          </span>
          <span className="d">Real footage for a few moments, mixed into the motion graphics and framed in your look. Uses your Google Flow credits.</span>
        </span>
      </label>
      {on && (
        <div className="rs-budget">
          <span className="k">Credits approved for {what}</span>
          <span className="rs-presets" role="radiogroup" aria-label="Credit budget">
            {PRESETS.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={value!.budget === n} onClick={() => onChange({ budget: n })}>
                {n}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={5000}
              value={value!.budget}
              onChange={(e) => onChange({ budget: Math.max(1, Math.min(5000, Math.round(Number(e.target.value) || 1))) })}
              aria-label="Credits approved"
            />
          </span>
          <span className="hint">
            About 7-15 credits a clip, so up to about {clips} realistic scene{clips === 1 ? "" : "s"}. The agent books every clip inside this budget and never spends past it; when it runs out, the rest stays motion graphics.
          </span>
        </div>
      )}
    </div>
  );
}
