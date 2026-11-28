import "@fontsource-variable/readex-pro";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { SourceContext } from "./data/hooks.ts";
import { createLiveSource } from "./data/liveSource.ts";
import { createSimulatedSource } from "./mock/simulatedSource.ts";

// The live Flow Server by default. The Phase 2 simulation stays available for design work: open /?simulation
const source = new URLSearchParams(location.search).has("simulation") ? createSimulatedSource() : createLiveSource();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SourceContext.Provider value={source}>
      <App />
    </SourceContext.Provider>
  </StrictMode>,
);
