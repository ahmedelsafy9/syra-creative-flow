// A course made with the team's own voice-overs (Voice: Upload our own voice-overs): the folder they're in, and which
// lesson each one belongs to. The server matches them by lesson number, then title, then order; every lesson the
// course keeps needs one before it can start.

import { useState } from "react";
import { FolderOpen, Mic, TriangleAlert } from "lucide-react";
import type { VoiceScan } from "@syra-flow/shared";

export function VoiceFolder({
  folder,
  scan,
  kept,
  onMatch,
  onPick,
}: {
  folder?: string;
  scan?: VoiceScan;
  /** The lessons the course keeps, in order. */
  kept: { file: string; title: string }[];
  onMatch: (folder: string) => Promise<void>;
  onPick?: () => Promise<string | undefined>;
}) {
  const [path, setPath] = useState(folder ?? "");
  const [busy, setBusy] = useState(false);
  const match = async (f: string) => {
    if (!f.trim()) return;
    setPath(f);
    setBusy(true);
    try {
      await onMatch(f.trim());
    } finally {
      setBusy(false);
    }
  };
  const matched = kept.filter((l) => scan?.pairs[l.file]).length;
  const missing = kept.filter((l) => !scan?.pairs[l.file]);
  return (
    <div className={`voice-folder${scan && !missing.length ? " ok" : ""}`}>
      <div className="vf-head">
        <Mic aria-hidden />
        <span>
          <b>Your voice-overs</b>
          <span className="d">One file per lesson (.wav, .mp3 or .m4a), matched by lesson number, then title. They're used as they are: nothing is recorded.</span>
        </span>
      </div>
      <form
        className="vf-row"
        onSubmit={(e) => {
          e.preventDefault();
          void match(path);
        }}
      >
        <input dir="ltr" value={path} onChange={(e) => setPath(e.target.value)} placeholder="The folder with this course's voice-overs" spellCheck={false} aria-label="Voice-over folder" />
        {onPick && (
          <button type="button" className="btn small" disabled={busy} onClick={() => void onPick().then((f) => (f ? match(f) : undefined))}>
            <FolderOpen /> Choose folder
          </button>
        )}
        <button type="submit" className="btn small" disabled={busy || !path.trim()}>
          {busy ? "Matching…" : "Match"}
        </button>
      </form>
      {scan?.errors.length ? (
        <p className="vf-bad">{scan.errors[0]}</p>
      ) : scan ? (
        <>
          <p className={missing.length ? "vf-bad" : "vf-ok"}>
            {matched} of {kept.length} lessons have their voice-over.
            {missing.length > 0 && (
              <>
                {" "}
                <TriangleAlert aria-hidden /> Missing: {missing.map((l) => l.title).join(", ")}. Add them to the folder (named with the lesson's number) and match again, or leave those lessons out.
              </>
            )}
          </p>
          {scan.unmatched.length > 0 && <p className="vf-note">Not used (no lesson matches their name): {scan.unmatched.join(", ")}</p>}
        </>
      ) : null}
    </div>
  );
}
