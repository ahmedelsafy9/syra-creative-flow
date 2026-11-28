import { useState } from "react";
import { ArrowLeft, ListChecks, Pause, Play, Square } from "lucide-react";
import type { Command } from "@syra-flow/shared";
import { BriefPanel } from "../components/BriefPanel.tsx";
import { DetailsPanel } from "../components/DetailsPanel.tsx";
import { DirectorPanel } from "../components/DirectorPanel.tsx";
import { NeedsYou } from "../components/NeedsYou.tsx";
import { StageList } from "../components/StageList.tsx";
import { VideoPanel } from "../components/VideoPanel.tsx";
import { Dialog, StatusPill, useToast } from "../components/bits.tsx";
import { useProduction, useSource, useTick } from "../data/hooks.ts";

export function ProductionScreen({ id }: { id: string }) {
  const { production: p, channel, phase } = useProduction(id);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [toast, notify] = useToast();
  const source = useSource();
  useTick(p?.status === "running");

  if (phase === "loading" && !p) {
    return (
      <main className="start">
        <p className="lede">Opening the production…</p>
      </main>
    );
  }
  if (!p || !channel) {
    return (
      <main className="start">
        <h1>This production isn't here</h1>
        <p className="lede">{source.kind === "simulation" ? "It may have been made in another session of the simulation, which keeps nothing after a reload." : "There is no production with this address on this PC."}</p>
        <a className="btn primary" href="#/">
          Start a new production
        </a>
      </main>
    );
  }

  const send = (c: Command) => void channel.send(c).catch((e: Error) => notify(e.message || "That didn't reach the Flow Server. Try again."));
  const active = p.status === "running" || p.status === "waiting_for_user" || p.status === "paused";

  return (
    <main className="prod">
      <div className="prod-head">
        <a className="btn quiet small" href="#/" aria-label="All productions">
          <ArrowLeft />
        </a>
        <h1 dir="auto">{p.title}</h1>
        <StatusPill status={p.status} waitingForStudio={p.studio.connection === "not_running" || p.studio.connection === "needs_update"} />
        <div className="actions">
          {active && p.status !== "paused" && (
            <button type="button" className="btn small" onClick={() => send({ type: "pause" })}>
              <Pause /> Pause
            </button>
          )}
          {p.status === "paused" && (
            <button type="button" className="btn small" onClick={() => send({ type: "resume" })}>
              <Play /> Resume
            </button>
          )}
          {active && (
            <button type="button" className="btn small danger" onClick={() => setConfirmCancel(true)}>
              <Square /> Stop
            </button>
          )}
          <button type="button" className="btn small quiet" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)}>
            <ListChecks /> {showDetails ? "Hide details" : "Details"}
          </button>
        </div>
      </div>

      <NeedsYou p={p} send={send} notify={notify} />

      <div className="prod-grid">
        <BriefPanel p={p} send={send} notify={notify} />
        <div className="col">
          <DirectorPanel p={p} notify={notify} />
          <StageList p={p} send={send} notify={notify} />
        </div>
        <div className="col video-col">
          <VideoPanel p={p} send={send} notify={notify} />
        </div>
      </div>

      {showDetails && <DetailsPanel p={p} />}

      {confirmCancel && (
        <Dialog title="Stop this production?" onClose={() => setConfirmCancel(false)}>
          <p>The Director stops after the current step. Finished work and the SYRA Studio project are kept, so you can keep editing there.</p>
          <div className="row-actions">
            <button type="button" className="btn quiet" onClick={() => setConfirmCancel(false)}>
              Keep going
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                send({ type: "cancel" });
                setConfirmCancel(false);
              }}
            >
              Stop production
            </button>
          </div>
        </Dialog>
      )}
      {toast}
    </main>
  );
}
