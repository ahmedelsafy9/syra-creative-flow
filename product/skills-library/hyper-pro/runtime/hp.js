/* hp.js v2 — hyper-pro whiteboard runtime for Hyperframes scenes.
 *
 * THE RULE: the stock hand and pen put every element on the board. Lines are drawn stroke by stroke, filled
 * shapes get a pen outline then their colour, text is written line by line (or word by word on the voice),
 * stock images / stock SVGs / video frames are hatched in by the pen. Nothing may simply appear.
 * At S.done() the pen AUDIT lists every visible element that no pen action covers (console.error, so
 * `hyperframes check` fails), and the SCHEDULER makes the one pen do one thing at a time.
 *
 * Everything procedural is a PURE FUNCTION OF TIME driven by one GSAP tween on an accessor property:
 * frames can be rendered in any order. Elements the pen has finished may move afterwards (GSAP on a wrapper,
 * or the camera); an element is driven EITHER by an hp.js helper OR by GSAP transforms, never both.
 * Exempt from the audit: the drawing surface and overlays marked data-hp-static, effects marked data-hp-fx.
 */
(function () {
  'use strict';
  var SHAPES = 'path,line,polyline,polygon,circle,ellipse,rect';
  var NON_VISUAL = 'defs,mask,clipPath,pattern,linearGradient,radialGradient,filter,symbol,marker,title,desc,metadata,style,script';
  var MAX_SPEED = 2600, GAP = 0.06;          // px per second of pen travel on screen; pause between pen actions
  var clamp01 = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };
  var lerp = function (a, b, p) { return a + (b - a) * p; };
  var smooth = function (x) { x = clamp01(x); return x * x * (3 - 2 * x); };
  var easeStroke = function (x) { return 0.3 * x + 0.7 * (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2); };
  var easeWrite = function (x) { return 0.35 * x + 0.65 * (1 - Math.pow(1 - x, 1.6)); };
  function easeFn(name) {
    if (typeof name === 'function') return name;
    try { return gsap.parseEase(name || 'power2.inOut') || easeStroke; } catch (e) { return easeStroke; }
  }
  function rng(seed) {
    var a = (seed | 0) || 1;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  var NS = 'http://www.w3.org/2000/svg', uid = 0;

  function Scene(id) {
    var info = (window.HP_SCENES || {})[id];
    if (!info) throw new Error('hp.js: no timing for scene ' + id + ' (run hp.py sync)');
    this.id = id; this.info = info; this.dur = info.dur;
    var all = document.querySelectorAll('[data-composition-id="' + id + '"]');   // the root may be merged into its host
    this.root = all.length ? all[all.length - 1] : null;
    if (!this.root) throw new Error('hp.js: no element with data-composition-id="' + id + '"');
    this.root.classList.add('hp-root');
    this.W = +this.root.getAttribute('data-width') || 1920;
    this.H = +this.root.getAttribute('data-height') || 1080;
    this.tl = gsap.timeline({ paused: true });
    this.drivers = []; this.acts = []; this.handSegs = []; this.covered = []; this.report = { delays: [], rushed: [], undrawn: [] };
    this.handEl = null; this._wt = {};
    var self = this;
    (info.words || []).forEach(function (w) { self._wt[w[0]] = w[1]; });
  }
  var P = Scene.prototype;

  // ------------------------------------------------------------------ time and dom
  P.w = function (i, off) {
    var t = this._wt[i];
    if (t === undefined) throw new Error('hp.js: word ' + i + ' is not inside scene ' + this.id);
    return Math.max(0, t - this.info.start + (off || 0));
  };
  P.at = function (sec) { return Math.max(0, sec - this.info.start); };
  P.$ = function (sel) {
    if (!sel) return [];
    if (typeof sel !== 'string') return sel.length !== undefined ? Array.prototype.slice.call(sel) : [sel];
    return Array.prototype.slice.call(this.root.querySelectorAll(sel));
  };
  P._k = function () { var b = this.root.getBoundingClientRect(); return { x: b.left, y: b.top, k: b.width / this.W || 1 }; };
  P.box = function (el) {
    var r = el.getBoundingClientRect(), b = this._k();
    return { x: (r.left - b.x) / b.k, y: (r.top - b.y) / b.k, w: r.width / b.k, h: r.height / b.k };
  };
  P.pt = function (el, x, y) {
    var m = el.getScreenCTM(); if (!m) return null;
    var b = this._k();
    return [(m.a * x + m.c * y + m.e - b.x) / b.k, (m.b * x + m.d * y + m.f - b.y) / b.k];
  };
  P.drive = function (fn) { this.drivers.push(fn); return this; };
  P.to = function (sel, vars, t) { this.tl.to(this.$(sel), vars, t); return this; };
  P.fromTo = function (sel, a, b, t) { this.tl.fromTo(this.$(sel), a, b, t); return this; };
  P.set = function (sel, vars, t) { this.tl.set(this.$(sel), vars, t); return this; };

  // ------------------------------------------------------------------ pen actions (scheduled at S.done)
  P._act = function (act) { act.seq = this.acts.length; this.acts.push(act); return this; };

  /** DRAW vector art: every stroke is drawn by the pen; shapes with fill only get a pen outline first (o.outline:
   *  'keep' default | 'fade' | false), then the colour floods in. Works on inline SVG, including pasted stock SVG.
   *  o.fill seconds of colour flood (.35), o.ink outline colour, o.width outline width, o.order 'dom' */
  P.draw = function (sel, t0, dur, o) {
    o = o || {};
    var self = this, els = [];
    this.$(sel).forEach(function (n) {
      if (n.matches && n.matches(SHAPES)) els.push(n);
      Array.prototype.forEach.call(n.querySelectorAll(SHAPES), function (c) { if (!c.closest(NON_VISUAL)) els.push(c); });
      self.covered.push(n);
    });
    if (!els.length) throw new Error('hp.js draw: nothing to draw in ' + sel);
    var outline = o.outline === undefined ? 'keep' : o.outline;
    var items = [];
    els.forEach(function (el) {
      var cs = getComputedStyle(el);
      var stroked = cs.stroke && cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0;
      var filled = cs.fill && cs.fill !== 'none' && parseFloat(cs.fillOpacity) > 0;
      var len = 1; try { len = Math.max(1, el.getTotalLength()); } catch (e) { len = 1; }
      var it = { el: el, len: len, fo: parseFloat(cs.fillOpacity) || 1, so: parseFloat(cs.strokeOpacity) || 1, filled: filled, line: el };
      if (!stroked && outline) {               // the pen outlines a shape that has colour only
        var c = el.cloneNode(false); c.removeAttribute('id');
        c.setAttribute('fill', 'none'); c.style.fill = 'none';
        c.setAttribute('stroke', o.ink || 'var(--ink, #1D1A17)');
        c.setAttribute('stroke-width', o.width || 3); c.setAttribute('stroke-linecap', 'round'); c.setAttribute('stroke-linejoin', 'round');
        c.style.strokeOpacity = 0; c.setAttribute('data-hp-outline', '');
        el.parentNode.insertBefore(c, el.nextSibling);
        it.line = c; it.so = 1; it.fade = outline === 'fade';
        stroked = true;
      }
      it.stroked = stroked;
      if (stroked) { it.line.style.strokeDasharray = it.len + ' ' + (it.len + 2); it.line.style.strokeDashoffset = it.len; }
      if (filled) el.style.fillOpacity = 0;
      items.push(it);
    });
    var k = this._scale(els[0]);
    // the pen inks as much line as fits its time at a natural speed: the longest lines first; small details
    // (and anything beyond the budget) come in with the colour pass, like an artist inking then colouring
    var budget = (o.budget || dur * MAX_SPEED * 0.75) / k;
    var byLen = items.filter(function (it) { return it.stroked; }).sort(function (a, b) { return b.len - a.len; }), used = 0;
    byLen.forEach(function (it) { if (used + it.len <= budget || used === 0) { used += it.len; it.ink = true; } });
    items.forEach(function (it) {
      if (it.stroked && !it.ink) {                  // not inked: its line joins the colour pass
        it.flood = true; it.line.style.strokeDasharray = 'none'; it.line.style.strokeDashoffset = 0;
        if (it.line !== it.el) { it.line.parentNode && it.line.parentNode.removeChild(it.line); it.line = it.el; it.stroked = false; }
        else it.line.style.strokeOpacity = 0;
      }
    });
    var inked = items.filter(function (it) { return it.ink; });
    var total = inked.reduce(function (n, it) { return n + it.len; }, 0) * k;
    var fillDur = o.fill === undefined ? 0.35 : o.fill;
    var act = { kind: 'draw', label: typeof sel === 'string' ? sel : '#' + (els[0].id || 'drawing'), t0: t0, dur: dur, len: total, items: items,
                note: items.length - inked.length ? (items.length - inked.length) + ' small parts coloured in' : '' };
    act.layout = function (a, b) {
      var span = Math.max(0.05, (b - a) - Math.min(fillDur, (b - a) * 0.3)), cur = a, segs = [];
      inked.forEach(function (it) {
        it.a = cur; it.b = cur + span * (it.len * k / (total || 1)); cur = it.b;
        segs.push({ a: it.a, b: it.b, at: function (p) { var q = it.line.getPointAtLength(it.len * easeStroke(p)); return self.pt(it.line, q.x, q.y); } });
      });
      items.forEach(function (it) { if (!it.ink) { it.a = cur; it.b = cur; } });   // the colour pass follows the last inked line
      act.fillDur = fillDur;
      return segs;
    };
    act.render = function (t) {
      items.forEach(function (it) {
        var p = clamp01((t - it.a) / (it.b - it.a));
        if (it.flood) {                          // colour pass: line and fill soak in together
          var f = act.fillDur > 0 ? smooth((t - it.b) / act.fillDur) : (t >= it.b ? 1 : 0);
          if (it.line === it.el && it.el.style.strokeOpacity !== undefined) it.el.style.strokeOpacity = it.so * f;
          if (it.filled) it.el.style.fillOpacity = it.fo * f;
          return;
        }
        if (it.stroked) {
          it.line.style.strokeDashoffset = it.len * (1 - easeStroke(p));
          var so = p > 0 ? it.so : 0;
          if (it.fade && it.filled) so *= 1 - clamp01((t - it.b - act.fillDur) / 0.4);
          it.line.style.strokeOpacity = so;
        }
        if (it.filled) it.el.style.fillOpacity = it.fo * (act.fillDur > 0 ? smooth((t - it.b) / act.fillDur) : (p >= 1 ? 1 : 0));
      });
    };
    return this._act(act);
  };

  P._scale = function (el) {            // screen px per user unit at setup (camera not applied yet)
    try { var m = el.getScreenCTM(), b = this._k(); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / b.k || 1; } catch (e) { return 1; }
  };

  /** WRITE text: the pen writes it line by line (RTL right to left). Multi-line blocks are fine. */
  P.write = function (sel, t0, dur, o) {
    o = o || {};
    var self = this, el = this.$(sel)[0];
    if (!el) throw new Error('hp.js write: no ' + sel);
    this.covered.push(el);
    if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
    var dir = o.dir || getComputedStyle(el).direction, lines = null, total = 0;
    function measure() {
      if (lines) return;
      var bx = el.getBoundingClientRect(), k = bx.width / (el.offsetWidth || bx.width || 1) || 1;
      var range = document.createRange(); range.selectNodeContents(el);
      var rects = Array.prototype.slice.call(range.getClientRects()).filter(function (r) { return r.width > 0 && r.height > 0; });
      rects.sort(function (a, b) { return a.top - b.top; });
      var ls = [];
      rects.forEach(function (r) {
        var mid = (r.top + r.bottom) / 2, L = ls[ls.length - 1];
        if (L && mid >= L.top && mid <= L.bottom) { L.left = Math.min(L.left, r.left); L.right = Math.max(L.right, r.right); L.top = Math.min(L.top, r.top); L.bottom = Math.max(L.bottom, r.bottom); }
        else ls.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      });
      var H = el.offsetHeight || bx.height / k;
      lines = ls.map(function (l, i) {
        var y0 = i ? ((ls[i - 1].bottom + l.top) / 2 - bx.top) / k : 0, y1 = i < ls.length - 1 ? ((l.bottom + ls[i + 1].top) / 2 - bx.top) / k : H;
        return { x: (l.left - bx.left) / k, w: (l.right - l.left) / k, y: y0, h: y1 - y0, cy: ((l.top + l.bottom) / 2 - bx.top) / k, ink: (l.bottom - l.top) / k };
      });
      if (!lines.length) lines = [{ x: 0, w: el.offsetWidth, y: 0, h: H, cy: H / 2, ink: H }];
      total = lines.reduce(function (n, l) { return n + l.w; }, 0); var acc = 0;
      lines.forEach(function (l) { l.p0 = acc / total; acc += l.w; l.p1 = acc / total; });
    }
    measure();
    var act = { kind: 'write', label: typeof sel === 'string' ? sel : '"' + el.textContent.trim().slice(0, 24) + '"', t0: t0, dur: dur, len: total * 1.6 };
    function local(x, y) {                // element-local px -> scene coordinates (follows camera transforms)
      var b = self.box(el), w = el.offsetWidth || 1, h = el.offsetHeight || 1;
      return [b.x + x / w * b.w, b.y + y / h * b.h];
    }
    act.layout = function (a, b) {
      act.a = a; act.b = b;
      return lines.map(function (l) {
        var la = a + (b - a) * l.p0, lb = a + (b - a) * l.p1;
        return { a: la, b: lb, at: function (p) {
          var x = dir === 'rtl' ? l.x + l.w * (1 - easeWrite(p)) : l.x + l.w * easeWrite(p);
          return local(x, l.cy + l.ink * (0.12 + Math.sin(p * 40) * 0.12));
        } };
      });
    };
    act.render = function (t) {
      var st = el.style, p = clamp01((t - act.a) / (act.b - act.a));
      if (p <= 0) { st.opacity = '0'; return; }
      st.opacity = '';
      if (p >= 1) { st.maskImage = 'none'; st.webkitMaskImage = 'none'; return; }
      var img = [], size = [], pos = [], soft = 22;
      lines.forEach(function (l) {
        var q = easeWrite(clamp01((p - l.p0) / ((l.p1 - l.p0) || 1))), w = l.w + 2 * soft;
        if (q >= 1) img.push('linear-gradient(#000,#000)');
        else if (q <= 0) img.push('linear-gradient(transparent,transparent)');
        else { var edge = q * (w + soft) - soft; img.push('linear-gradient(' + (dir === 'rtl' ? 'to left' : 'to right') + ',#000 ' + edge.toFixed(2) + 'px,transparent ' + (edge + soft).toFixed(2) + 'px)'); }
        size.push(w.toFixed(1) + 'px ' + l.h.toFixed(1) + 'px'); pos.push((l.x - soft).toFixed(1) + 'px ' + l.y.toFixed(1) + 'px');
      });
      st.maskImage = st.webkitMaskImage = img.join(',');
      st.maskSize = st.webkitMaskSize = size.join(','); st.maskPosition = st.webkitMaskPosition = pos.join(',');
      st.maskRepeat = st.webkitMaskRepeat = 'no-repeat';
    };
    return this._act(act);
  };

  /** SAY: write a text word by word, each word on its spoken cue (times = local seconds, e.g. S.w(i)). */
  P.say = function (sel, times, o) {
    o = o || {};
    var self = this, el = this.$(sel)[0];
    if (!el) throw new Error('hp.js say: no ' + sel);
    if (!el.__hpSplit) {
      el.innerHTML = el.textContent.trim().split(/\s+/).map(function (w) { return '<span class="hp-w">' + w + '</span>'; }).join(' ');
      el.__hpSplit = true;
    }
    this.covered.push(el);
    var spans = Array.prototype.slice.call(el.querySelectorAll('.hp-w'));
    spans.forEach(function (sp, k) {
      var t = times[Math.min(k, times.length - 1)], next = times[k + 1];
      var want = Math.max(0.18, Math.min(0.7, (sp.offsetWidth || 80) / (o.speed || 900)));
      var d = next !== undefined && next > t ? Math.min(want, Math.max(0.15, next - t - GAP)) : want;
      self.write(sp, t, d, { dir: o.dir });
    });
    return this;
  };

  /** SKETCH: the pen hatches an element in, row by row (zigzag): stock images, stock SVG files, video frames,
   *  photos, complex illustrations, coloured panels. HTML-level elements (img, video, div, an <svg> root) use a
   *  CSS mask; SVG elements inside a drawing use an SVG mask. o.rows (auto), o.dir 'rtl'|'ltr', o.soft px */
  P.sketch = function (sel, t0, dur, o) {
    o = o || {};
    var self = this, el = this.$(sel)[0];
    if (!el) throw new Error('hp.js sketch: no ' + sel);
    this.covered.push(el);
    var isSvgChild = el instanceof SVGElement && !(el instanceof SVGSVGElement);
    var dir = o.dir || 'rtl', bb, cached = null;
    // images and videos may not be loaded yet when the scene is built: measure lazily, once they have a size
    function BB() {
      if (isSvgChild) return bb;
      if (cached) return cached;
      var w = el.offsetWidth, h = el.offsetHeight;
      if ((!h || !w) && el.naturalWidth) { w = w || el.naturalWidth; h = w * el.naturalHeight / el.naturalWidth; }
      if ((!h || !w) && el.videoWidth) { w = w || el.videoWidth; h = w * el.videoHeight / el.videoWidth; }
      var r = { x: 0, y: 0, w: w || 1, h: h || 1 };
      if (w && h) cached = r;
      return r;
    }
    if (isSvgChild) { var g = el.getBBox(); bb = { x: g.x, y: g.y, w: g.width, h: g.height }; }
    var k = isSvgChild ? this._scale(el) : 1, b0 = BB();
    var nr = o.rows || (b0.h > 1 ? Math.max(2, Math.min(9, Math.round(b0.h * k / 110))) : 4);
    var rows = []; for (var i = 0; i < nr; i++) rows.push({ i: i, rtl: (dir === 'rtl') === (i % 2 === 0) });
    function rowGeom(r) { var B = BB(); return { y: B.y + B.h * r.i / nr, h: B.h / nr, x: B.x, w: B.w }; }
    bb = bb || b0;
    var soft = o.soft === undefined ? 26 : o.soft, mrects = null;
    if (isSvgChild) {                       // an SVG mask in the element's own user space
      var svg = el.ownerSVGElement, defs = svg.querySelector('defs') || svg.insertBefore(document.createElementNS(NS, 'defs'), svg.firstChild);
      var m = document.createElementNS(NS, 'mask'), mid = 'hpm' + (++uid);
      m.setAttribute('id', mid); m.setAttribute('maskUnits', 'userSpaceOnUse'); m.setAttribute('maskContentUnits', 'userSpaceOnUse');
      m.setAttribute('x', bb.x - 20); m.setAttribute('y', bb.y - 20); m.setAttribute('width', bb.w + 40); m.setAttribute('height', bb.h + 40);
      mrects = rows.map(function (r) {
        var G = rowGeom(r), re = document.createElementNS(NS, 'rect'); re.setAttribute('y', G.y - 1); re.setAttribute('height', G.h + 2); re.setAttribute('fill', '#fff');
        re.setAttribute('x', bb.x); re.setAttribute('width', 0); m.appendChild(re); return re;
      });
      defs.appendChild(m);
      el.setAttribute('mask', 'url(#' + mid + ')');
    }
    var act = { kind: 'sketch', label: typeof sel === 'string' ? sel : '#' + (el.id || 'image'), t0: t0, dur: dur, len: (bb.w * k) * nr * 0.75 };
    function scene(x, y) {
      if (isSvgChild) return self.pt(el, x, y);
      var b = self.box(el), B = BB(); return [b.x + x / (B.w || 1) * b.w, b.y + y / (B.h || 1) * b.h];
    }
    act.layout = function (a, b) {
      act.a = a; act.b = b;
      return rows.map(function (r, i) {
        r.a = a + (b - a) * i / nr; r.b = a + (b - a) * (i + 1) / nr;
        return { a: r.a, b: r.b, at: function (p) {
          var G = rowGeom(r), x = r.rtl ? G.x + G.w * (1 - p) : G.x + G.w * p;
          return scene(x, G.y + G.h * (0.5 + 0.32 * Math.sin(p * 46)));
        } };
      });
    };
    act.render = function (t) {
      var p = clamp01((t - act.a) / (act.b - act.a));
      if (isSvgChild) {
        rows.forEach(function (r, i) {
          var G = rowGeom(r), q = clamp01((t - r.a) / (r.b - r.a)), w = G.w * q;
          mrects[i].setAttribute('width', w.toFixed(2)); mrects[i].setAttribute('x', (r.rtl ? G.x + G.w - w : G.x).toFixed(2));
        });
        if (p >= 1) el.removeAttribute('mask'); else if (!el.getAttribute('mask')) el.setAttribute('mask', 'url(#' + mrects[0].parentNode.id + ')');
        return;
      }
      var st = el.style;
      if (p <= 0) { st.opacity = '0'; return; }
      st.opacity = '';
      if (p >= 1) { st.maskImage = st.webkitMaskImage = 'none'; return; }
      var img = [], size = [], pos = [], B = BB(), w = B.w + 2 * soft;
      rows.forEach(function (r) {
        var G = rowGeom(r), q = clamp01((t - r.a) / (r.b - r.a));
        if (q >= 1) img.push('linear-gradient(#000,#000)');
        else if (q <= 0) img.push('linear-gradient(transparent,transparent)');
        else { var edge = q * (w + soft) - soft; img.push('linear-gradient(' + (r.rtl ? 'to left' : 'to right') + ',#000 ' + edge.toFixed(1) + 'px,transparent ' + (edge + soft).toFixed(1) + 'px)'); }
        size.push(w.toFixed(1) + 'px ' + (G.h + 2).toFixed(1) + 'px'); pos.push((-soft).toFixed(1) + 'px ' + (G.y - 1).toFixed(1) + 'px');
      });
      st.maskImage = st.webkitMaskImage = img.join(','); st.maskSize = st.webkitMaskSize = size.join(',');
      st.maskPosition = st.webkitMaskPosition = pos.join(','); st.maskRepeat = st.webkitMaskRepeat = 'no-repeat';
    };
    return this._act(act);
  };

  // ------------------------------------------------------------------ the hand (one 2D sprite, never re-posed)
  P._hand = function () {
    var H = window.HP_HAND;
    if (!H) throw new Error('hp.js: no HP_HAND (shared/hand.js)');
    var img = document.createElement('img'), s = H.scale || 0.8;
    img.className = 'hp-hand'; img.src = H.src; img.alt = ''; img.setAttribute('data-layout-ignore', ''); img.setAttribute('data-hp-static', '');
    img.style.cssText = 'position:absolute;left:0;top:0;width:' + (H.w * s) + 'px;height:' + (H.h * s) + 'px;transform-origin:' + (H.tipX * s) + 'px ' + (H.tipY * s) + 'px;' +
      'pointer-events:none;z-index:900;opacity:0;filter:drop-shadow(14px 22px 16px rgba(0,0,0,.28));will-change:transform';
    this.root.appendChild(img); this.handEl = img; this.handCfg = H; return img;
  };
  P._renderHand = function (t) {
    var segs = this.handSegs; if (!segs.length) return;
    var el = this.handEl || this._hand(), H = this.handCfg, s = H.scale || 0.8;
    var lead = 0.3, tail = 0.4, join = 0.8, pos = null, off = [this.W * 0.8, this.H + 280];
    for (var i = 0; i < segs.length; i++) {
      var g = segs[i], pv = segs[i - 1], nx = segs[i + 1];
      if (t >= g.a && t <= g.b) { pos = g.at(clamp01((t - g.a) / ((g.b - g.a) || 1))); break; }
      if (t < g.a && t >= g.a - lead && (!pv || pv.b < g.a - join)) {
        var p0 = g.at(0), kq = easeFn('power2.out')(clamp01((t - (g.a - lead)) / lead));
        pos = p0 && [lerp(off[0], p0[0], kq), lerp(off[1], p0[1], kq)]; break;
      }
      if (t > g.b && nx && nx.a - g.b <= join && t < nx.a) {
        var e = g.at(1), st = nx.at(0), kk = easeFn('power1.inOut')(clamp01((t - g.b) / (nx.a - g.b)));
        pos = e && st && [lerp(e[0], st[0], kk), lerp(e[1], st[1], kk) - Math.sin(kk * Math.PI) * 22]; break;
      }
      if (t > g.b && t <= g.b + tail && (!nx || nx.a - g.b > join)) {
        var e2 = g.at(1), k2 = easeFn('power2.in')(clamp01((t - g.b) / tail));
        pos = e2 && [lerp(e2[0], off[0], k2), lerp(e2[1], off[1], k2)]; break;
      }
    }
    if (!pos) { el.style.opacity = 0; return; }
    el.style.opacity = 1;
    el.style.transform = 'translate(' + (pos[0] - H.tipX * s).toFixed(2) + 'px,' + (pos[1] - H.tipY * s).toFixed(2) + 'px) rotate(' + ((H.rotate || 0) + Math.sin(t * 5.3) * 1.6).toFixed(2) + 'deg)';
  };

  // ------------------------------------------------------------------ camera (the board can be big; the camera travels)
  P.camera = function (rigSel, keys, o) {
    o = o || {};
    var rig = this.$(rigSel)[0], W = this.W, H = this.H;
    if (!rig) throw new Error('hp.js camera: no ' + rigSel);
    var layers = Array.prototype.slice.call(rig.querySelectorAll('[data-depth]')).map(function (el) {
      el.style.transformOrigin = (W / 2) + 'px ' + (H / 2) + 'px'; return { el: el, d: parseFloat(el.getAttribute('data-depth')) };
    });
    keys = keys.slice().sort(function (a, b) { return a.t - b.t; });
    function state(t) {
      var prev = { x: 0, y: 0, z: 1, r: 0, t: 0 };
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], nx = {};
        ['x', 'y', 'z', 'r'].forEach(function (p) { nx[p] = k[p] === undefined || k[p] === null ? prev[p] : k[p]; });
        if (t <= k.t) {
          var p = k.t > prev.t ? easeFn(k.ease || 'power2.inOut')(clamp01((t - prev.t) / (k.t - prev.t))) : 1;
          return { x: lerp(prev.x, nx.x, p), y: lerp(prev.y, nx.y, p), z: lerp(prev.z, nx.z, p), r: lerp(prev.r, nx.r, p) };
        }
        prev = { x: nx.x, y: nx.y, z: nx.z, r: nx.r, t: k.t };
      }
      return prev;
    }
    this.drive(function (t) {
      var c = state(t);
      layers.forEach(function (L) {
        var d = L.d, s = 1 + (c.z - 1) * d;
        L.el.style.transform = 'translate(' + (-c.x * d).toFixed(2) + 'px,' + (-c.y * d).toFixed(2) + 'px) scale(' + s.toFixed(4) + ') rotate(' + (c.r * d).toFixed(3) + 'deg)';
      });
    });
    return this;
  };

  // ------------------------------------------------------------------ motion of things already drawn, and effects
  P.follow = function (sel, pathSel, t0, dur, o) {
    o = o || {};
    var self = this, el = this.$(sel)[0], path = this.$(pathSel)[0], ez = easeFn(o.ease || 'power1.inOut'), len = path.getTotalLength();
    this.drive(function (t) {
      var p = ez(clamp01((t - t0) / dur)), a = path.getPointAtLength(len * p), b = path.getPointAtLength(Math.min(len, len * p + 1));
      var A = self.pt(path, a.x, a.y), B = self.pt(path, b.x, b.y), ang = Math.atan2(B[1] - A[1], B[0] - A[0]) * 180 / Math.PI;
      el.style.transform = 'translate(' + (A[0] - (el.offsetWidth || 0) / 2).toFixed(2) + 'px,' + (A[1] - (el.offsetHeight || 0) / 2).toFixed(2) + 'px)' + (o.rotate ? ' rotate(' + ang.toFixed(2) + 'deg)' : '');
    });
    return this;
  };
  P.shake = function (sel, t0, dur, amp, o) {
    var els = this.$(sel), seed = (o && o.seed) || 11;
    this.drive(function (t) {
      var p = (t - t0) / dur, v = '';
      if (p > 0 && p < 1) { var R = rng(seed + Math.floor(t * 30)), k = amp * (1 - p); v = 'translate(' + ((R() - 0.5) * 2 * k).toFixed(2) + 'px,' + ((R() - 0.5) * 2 * k).toFixed(2) + 'px)'; }
      els.forEach(function (el) { el.style.transform = v; });
    });
    return this;
  };
  /** effects are not drawn elements: their container must carry data-hp-fx (the audit lists them as effects) */
  P.particles = function (boxSel, t0, dur, o) {
    o = o || {};
    var box = this.$(boxSel)[0], R = rng(o.seed || 7), n = o.count || 30, area = o.area || [0, 0, this.W, this.H], size = o.size || [3, 8], life = o.life || [1.2, 2.6], ps = [];
    if (!box.hasAttribute('data-hp-fx')) throw new Error('hp.js particles: ' + boxSel + ' needs data-hp-fx');
    for (var i = 0; i < n; i++) {
      var d = document.createElement('i'), sz = lerp(size[0], size[1], R());
      d.style.cssText = 'position:absolute;left:0;top:0;width:' + sz + 'px;height:' + sz + 'px;border-radius:50%;background:' + (o.color || '#fff') + ';opacity:0;pointer-events:none;';
      box.appendChild(d);
      ps.push({ el: d, x: area[0] + R() * area[2], y: area[1] + R() * area[3], born: t0 + R() * Math.max(0.01, dur - life[0]), life: lerp(life[0], life[1], R()), dx: (R() - 0.5) * (o.drift || 60), dy: -(o.rise || 120) * (0.6 + R() * 0.8), ph: R() * 6.28 });
    }
    this.drive(function (t) {
      ps.forEach(function (p) {
        var age = (t - p.born) / p.life;
        if (age < 0 || age > 1) { p.el.style.opacity = 0; return; }
        p.el.style.opacity = (Math.sin(age * Math.PI) * (o.opacity || 0.8)).toFixed(3);
        p.el.style.transform = 'translate(' + (p.x + p.dx * age + Math.sin(p.ph + age * 6) * 6).toFixed(1) + 'px,' + (p.y + p.dy * age).toFixed(1) + 'px)';
      });
    });
    return this;
  };

  // ------------------------------------------------------------------ scheduler + audit + finish
  P._schedule = function () {
    var acts = this.acts.slice().sort(function (a, b) { return a.t0 - b.t0 || a.seq - b.seq; }), self = this, prevB = -1e9;
    acts.forEach(function (act, i) {
      var minDur = Math.max(0.12, act.len / MAX_SPEED);
      var a = Math.max(act.t0, prevB + GAP), b = a + Math.max(act.dur, 0.12);
      var nx = acts[i + 1];
      if (nx && nx.t0 - GAP < b) b = Math.max(a + minDur, nx.t0 - GAP);     // the next word wins: finish faster
      if (a - act.t0 > 0.25) self.report.delays.push({ label: act.label, by: +(a - act.t0).toFixed(2) });
      var sp = act.len / Math.max(0.01, b - a);
      if (sp > 3600) self.report.rushed.push({ label: act.label, pxs: Math.round(sp) });
      if (b > self.dur - 0.05) { b = Math.max(a + 0.1, self.dur - 0.05); }
      act.a = a; act.b = b; prevB = b;
      self.handSegs = self.handSegs.concat(act.layout(a, b));
      self.drive(act.render);
    });
    this.handSegs.sort(function (a, b) { return a.a - b.a; });
  };
  P._audit = function () {
    var self = this, bad = [];
    var cand = Array.prototype.slice.call(this.root.querySelectorAll(SHAPES + ',image,text,img,video,canvas,p,h1,h2,h3,h4,span,div,li,b,i,em,strong'));
    cand.forEach(function (el) {
      if (el.closest(NON_VISUAL) || el.closest('[data-hp-static],[data-hp-fx]') || el.hasAttribute('data-hp-outline') || el === self.handEl) return;
      if (self.covered.some(function (c) { return c === el || c.contains(el); })) return;
      var tag = el.tagName.toLowerCase();
      if (/^(p|h1|h2|h3|h4|span|div|li|b|i|em|strong)$/.test(tag)) {         // HTML: only text-bearing or painted boxes count
        var txt = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); });
        var cs = getComputedStyle(el), painted = (cs.backgroundImage !== 'none' || (cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) || parseFloat(cs.borderTopWidth) > 0);
        var hasKids = el.querySelector('img,video,canvas,svg,p,h1,h2,h3,span,div');
        if (!txt && !(painted && !hasKids)) return;
      }
      if (tag === 'svg') return;
      var cs2 = getComputedStyle(el);
      if (cs2.display === 'none') return;      // (visibility is inherited from the host, which Hyperframes hides until the scene plays)
      bad.push('#' + (el.id || '') + '<' + tag + (el.getAttribute('class') ? '.' + el.getAttribute('class').split(' ')[0] : '') + '>');
    });
    this.report.undrawn = bad;
    console.log('[hp-audit] ' + this.id + ': checked ' + cand.length + ' elements, ' + this.covered.length + ' pen targets, ' + bad.length + ' undrawn');
    if (bad.length) console.error('[hp-audit] ' + this.id + ': ' + bad.length + ' element(s) appear without the pen: ' + bad.slice(0, 12).join(' ') + (bad.length > 12 ? ' …' : '') + ' — draw/write/sketch them, or mark the drawing surface data-hp-static');
    this.report.delays.forEach(function (d) { (d.by > 1.0 ? console.error : console.warn)('[hp-pen] ' + self.id + ': ' + d.label + ' starts ' + d.by + 's after its cue (the pen was busy)'); });
    this.report.rushed.forEach(function (r) { (r.pxs > 6000 ? console.error : console.warn)('[hp-pen] ' + self.id + ': ' + r.label + ' is rushed (' + r.pxs + ' px/s): give it more time or split it'); });
    window.__hpReport = window.__hpReport || {}; window.__hpReport[this.id] = this.report;
  };
  P.render = function (t) {
    for (var i = 0; i < this.drivers.length; i++) this.drivers[i](t);
    this._renderHand(t);
  };
  P.done = function () {
    var self = this, cur = 0, clock = {};
    this._schedule();
    this._audit();
    Object.defineProperty(clock, 't', { get: function () { return cur; }, set: function (v) { cur = v; self.render(v); } });
    this.tl.fromTo(clock, { t: 0 }, { t: this.dur, duration: this.dur, ease: 'none' }, 0);
    this.render(0);
    window.__timelines = window.__timelines || {};
    window.__timelines[this.id] = this.tl;
    return this.tl;
  };

  window.HP = { scene: function (id) { return new Scene(id); }, rng: rng, ease: easeFn, version: '2.0' };
})();
