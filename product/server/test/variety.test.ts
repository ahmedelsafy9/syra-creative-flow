// Variety with cohesion (creative-direction 2.0): what the app refuses in a scene plan, and what it lets through on
// purpose (the look's signature transition, a held still camera, a declared motif).

import { describe, expect, it } from "vitest";
import { varietyProblems, type VarietyScene } from "../src/director/variety.ts";

const s = (composition: string, camera: string, transition: string, extra: Partial<VarietyScene> = {}): VarietyScene => ({ composition, camera, transition, ...extra });
const concept = { motifs: [{ name: "Melting note", meaning: "value leaking", inStyle: "drips" }], styleGrammar: "Shadow Play's signature Shadow Swallow between acts; its standing components." };

describe("the scene plan's variety check", () => {
  it("passes a varied plan", () => {
    expect(varietyProblems([s("close detail", "still", "match cut"), s("wide stage", "pull-out", "wipe"), s("big number", "push-in", "shadow swallow"), s("split frame", "still", "end")], concept)).toEqual([]);
  });

  it("refuses neighbours with the same composition or camera move, case and spacing aside", () => {
    const p = varietyProblems([s("Wide Stage", "Pan", "cut"), s("wide  stage", "pan", "end")]);
    expect(p).toEqual([expect.stringMatching(/scenes 1 and 2 both use the composition/), expect.stringMatching(/scenes 1 and 2 both use the camera move "pan"/)]);
  });

  it("lets a still camera hold in neighbouring scenes", () => {
    expect(varietyProblems([s("close detail", "still", "cut"), s("wide stage", "Still", "end")])).toEqual([]);
  });

  it("refuses a composition that fills more than a third of the scenes", () => {
    const plan = [s("text card", "still", "a"), s("map", "pan", "b"), s("text card", "push-in", "c"), s("big number", "still", "d"), s("text card", "pull-out", "e"), s("split frame", "pan", "end")];
    expect(varietyProblems(plan)).toEqual([expect.stringMatching(/"text card" is used in 3 of 6 scenes \(at most 2\)/)]);
  });

  it("lets a metaphor return only as a declared motif", () => {
    const plan = [s("close detail", "still", "a", { metaphor: "ice block" }), s("wide stage", "pan", "b"), s("big number", "push-in", "end", { metaphor: "ice block" })];
    expect(varietyProblems(plan, concept)).toEqual([expect.stringMatching(/metaphor "ice block" appears in scenes 1, 3 without being one of the direction's motifs/)]);
    const asMotif = plan.map((x) => (x.metaphor ? { ...x, motif: "melting note" } : x));
    expect(varietyProblems(asMotif, concept)).toEqual([]);
    expect(varietyProblems([s("close detail", "still", "a", { motif: "a clock" }), s("wide stage", "pan", "end")], concept)).toEqual([expect.stringMatching(/motif "a clock" isn't one of the direction's motifs \(Melting note\)/)]);
  });

  it("lets the look's signature transition repeat when the direction names it, and nothing else", () => {
    const swallow = [s("close detail", "still", "Shadow Swallow"), s("wide stage", "pan", "shadow swallow"), s("big number", "push-in", "shadow swallow"), s("split frame", "still", "end")];
    expect(varietyProblems(swallow, concept)).toEqual([]);
    const fades = swallow.map((x, i) => (i < 3 ? { ...x, transition: "cross-fade" } : x));
    expect(varietyProblems(fades, concept)).toEqual([expect.stringMatching(/every scene change uses "cross-fade"/)]);
  });
});
