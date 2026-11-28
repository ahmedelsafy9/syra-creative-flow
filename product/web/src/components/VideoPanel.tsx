import { CircleCheck, Download, Film, FolderOpen, MonitorPlay, Play } from "lucide-react";
import { asset, formatDuration, type Command, type Production } from "@syra-flow/shared";
import { Bar } from "./bits.tsx";

export function VideoPanel({ p, send, notify }: { p: Production; send: (c: Command) => void; notify: (m: string) => void }) {
  const shape = p.input.aspect === "9:16" ? " tall" : p.input.aspect === "1:1" ? " square" : "";
  const video = asset(p, p.output?.videoAssetId);
  const frame = asset(p, p.studio.lastFrameAssetId);
  const building = p.plan?.tasks.find((t) => t.kind === "build_scene" && t.status === "running");
  const lastScene = frame?.sceneId ? p.scenes.find((s) => s.id === frame.sceneId) : undefined;

  if (p.status === "completed" && video) {
    return (
      <section className="panel" aria-labelledby="video-h">
        <div className="panel-b" style={{ paddingTop: 18 }}>
          <div className="done-head">
            <CircleCheck aria-hidden />
            <div>
              <b id="video-h">Your video is ready</b>
              <span>
                {formatDuration(p.output!.durationSec)} · {p.input.aspect} · rendered by SYRA Studio
              </span>
            </div>
          </div>
          <div className={`screen${shape}`}>
            {video.url && <img src={video.url} alt="" />}
            <button type="button" className="play" aria-label="Play the video" onClick={() => notify(video.simulated ? "Simulated production: the real MP4 plays here once SYRA Studio renders it." : "Playing")}>
              <Play />
            </button>
          </div>
          <div className="video-actions">
            <button type="button" className="btn violet" onClick={() => notify(video.simulated ? "Simulated production: there is no file to download yet." : "Downloading")}>
              <Download /> Download MP4
            </button>
            <button type="button" className="btn" onClick={() => send({ type: "open_in_studio" })}>
              <MonitorPlay /> Keep editing in SYRA Studio
            </button>
            <button type="button" className="btn quiet" onClick={() => notify(`The file is in ${p.output!.studioRenderPath}`)}>
              <FolderOpen /> Show in folder
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="video-h">
      <div className="panel-h">
        <h2 id="video-h">Your video</h2>
        {p.studio.projectDir && <span className="aside">in SYRA Studio</span>}
      </div>
      <div className="panel-b">
        <div className={`screen${shape}`}>
          {frame ? (
            <>
              <img src={frame.url} alt={frame.title} />
              <span className="tag">{lastScene ? `Scene ${lastScene.index} · latest frame from Studio` : "Latest frame from Studio"}</span>
            </>
          ) : (
            <div className="empty">
              <Film aria-hidden />
              {p.studio.projectDir ? "Frames from SYRA Studio show here as each scene is built." : "Once scenes are built in SYRA Studio, you'll see them here."}
            </div>
          )}
        </div>

        {p.scenes.length > 0 && (
          <div className="strip" aria-label="Scenes">
            {p.scenes.map((s) => {
              const f = asset(p, s.frameAssetId);
              const isBuilding = building?.sceneId === s.id;
              return (
                <div
                  key={s.id}
                  className={`cell${isBuilding ? " building" : ""}`}
                  style={f ? { backgroundImage: `url("${f.url}")` } : undefined}
                  title={`Scene ${s.index}: ${s.title}`}
                >
                  {!f && <span>{s.index}</span>}
                </div>
              );
            })}
          </div>
        )}

        {p.render?.status === "running" && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
              <span>{p.render.label}</span>
              {p.render.timeLeftSec != null && <span style={{ color: "var(--mute)" }}>about {formatDuration(p.render.timeLeftSec)} left</span>}
            </div>
            <Bar fraction={p.render.fraction} label="Render progress" />
          </div>
        )}

        {p.studio.projectDir && (
          <div className="video-actions">
            <button type="button" className="btn" onClick={() => send({ type: "open_in_studio" })}>
              <MonitorPlay /> Open in SYRA Studio
            </button>
          </div>
        )}
        {p.studio.projectDir && (
          <div className="studio-line">
            <span>Project</span>
            <code dir="ltr">{p.studio.projectDir}</code>
          </div>
        )}
      </div>
    </section>
  );
}
