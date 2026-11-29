/* whiteboard.js: the marker that draws and writes a HyperFrames composition.
 *
 * build_composition.py compiles pen-draw / pen-write / wash into WB.start({events}). Everything on the
 * board is then a pure function of the time t: render(t) never reads a clock, never uses randomness and
 * keeps no state that depends on the order of seeks. HyperFrames may ask for frames in any order.
 *
 * It is driven by one GSAP tween on an accessor property, so it runs on every seek whether or not the
 * host suppresses GSAP callbacks.
 */
(function () {
  'use strict';
  var SHAPES = 'path,line,polyline,polygon,circle,ellipse,rect';
  var clamp01 = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };
  var smooth = function (x) { x = clamp01(x); return x * x * (3 - 2 * x); };
  // a hand never moves at one speed, but it also never stops mid-stroke: mostly ease, partly linear
  var easeStroke = function (x) { return 0.3 * x + 0.7 * (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2); };
  var easeWrite = function (x) { return 0.35 * x + 0.65 * (1 - Math.pow(1 - x, 1.6)); };

  var S = { events: [], pen: [], W: 1080, H: 1920, stage: null, penEl: null, opts: {} };

  function stageBox() {
    var r = S.stage.getBoundingClientRect();
    return { x: r.left, y: r.top, k: r.width / S.W || 1 };
  }
  function toStage(el, x, y) {
    var m = el.getScreenCTM(); if (!m) return null;
    var b = stageBox();
    return [(m.a * x + m.c * y + m.e - b.x) / b.k, (m.b * x + m.d * y + m.f - b.y) / b.k];
  }

  // ---------------------------------------------------------------- measuring
  function measureDraw(ev) {
    var root = document.getElementById(ev.id);
    if (!root) throw new Error('whiteboard: no element #' + ev.id);
    var list = root.matches(SHAPES) ? [root] : Array.prototype.slice.call(root.querySelectorAll(SHAPES));
    // a nested element with its own data-anim has its own event, so it is not part of this one
    list = list.filter(function (el) { return el === root || el.closest('[data-anim]') === root; });
    ev.strokes = list.map(function (el) {
      var L = el.getTotalLength(), m = el.getScreenCTM(), b = stageBox();
      var k = m ? Math.sqrt(m.a * m.a + m.b * m.b) / b.k : 1;
      var fill = el.getAttribute('fill'), hasFill = fill && fill !== 'none';
      var s = { el: el, L: L, px: L * k, hasFill: hasFill };
      el.setAttribute('stroke-dasharray', (L + 2).toFixed(2) + ' ' + (L + 6).toFixed(2));
      return s;
    }).filter(function (s) { return s.L > 0; });
    var gaps = ev.strokes.slice(1).map(function (s, i) {
      var a = ev.strokes[i], p = a.el.getPointAtLength(a.L), q = s.el.getPointAtLength(0);
      var A = toStage(a.el, p.x, p.y), B = toStage(s.el, q.x, q.y);
      return A && B ? Math.hypot(B[0] - A[0], B[1] - A[1]) / 1.6 + 4 : 8;   // a pen lift is quicker than a stroke
    });
    var total = ev.strokes.reduce(function (n, s) { return n + s.px; }, 0) + gaps.reduce(function (n, g) { return n + g; }, 0);
    var acc = 0;
    ev.strokes.forEach(function (s, i) { s.a = acc; s.b = acc + s.px / (total || 1); acc = s.b + (gaps[i] || 0) / (total || 1); });
    ev.length = total;
    ev.floor = ev.t == null ? 0.12 : S.opts.minDur;   // a small part following another may be quick; a piece that starts on a word may not blink
    ev.auto = Math.max(ev.floor, Math.min(S.opts.maxDraw, total / S.opts.drawSpeed));
    var col = ev.strokes.length ? getComputedStyle(ev.strokes[0].el).stroke : '';
    ev.color = col && col !== 'none' ? col : '';
  }

  function measureWrite(ev) {
    var el = document.getElementById(ev.id);
    if (!el) throw new Error('whiteboard: no element #' + ev.id);
    if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
    var box = el.getBoundingClientRect(), k = stageBox().k;
    var range = document.createRange(); range.selectNodeContents(el);
    var rects = Array.prototype.slice.call(range.getClientRects()).filter(function (r) { return r.width > 0 && r.height > 0; });
    rects.sort(function (a, b) { return a.top - b.top; });
    var lines = [];
    rects.forEach(function (r) {
      var mid = (r.top + r.bottom) / 2, line = lines[lines.length - 1];
      if (line && mid >= line.top && mid <= line.bottom) {
        line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right);
        line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom);
      } else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    });
    var boxH = box.height / k;
    ev.lines = lines.map(function (l, i) {
      var y0 = i ? ((lines[i - 1].bottom + l.top) / 2 - box.top) / k : 0;
      var y1 = i < lines.length - 1 ? ((l.bottom + lines[i + 1].top) / 2 - box.top) / k : boxH;
      return { x: (l.left - box.left) / k, w: (l.right - l.left) / k, y: y0, h: y1 - y0, cy: ((l.top + l.bottom) / 2 - box.top) / k, ink: (l.bottom - l.top) / k };
    });
    if (!ev.lines.length) ev.lines = [{ x: 0, w: box.width / k, y: 0, h: boxH, cy: boxH / 2, ink: boxH }];
    var total = ev.lines.reduce(function (n, l) { return n + l.w; }, 0), acc = 0;
    ev.lines.forEach(function (l) { l.a = acc; acc += l.w / (total || 1); l.b = acc; });
    ev.dir = ev.dir === 'auto' || !ev.dir ? getComputedStyle(el).direction : ev.dir;
    ev.el = el; ev.length = total;
    ev.auto = Math.max(S.opts.minDur, Math.min(S.opts.maxWrite, total / S.opts.writeSpeed));
    ev.color = getComputedStyle(el).color;
  }

  function measureWash(ev) {
    var el = document.getElementById(ev.id);
    if (!el) throw new Error('whiteboard: no element #' + ev.id);
    ev.el = el; ev.svg = el instanceof SVGElement; ev.auto = 0.7; ev.length = 0;
  }

  // ---------------------------------------------------------------- one marker: sharing it out in time
  function flight(a, b) {                 // how long the pen needs to cross from the end of a to the start of b
    if (a.card !== b.card) return 0;
    var A = tip(a, 1), B = tip(b, 0);
    return A && B ? Math.min(0.3, Math.hypot(B[0] - A[0], B[1] - A[1]) / S.opts.flySpeed) : 0;
  }

  function schedule() {
    var o = S.opts, all = S.events, prev = null, groups = {};
    all.forEach(function (e) { if (e.group) (groups[e.group] = groups[e.group] || []).push(e); });
    Object.keys(groups).forEach(function (g) {   // a time given to a whole drawing is shared out by the length of its parts
      var total = groups[g].reduce(function (n, e) { return n + (e.length || 0); }, 0);
      groups[g].forEach(function (e) { if (e.groupDur != null && e.d == null) e.d = Math.max(0.06, e.groupDur * (e.length || 0) / (total || 1)); });
    });
    all.forEach(function (e) {            // a piece with no cue of its own follows the marker's piece before it
      e.want = e.d != null ? e.d : e.auto;
      e.cue = e.t;
      if (e.t == null) e.t = prev ? prev.t + prev.want + 0.04 : e.cardStart;
      if (e.kind !== 'wash') prev = e;
    });
    var pen = all.filter(function (e) { return e.kind !== 'wash'; }).sort(function (a, b) { return a.t - b.t; });
    pen.forEach(function (e, i) {
      var p = pen[i - 1];
      e.d = e.want;
      e.delay = 0;
      var fly = p ? flight(p, e) : 0;
      if (p && e.t - fly < p.t + p.d) {   // the new word wins: the piece before it finishes faster. If that would look flung, this one waits a moment
        var floor = p.floor || o.minDur, room = e.t - fly - p.t, need = Math.max(floor, (p.length || 0) / o.maxSpeed);
        if (room < need) {
          var wait = Math.max(Math.min(o.queue, need - room), floor - room);
          e.t += wait; e.delay = wait; room += wait;
        }
        p.d = room;
      }
      var last = e.cardEnd - 0.04;        // nothing is still being drawn when its board leaves
      if (e.t + e.d > last) e.d = Math.max(0.1, last - e.t);
    });
    all.forEach(function (e) {
      if (e.kind === 'wash') { e.d = e.want; e.delay = 0; }
      e.end = e.t + e.d;
    });
    S.pen = pen;
  }

  // ---------------------------------------------------------------- rendering
  function renderDraw(e, p) {
    for (var i = 0; i < e.strokes.length; i++) {
      var s = e.strokes[i], q = clamp01((p - s.a) / ((s.b - s.a) || 1));
      s.el.style.opacity = q > 0 ? '' : '0';     // opacity, not visibility: a visible child would show through a hidden board
      s.el.setAttribute('stroke-dashoffset', ((s.L + 2) * (1 - easeStroke(q))).toFixed(2));
      if (s.hasFill) s.el.style.fillOpacity = smooth((q - 0.6) / 0.4).toFixed(3);
    }
  }
  function renderWrite(e, p) {
    var st = e.el.style;
    if (p <= 0) { st.opacity = '0'; return; }
    st.opacity = '';
    if (p >= 1) { st.maskImage = 'none'; return; }
    var ep = easeWrite(p), img = [], size = [], pos = [], soft = 24;
    e.lines.forEach(function (l) {
      var q = clamp01((ep - l.a) / ((l.b - l.a) || 1));
      var w = l.w + 2 * soft;
      if (q >= 1) img.push('linear-gradient(#000,#000)');
      else if (q <= 0) img.push('linear-gradient(transparent,transparent)');
      else {
        var edge = q * (w + soft) - soft;
        img.push('linear-gradient(' + (e.dir === 'rtl' ? 'to left' : 'to right') + ',#000 ' + edge.toFixed(2) + 'px,transparent ' + (edge + soft).toFixed(2) + 'px)');
      }
      size.push(w.toFixed(1) + 'px ' + l.h.toFixed(1) + 'px');
      pos.push((l.x - soft).toFixed(1) + 'px ' + l.y.toFixed(1) + 'px');
    });
    st.maskImage = img.join(','); st.maskSize = size.join(','); st.maskPosition = pos.join(','); st.maskRepeat = 'no-repeat';
  }
  function renderWash(e, p) {
    var st = e.el.style;
    st.opacity = p <= 0 ? '0' : p >= 1 ? '' : smooth(p / 0.6).toFixed(3);   // it soaks in: faint while the bloom is still a blob
    st.clipPath = p >= 1 ? 'none' : 'circle(' + (72 * smooth(p)).toFixed(2) + '% at 50% 50%)' + (e.svg ? ' fill-box' : '');
  }

  function tip(e, p) {
    if (e.kind === 'draw') {
      if (!e.strokes.length) return null;
      for (var i = 0; i < e.strokes.length; i++) {
        var s = e.strokes[i];
        if (p <= s.b || i === e.strokes.length - 1) {
          if (p < s.a && i) {          // the pen is lifted, on its way to the next stroke
            var a = e.strokes[i - 1], A = a.el.getPointAtLength(a.L), B = s.el.getPointAtLength(0);
            var PA = toStage(a.el, A.x, A.y), PB = toStage(s.el, B.x, B.y), u = (p - a.b) / ((s.a - a.b) || 1);
            return PA && PB ? [PA[0] + (PB[0] - PA[0]) * u, PA[1] + (PB[1] - PA[1]) * u] : null;
          }
          var pt = s.el.getPointAtLength(s.L * easeStroke(clamp01((p - s.a) / ((s.b - s.a) || 1))));
          return toStage(s.el, pt.x, pt.y);
        }
      }
    }
    var r = e.el.getBoundingClientRect(), b = stageBox();
    var ep = easeWrite(p), line = e.lines[e.lines.length - 1];
    for (var k = 0; k < e.lines.length; k++) if (ep <= e.lines[k].b) { line = e.lines[k]; break; }
    var q = clamp01((ep - line.a) / ((line.b - line.a) || 1));
    var x = e.dir === 'rtl' ? line.x + line.w - q * line.w : line.x + q * line.w;
    var y = line.cy + line.ink * (0.16 * Math.sin(p * 31 + e.t * 7) + 0.06 * Math.sin(p * 83));   // the pen dips as it writes
    return [(r.left - b.x) / b.k + x, (r.top - b.y) / b.k + y];
  }

  function penAt(t) {
    var list = S.pen, o = S.opts, prev = null, next = null;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (t >= e.t && t < e.end) { var P = tip(e, (t - e.t) / e.d); return P ? { x: P[0], y: P[1], color: e.color, id: e.id, card: e.card } : null; }
      if (e.end <= t) prev = e;
      else if (e.t > t && !next) next = e;
    }
    if (prev && next && prev.card === next.card && next.t - prev.end <= o.travel) {   // a short gap: the pen stays up and moves across
      var A = tip(prev, 1), B = tip(next, 0), u = smooth((t - prev.end) / ((next.t - prev.end) || 1));
      return A && B ? { x: A[0] + (B[0] - A[0]) * u, y: A[1] + (B[1] - A[1]) * u, color: next.color, id: null, card: next.card } : null;
    }
    if (prev && t - prev.end < o.hold && t < prev.cardEnd) { var Q = tip(prev, 1); return Q ? { x: Q[0], y: Q[1], color: prev.color, id: null, card: prev.card } : null; }
    if (next && next.t - t < o.hold && t >= next.cardStart) { var R = tip(next, 0); return R ? { x: R[0], y: R[1], color: next.color, id: null, card: next.card } : null; }
    return null;
  }

  function render(t) {
    for (var i = 0; i < S.events.length; i++) {
      var e = S.events[i], p = clamp01((t - e.t) / (e.d || 0.001));
      if (e.last === p) continue;      // the state is a function of p alone, so an unchanged p needs no work
      e.last = p;
      if (e.kind === 'draw') renderDraw(e, p);
      else if (e.kind === 'write') renderWrite(e, p);
      else renderWash(e, p);
    }
    if (!S.penEl) return;
    var pen = penAt(t), st = S.penEl.style;
    if (!pen) { st.opacity = '0'; return; }
    st.opacity = '1';
    st.transform = 'translate(' + pen.x.toFixed(1) + 'px,' + pen.y.toFixed(1) + 'px)';
    if (pen.color) st.setProperty('--wb-pen-color', pen.color);
  }

  function start(cfg) {
    S.events = cfg.events; S.W = cfg.width; S.H = cfg.height;
    S.stage = document.querySelector(cfg.stage); S.penEl = document.getElementById('wb-pen');
    S.opts = { drawSpeed: 900, writeSpeed: 700, maxSpeed: 2400, flySpeed: 2200, queue: 0.5, minDur: 0.25, maxDraw: 5, maxWrite: 4, travel: 0.7, hold: 0.14 };
    Object.keys(cfg.pen || {}).forEach(function (k) { S.opts[k] = cfg.pen[k]; });
    var loads = S.events.filter(function (e) { return e.kind === 'write'; }).map(function (e) {
      var el = document.getElementById(e.id);
      return el ? document.fonts.load(getComputedStyle(el).font, el.textContent || 'a') : null;
    });
    return Promise.all(loads).then(function () { return document.fonts.ready; }).then(function () {
      S.events.forEach(function (e) {
        if (e.kind === 'draw') measureDraw(e);
        else if (e.kind === 'write') measureWrite(e);
        else measureWash(e);
      });
      schedule();
      var clock = { v: -1, get t() { return this.v; }, set t(x) { this.v = x; render(x); } };
      cfg.timeline.fromTo(clock, { t: 0 }, { t: cfg.duration, duration: cfg.duration, ease: 'none', lazy: false }, 0);
      render(0);
    }).catch(function (e) { window.__wbError = String(e && e.stack || e); throw e; });
  }

  window.WB = {
    start: start,
    render: render,
    penAt: penAt,
    // what the marker actually does, for scripts/wb_browser.mjs: planned against real, measured lengths
    report: function () {
      return S.events.map(function (e) {
        return { id: e.id, kind: e.kind, card: e.card, cue: e.cue, word: e.word, start: +e.t.toFixed(3), dur: +e.d.toFixed(3), wanted: +e.want.toFixed(3),
                 delay: +(e.delay || 0).toFixed(3), lengthPx: Math.round(e.length || 0), speed: e.d ? Math.round((e.length || 0) / e.d) : 0, strokes: e.strokes ? e.strokes.length : 0 };
      });
    }
  };
})();
