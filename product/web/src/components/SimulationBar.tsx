import { useSimulationSpeed, useSource } from "../data/hooks.ts";

/** Development only: speed and triggers for the simulated production. Never shown with the live source. */
export function SimulationBar({ productionId }: { productionId?: string }) {
  const sim = useSource().simulation;
  const speed = useSimulationSpeed();
  if (!sim) return null;
  return (
    <div className="simbar" role="region" aria-label="Simulation controls">
      <b>Simulation</b>
      {[1, 3, 10].map((s) => (
        <button key={s} type="button" aria-pressed={speed === s} onClick={() => sim.setSpeed(s)}>
          {s}×
        </button>
      ))}
      {productionId && (
        <>
          <button type="button" onClick={() => sim.trigger(productionId, "user_takes_over")} title="Works while a scene is being built">
            Take over in Studio
          </button>
          <button type="button" onClick={() => sim.trigger(productionId, "studio_closes")}>
            Close Studio
          </button>
        </>
      )}
    </div>
  );
}
