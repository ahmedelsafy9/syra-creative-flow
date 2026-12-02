import { useState } from "react";
import { asset, directorHeadline, formatDuration, type Production } from "@syra-flow/shared";
import { AudioClip, DirectorMark } from "./bits.tsx";

export function DirectorPanel({ p, notify }: { p: Production; notify: (m: string) => void }) {
  const [showDecisions, setShowDecisions] = useState(false);
  const live = p.status === "running" && (p.directorState === "working" || p.directorState === "thinking");
  const last = p.activity.at(-1);
  const d = p.direction;
  const thumb = asset(p, d?.look.thumbnailAssetId);
  const sample = asset(p, d?.voice.sampleAssetId);
  const decisions = [...p.decisions].reverse();

  return (
    <section className="director" aria-labelledby="director-h">
      <div className="director-top">
        <DirectorMark live={live} />
        <div>
          <div className="who">AI Director · your agent</div>
          <h2 className="headline" id="director-h">
            {directorHeadline(p)}
          </h2>
        </div>
      </div>

      <p className={`activity${live ? " live" : ""}`} aria-live="polite">
        <span className="caret" aria-hidden />
        <span key={last?.at ?? "none"} data-k>
          {p.status === "completed"
            ? "Everything is in your SYRA Studio project if you want to keep editing."
            : p.status === "cancelled"
              ? "Stopped. Finished steps and the Studio project are kept."
              : last?.text ?? "Getting ready"}
        </span>
      </p>

      {d && (
        <div className="direction-card">
          {thumb && <img src={thumb.url} alt={`${d.look.name} look`} />}
          <div>
            <div className="name">{d.look.name}, {d.tone.toLowerCase()}</div>
            {d.concept && (
              <p className="concept-idea" dir="auto">
                {d.concept.idea}
              </p>
            )}
            <p className="why">{d.why}</p>
            {d.concept && (
              <>
                {d.concept.motifs.length > 0 && (
                  <div className="chips" aria-label="Motifs">
                    {d.concept.motifs.map((m) => (
                      <span className="chip" key={m.name} title={`${m.meaning} · ${m.inStyle}`}>
                        {m.name}
                      </span>
                    ))}
                  </div>
                )}
                <details className="concept-more">
                  <summary>The film, beat by beat</summary>
                  <dl>
                    <dt>Opening</dt>
                    <dd dir="auto">{d.concept.hook}</dd>
                    {(d.concept.peaks ?? []).length > 0 && (
                      <>
                        <dt>Peaks</dt>
                        <dd dir="auto">{d.concept.peaks!.join(" · ")}</dd>
                      </>
                    )}
                    <dt>Ending</dt>
                    <dd dir="auto">{d.concept.payoff}</dd>
                  </dl>
                  <ol className="beats">
                    {d.concept.beats.map((b, i) => (
                      <li key={i} dir="auto">
                        <b>{b.purpose}</b> {b.image} <span className="m">· {b.treatment} · {b.shot}</span>
                      </li>
                    ))}
                  </ol>
                </details>
              </>
            )}
            <dl>
              <dt>For</dt>
              <dd>{d.audience}</dd>
              <dt>Voice</dt>
              <dd>
                {d.voice.voiceName} · {d.voice.provider}
              </dd>
              <dt>Length</dt>
              <dd>
                about {formatDuration(d.durationTargetSec)} · {d.sceneCount} scenes
              </dd>
              <dt>Pacing</dt>
              <dd>{d.pacing}</dd>
            </dl>
            {sample && (
              <div style={{ marginTop: 10 }}>
                <AudioClip url={sample.url} title="Voice sample" durationSec={sample.durationSec} simulated={sample.simulated} onNotice={notify} />
              </div>
            )}
          </div>
        </div>
      )}

      {(p.plan || decisions.length > 0) && (
        <div className="director-more">
          {p.plan && <span>{p.plan.summary}</span>}
          {decisions.length > 0 && (
            <button type="button" aria-expanded={showDecisions} onClick={() => setShowDecisions(!showDecisions)}>
              {showDecisions ? "Hide decisions" : `${decisions.length} important ${decisions.length === 1 ? "decision" : "decisions"}`}
            </button>
          )}
        </div>
      )}
      {showDecisions && (
        <ul className="decisions">
          {decisions.map((x) => (
            <li key={x.id}>
              <b>{x.topic}:</b> {x.choice} <span>· {x.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
