// "A new version is ready": shown under the top bar once the installed app has downloaded an update. The team chooses
// when to restart (the app runs the server Claude talks to, so it never restarts by itself).

import { useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import type { AppUpdate } from "@syra-flow/shared";

export function UpdateBar() {
  const [u, setU] = useState<AppUpdate | null>(null);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    let stop = false;
    const look = () =>
      fetch("/api/update")
        .then((r) => (r.ok ? (r.json() as Promise<AppUpdate>) : null))
        .then((x) => !stop && setU(x))
        .catch(() => {});
    look();
    const t = setInterval(look, 60_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  if (!u || u.state !== "ready") return null;
  return (
    <div className="update-bar" role="status">
      <Sparkles aria-hidden />
      <span>
        <b>SYRA Creative Flow {u.version} is ready.</b> Restart when it suits you: the app closes for a few seconds and opens again, and work in progress carries on. It also installs the next time you quit.
      </span>
      <button
        type="button"
        className="btn primary small"
        disabled={restarting}
        onClick={() => {
          setRestarting(true);
          void fetch("/api/update/install", { method: "POST" }).catch(() => setRestarting(false));
        }}
      >
        <RefreshCw /> {restarting ? "Restarting…" : "Restart to update"}
      </button>
    </div>
  );
}
