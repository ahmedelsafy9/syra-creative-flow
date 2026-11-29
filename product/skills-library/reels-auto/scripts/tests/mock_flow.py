"""A stand-in for flow-mcp's local API, for tests: same routes, same shapes, fake media made with ffmpeg.

Jobs finish a moment after they are queued. Every request body is kept in .calls so tests can check
exactly what would have been sent to Flow (and that nothing was sent twice).
"""
from __future__ import annotations

import json
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class MockFlow:
    def __init__(self, home: Path, out_root: Path, credits: int = 50, credits_per_video: int = 10):
        self.home, self.out = home, out_root
        self.token = uuid.uuid4().hex
        self.credits, self.cpv = credits, credits_per_video
        self.rename = True
        self.jobs: dict = {}
        self.calls: list = []
        self.characters: list = []
        self.fail_download = False   # simulate: Flow makes the clip, flow-mcp gives up before downloading it
        self.videos: list = []       # titles of videos in the "Flow project", newest first
        self.files: dict = {}
        home.mkdir(parents=True, exist_ok=True)
        (home / "token").write_text(self.token)
        mock = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def reply(self, code, data):
                body = json.dumps(data).encode()
                self.send_response(code)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                if self.path == "/api/health":
                    return self.reply(200, {"name": "flow-mcp"})
                self.reply(404, {"error": "Not found."})

            def do_POST(self):
                if self.headers.get("x-flow-token") != mock.token:
                    return self.reply(401, {"error": "Missing or wrong token."})
                n = int(self.headers.get("content-length") or 0)
                args = json.loads(self.rfile.read(n) or b"{}")
                method = self.path.rsplit("/", 1)[-1]
                mock.calls.append((method, args))
                try:
                    return self.reply(200, getattr(mock, f"api_{method}")(args))
                except AttributeError:
                    return self.reply(404, {"error": "Not found."})
                except ValueError as e:
                    return self.reply(400, {"error": str(e)})

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def stop(self):
        self.httpd.shutdown()

    # --- API
    def api_status(self, a):
        return {"flow": {"url": "https://flow.google.com/project/x", "signedIn": True, "inProject": True,
                         "plan": "Pro", "credits_remaining": self.credits}, "jobs": list(self.jobs.values())}

    def api_characters(self, a):
        return [{"name": n, "use_as": f"asset:{n}"} for n in self.characters]

    def api_character(self, a):
        if not a.get("describe"):
            raise ValueError("Pass either `describe` or `image`.")
        d = self.out / "_cast"
        d.mkdir(parents=True, exist_ok=True)
        p = d / f"{a['name']}.png"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=512x512", "-frames:v", "1", str(p)], check=True)
        self.characters.append(a["name"])
        return {"name": a["name"], "url": "https://flow.google.com/x", "portrait": str(p), "use_as": f"asset:{a['name']}"}

    def api_generate(self, a):
        d = self.out / a["project"]
        d.mkdir(parents=True, exist_ok=True)
        jobs = []
        for i, s in enumerate(a["scenes"]):
            if s.get("type") == "video" and s.get("aspect_ratio") not in ("16:9", "9:16"):
                raise ValueError("Video supports 16:9 and 9:16 only.")
            jid = uuid.uuid4().hex[:8]
            stem = f"scene-{len(list(d.glob('scene-*'))) + len(self.jobs) + i + 1:02d}"
            job = {"id": jid, "status": "queued", "project": str(d), "scene": stem, "prompt": s["prompt"],
                   "attempts": 0, "files": [], "_scene": s}
            self.jobs[jid] = job
            jobs.append({k: v for k, v in job.items() if k != "_scene"})
            threading.Thread(target=self._run, args=(jid,), daemon=True).start()
        return {"output_dir": str(d), "jobs": jobs}

    def _run(self, jid):
        job = self.jobs[jid]
        s = job["_scene"]
        time.sleep(0.3)
        job["status"] = "running"
        p = Path(job["project"]) / f"{job['scene']}.{'png' if s.get('type') == 'image' else 'mp4'}"
        if s.get("type") == "image":
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x334455:s=1080x1920",
                            "-frames:v", "1", str(p)], check=True)
            job["credits"] = 0
        else:
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i",
                            f"testsrc2=s=720x1280:r=24:d={s.get('duration', 8)}", "-pix_fmt", "yuv420p", str(p)], check=True)
            job["credits"] = self.cpv
            self.credits -= self.cpv
            # the patched flow-mcp renames each finished tile to <project>-<scene> before downloading it
            title = f"{Path(job['project']).name}-{job['scene']}" if self.rename else f"Video {len(self.videos) + 1}"
            self.videos.insert(0, title)
            self.files[title] = p
            if self.rename:
                job["note"] = f"renamed in Flow to {title}"
            if self.fail_download:
                job["status"] = "failed"
                job["error"] = "Flow's tile menu has no Download item. It offered: deleteDelete"
                return
        job["files"] = [str(p)]
        job["status"] = "done"

    def api_assets(self, a):
        return [{"name": n, "kind": "video"} for n in self.videos]

    def api_download(self, a):
        d = self.out / a["project"]
        out = []
        for i, n in enumerate(a["assets"]):
            dst = d / f"clip-{i + 1:02d}.mp4"
            dst.write_bytes(self.files[n].read_bytes())
            out.append(str(dst))
        return {"dir": str(d), "files": out}

    def api_wait(self, a):
        ids = a.get("job_ids") or list(self.jobs)
        deadline = time.time() + min(a.get("timeout_seconds", 40), 20)
        pick = lambda: [self.jobs[i] for i in ids if i in self.jobs]  # noqa: E731
        while time.time() < deadline and any(j["status"] in ("queued", "running") for j in pick()):
            time.sleep(0.2)
        return {"finished": all(j["status"] not in ("queued", "running") for j in pick()), "pacing": None,
                "jobs": [{k: v for k, v in j.items() if k != "_scene"} for j in pick()]}
