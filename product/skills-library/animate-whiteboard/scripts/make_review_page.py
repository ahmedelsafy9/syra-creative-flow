#!/usr/bin/env python3
"""Write review.html next to a render: a local page to pin notes on exact moments.

Open it in any browser (double-click). Play the video, press N (or the button) to pin a note at
the current time, then "Copy notes" — the clipboard gets the exact format `notes.py plan` reads:

    here are my notes on the whiteboard video. fix each one, then render it again.
    - 0:42 - the drawing is too small, make it bigger
    change only what i listed and keep everything else exactly as it is.

Usage:
  python make_review_page.py path/to/voice_whiteboard_v1.mp4
"""
from __future__ import annotations

import html
import sys
from pathlib import Path

PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Review · __TITLE__</title>
<style>
:root{--bg:#0f1115;--panel:#171a21;--line:#262a33;--text:#e8eaf0;--muted:#8b92a3;--acc:#5b8cff;--warn:#ffb020}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,"Segoe UI",Tahoma,Arial,sans-serif}
main{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:16px;padding:16px;height:100vh}
@media(max-width:900px){main{grid-template-columns:1fr;height:auto}}
.player{display:flex;flex-direction:column;gap:10px;min-width:0}
video{width:100%;background:#000;border-radius:10px;max-height:78vh}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
button{background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px 12px;cursor:pointer;font:inherit}
button.primary{background:var(--acc);border-color:var(--acc);color:#fff}
.time{font-variant-numeric:tabular-nums;color:var(--muted)}
aside{background:var(--panel);border:1px solid var(--line);border-radius:10px;display:flex;flex-direction:column;min-height:0}
aside h2{font-size:14px;margin:0;padding:12px 14px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between}
ol{list-style:none;margin:0;padding:8px;overflow:auto;flex:1}
li{border:1px solid var(--line);border-radius:8px;padding:8px;margin-bottom:8px}
li .t{color:var(--acc);cursor:pointer;font-variant-numeric:tabular-nums;border:0;background:none;padding:0}
li textarea{width:100%;margin-top:6px;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:6px;font:inherit;resize:vertical;unicode-bidi:plaintext}
li .row{display:flex;justify-content:space-between;align-items:center}
.foot{padding:10px;border-top:1px solid var(--line);display:flex;gap:8px}
.hint{color:var(--muted);font-size:13px}
#toast{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:var(--acc);color:#fff;padding:8px 14px;border-radius:8px;opacity:0;transition:.2s}
</style></head><body>
<main>
 <section class="player">
  <video id="v" src="__SRC__" controls preload="metadata"></video>
  <div class="bar">
   <button class="primary" id="add">+ Note at <span id="now">0:00</span> (N)</button>
   <button id="back">−2s (←)</button><button id="fwd">+2s (→)</button>
   <span class="hint">Space = play/pause · notes are kept in this browser</span>
  </div>
 </section>
 <aside>
  <h2><span>Notes</span><span class="time" id="count">0</span></h2>
  <ol id="list"></ol>
  <div class="foot"><button class="primary" id="copy">Copy notes for the agent</button><button id="clear">Clear</button></div>
 </aside>
</main>
<div id="toast">Copied</div>
<script>
const KEY='whiteboard-review:__TITLE__';const v=document.getElementById('v');let notes=[];
try{notes=JSON.parse(localStorage.getItem(KEY)||'[]')}catch(e){notes=[]}
const fmt=s=>{s=Math.max(0,s);const m=Math.floor(s/60),x=Math.floor(s%60);const h=Math.floor(m/60);return h?`${h}:${String(m%60).padStart(2,'0')}:${String(x).padStart(2,'0')}`:`${m}:${String(x).padStart(2,'0')}`};
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(notes))}catch(e){}};
function render(){const ol=document.getElementById('list');ol.innerHTML='';notes.sort((a,b)=>a.t-b.t);
 notes.forEach((n,i)=>{const li=document.createElement('li');li.innerHTML=`<div class="row"><button class="t">${fmt(n.t)}</button><button data-del>✕</button></div><textarea rows="2" placeholder="what should change here?"></textarea>`;
  const ta=li.querySelector('textarea');ta.value=n.text;ta.oninput=()=>{n.text=ta.value;save()};
  li.querySelector('.t').onclick=()=>{v.currentTime=n.t;v.pause()};li.querySelector('[data-del]').onclick=()=>{notes.splice(i,1);save();render()};
  ol.appendChild(li)});document.getElementById('count').textContent=notes.length}
function add(){v.pause();notes.push({t:Math.round(v.currentTime*10)/10,text:''});save();render();
 const tas=[...document.querySelectorAll('textarea')];const idx=notes.findIndex(n=>n.text===''&&Math.abs(n.t-v.currentTime)<0.11);(tas[idx]||tas[tas.length-1]).focus()}
v.ontimeupdate=()=>document.getElementById('now').textContent=fmt(v.currentTime);
document.getElementById('add').onclick=add;
document.getElementById('back').onclick=()=>v.currentTime-=2;document.getElementById('fwd').onclick=()=>v.currentTime+=2;
document.getElementById('clear').onclick=()=>{if(notes.length&&confirmClear()){notes=[];save();render()}};
function confirmClear(){const b=document.getElementById('clear');if(b.dataset.armed){delete b.dataset.armed;b.textContent='Clear';return true}b.dataset.armed=1;b.textContent='Click again to clear';setTimeout(()=>{delete b.dataset.armed;b.textContent='Clear'},2500);return false}
document.getElementById('copy').onclick=async()=>{const lines=notes.filter(n=>n.text.trim()).map(n=>`- ${fmt(n.t)} - ${n.text.trim().replace(/\n+/g,' ')}`);
 const txt=['here are my notes on the whiteboard video. fix each one, then render it again.',...lines,'change only what i listed and keep everything else exactly as it is.'].join('\n');
 try{await navigator.clipboard.writeText(txt)}catch(e){const ta=document.createElement('textarea');ta.value=txt;document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove()}
 const t=document.getElementById('toast');t.style.opacity=1;setTimeout(()=>t.style.opacity=0,1200)};
document.addEventListener('keydown',e=>{if(e.target.tagName==='TEXTAREA')return;if(e.key==='n'||e.key==='N'){e.preventDefault();add()}
 else if(e.key===' '){e.preventDefault();v.paused?v.play():v.pause()}else if(e.key==='ArrowLeft'){v.currentTime-=2}else if(e.key==='ArrowRight'){v.currentTime+=2}});
render();
</script></body></html>"""


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    video = Path(sys.argv[1]).resolve()
    if not video.exists():
        sys.exit(f"not found: {video}")
    out = video.with_name(video.stem + "_review.html")
    page = PAGE.replace("__SRC__", html.escape(video.name)).replace("__TITLE__", html.escape(video.stem))
    out.write_text(page, encoding="utf-8")
    print(f"[review] open {out} in a browser, pin notes, click 'Copy notes', paste them to the agent")


if __name__ == "__main__":
    main()
