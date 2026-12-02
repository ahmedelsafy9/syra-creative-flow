import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Circle, CircleDashed, Hand, LoaderCircle, Pause, Play, TriangleAlert, X } from "lucide-react";
import type { ProductionStatus, StageState, TaskStatus } from "@syra-flow/shared";

export const STATUS_LABEL: Record<ProductionStatus, string> = {
  draft: "Waiting for an agent",
  running: "In production",
  paused: "Paused",
  waiting_for_user: "Waiting for you",
  failed: "Stopped",
  completed: "Ready",
  cancelled: "Cancelled",
};

export const STAGE_LABEL: Record<StageState, string> = {
  not_started: "Not started",
  queued: "Queued",
  running: "Running",
  completed: "Done",
  failed: "Failed",
  needs_review: "Needs review",
  waiting_for_approval: "Waiting for you",
};

export function StatusPill({ status, waitingForStudio }: { status: ProductionStatus; waitingForStudio?: boolean }) {
  const waiting = waitingForStudio && (status === "running" || status === "waiting_for_user");
  return (
    <span className={`pill ${waiting ? "waiting_for_user" : status}`}>
      <span className="dot" aria-hidden />
      {waiting ? "Waiting for SYRA Studio" : STATUS_LABEL[status]}
    </span>
  );
}

/** The Director's mark: an eight-point spark that breathes while it works. */
export function DirectorMark({ live, size = 64 }: { live: boolean; size?: number }) {
  return (
    <svg className={`mark${live ? " live" : ""}`} viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <defs>
        <radialGradient id="dm-g" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ff6fae" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ff6fae" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dm-s" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ffc2dc" />
        </linearGradient>
      </defs>
      <circle className="glow" cx="32" cy="32" r="30" fill="url(#dm-g)" />
      <g className="star">
        <path d="M32 8c2.2 10.4 5.6 13.8 16 16-10.4 2.2-13.8 5.6-16 16-2.2-10.4-5.6-13.8-16-16 10.4-2.2 13.8-5.6 16-16z" fill="url(#dm-s)" transform="translate(0 8)" />
        <path d="M46 10c.7 3.2 1.8 4.3 5 5-3.2.7-4.3 1.8-5 5-.7-3.2-1.8-4.3-5-5 3.2-.7 4.3-1.8 5-5z" fill="#ffd6e8" opacity="0.85" />
      </g>
    </svg>
  );
}

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden>
      <img src="/logo.png" alt="" />
    </span>
  );
}

export function StageIcon({ state, n }: { state: StageState; n: number }) {
  const inner =
    state === "completed" ? <Check /> :
    state === "running" ? <LoaderCircle /> :
    state === "failed" ? <X /> :
    state === "waiting_for_approval" ? <Hand /> :
    state === "needs_review" ? <TriangleAlert /> :
    n;
  return (
    <span className={`sicon ${state}`} aria-hidden>
      {inner}
    </span>
  );
}

export function TaskIcon({ status }: { status: TaskStatus }) {
  const cls = `ti ${status}`;
  switch (status) {
    case "completed":
      return <Check className={cls} aria-hidden />;
    case "running":
      return <LoaderCircle className={cls} aria-hidden style={{ animation: "turn 1.1s linear infinite" }} />;
    case "failed":
      return <X className={cls} aria-hidden />;
    case "waiting_for_approval":
      return <Hand className={cls} aria-hidden />;
    case "needs_review":
      return <TriangleAlert className={cls} aria-hidden />;
    case "queued":
      return <CircleDashed className={cls} aria-hidden />;
    default:
      return <Circle className={cls} aria-hidden />;
  }
}

/** Progress bar: determinate only with a real fraction, otherwise a calm "working" sweep. */
export function Bar({ fraction, label }: { fraction?: number; label: string }) {
  const known = fraction != null;
  return (
    <div
      className={`bar${known ? "" : " indet"}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(fraction * 100) : undefined}
    >
      <i style={known ? { width: `${Math.max(3, fraction * 100)}%` } : undefined} />
    </div>
  );
}

/** A voice clip. Simulated assets have no audio file: the button says so instead of pretending. */
export function AudioClip({ url, title, durationSec, simulated, onNotice }: { url: string; title: string; durationSec?: number; simulated?: boolean; onNotice?: (msg: string) => void }) {
  const [playing, setPlaying] = useState(false);
  const [audio] = useState(() => (url ? new Audio(url) : null));
  useEffect(() => () => audio?.pause(), [audio]);
  const bars = Array.from({ length: 28 }, (_, i) => 5 + Math.round(Math.abs(Math.sin(i * 1.7) * 13 + Math.sin(i * 0.6) * 4)));
  const toggle = () => {
    if (!audio) {
      onNotice?.(simulated ? "This is a simulated clip. Real voice samples play here once the voice provider is connected." : "No audio file yet.");
      return;
    }
    if (playing) audio.pause();
    else void audio.play();
    setPlaying(!playing);
  };
  return (
    <div className="audio">
      <button type="button" onClick={toggle} aria-label={playing ? `Pause ${title}` : `Play ${title}`}>
        {playing ? <Pause /> : <Play />}
      </button>
      <span className="wave" aria-hidden>
        {bars.map((h, i) => (
          <i key={i} style={{ height: h }} />
        ))}
      </span>
      <span className="meta">
        {title}
        {durationSec ? ` · ${durationSec.toFixed(0)} s` : ""}
      </span>
    </div>
  );
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function useToast(): [ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 4200);
    return () => clearTimeout(t);
  }, [msg]);
  return [msg ? <div className="toast" role="status">{msg}</div> : null, setMsg];
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** A full player for listening to a whole track: play/pause, a bar you can drag to any moment, and the time. */
export function TrackPlayer({ url, title, durationSec, onNotice }: { url?: string; title: string; durationSec?: number; onNotice?: (msg: string) => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(durationSec ?? 0);
  const toggle = () => {
    const a = ref.current;
    if (!a || !url) return onNotice?.("No audio file yet.");
    if (a.paused) void a.play().catch(() => onNotice?.("This audio couldn't be played."));
    else a.pause();
  };
  return (
    <div className="track">
      {url && (
        <audio
          ref={ref}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
        />
      )}
      <button type="button" className="track-play" onClick={toggle} aria-label={playing ? `Pause ${title}` : `Play ${title}`}>
        {playing ? <Pause /> : <Play />}
      </button>
      <div className="track-body">
        <span className="track-title">{title}</span>
        <input
          type="range"
          min={0}
          max={length || 1}
          step={0.1}
          value={Math.min(at, length || 1)}
          aria-label={`Position in ${title}`}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (ref.current) ref.current.currentTime = v;
            setAt(v);
          }}
          style={{ "--p": `${length ? (at / length) * 100 : 0}%` } as React.CSSProperties}
        />
      </div>
      <span className="track-time" dir="ltr">
        {clock(at)} / {clock(length)}
      </span>
    </div>
  );
}
