// ==UserScript==
// @name         Chess.com Zugpfeile
// @namespace    nanda.chess.arrows
// @version      2.0
// @description  Pfeile auf dem Chess.com-Brett: Auto-Löschen nach Zügen, Einrasten auf erlaubte Felder, alle Züge per Antippen
// @match        https://www.chess.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
// Schachpfeile – Zeichenebene für das chess.com-Brett (liest die Stellung aus der Webseite)
(function () {
  'use strict';
  if (window.__npf) return;
  window.__npf = true;

  // ---------- Einstellungen ----------
  const COLORS = ['#ffaa00', '#9fcf3f', '#f42a32', '#48c1f9']; // Orange, Grün, Rot, Blau
  const NS = 'http://www.w3.org/2000/svg';
  const SQ = 12.5;                 // Feldgröße in SVG-Einheiten (Brett = 100 x 100)
  const SHAFT = 2.6, HEAD_LEN = 4.6, HEAD_W = 6.4;

  const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) {} };

  let colorIdx = 0;
  let drawMode = false;
  let autoClear = load('npf_auto', true);   // nach jedem Zug löschen
  let snap = load('npf_snap', true);        // auf erlaubte Felder einrasten

  let board = null, svg = null, layer = null, previewLayer = null;
  const marks = new Map();   // Schlüssel -> {type:'a'|'s', from:{c,r}, to:{c,r}, sq:{c,r}, color}
  let drag = null;           // laufender Zug mit dem Finger
  let lastSig = null, lastFlip = null;

  // ---------- Bedienknöpfe ----------
  const style = document.createElement('style');
  style.textContent = `
    #npf-panel{position:fixed;right:8px;bottom:120px;z-index:2147483647;display:flex;flex-direction:column;gap:7px}
    #npf-panel button{width:44px;height:44px;border-radius:50%;border:2px solid #fff3;background:#262421e6;color:#fff;
      font-size:19px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px #0008;padding:0;
      -webkit-tap-highlight-color:transparent;font-family:sans-serif}
    #npf-panel button.on{background:#81b64c;border-color:#fff}
    #npf-panel .dot{width:20px;height:20px;border-radius:50%}
    #npf-panel .txt{font-size:10px;font-weight:700}`;
  document.head.appendChild(style);

  const panel = document.createElement('div');
  panel.id = 'npf-panel';
  panel.innerHTML = `
    <button id="npf-draw">✏️</button>
    <button id="npf-color"><span class="dot"></span></button>
    <button id="npf-snap" class="txt">ZIEL</button>
    <button id="npf-auto" class="txt">AUTO</button>
    <button id="npf-clear">🗑️</button>`;
  document.body.appendChild(panel);
  const $ = (id) => panel.querySelector(id);

  function updateUI() {
    $('#npf-draw').classList.toggle('on', drawMode);
    $('#npf-snap').classList.toggle('on', snap);
    $('#npf-auto').classList.toggle('on', autoClear);
    $('.dot').style.background = COLORS[colorIdx];
    if (svg) {
      svg.style.pointerEvents = drawMode ? 'auto' : 'none';
      svg.style.touchAction = drawMode ? 'none' : 'auto';
    }
  }
  $('#npf-draw').onclick = () => { drawMode = !drawMode; updateUI(); };
  $('#npf-color').onclick = () => { colorIdx = (colorIdx + 1) % COLORS.length; updateUI(); };
  $('#npf-snap').onclick = () => { snap = !snap; store('npf_snap', snap); updateUI(); };
  $('#npf-auto').onclick = () => { autoClear = !autoClear; store('npf_auto', autoClear); updateUI(); };
  $('#npf-clear').onclick = () => { marks.clear(); render(); };

  // ---------- Stellung lesen ----------
  // chess.com: jede Figur hat Klassen wie "piece wn square-72" (wn = weißer Springer, Spalte 7 = g, Reihe 2)
  function readPosition() {
    const pos = {};
    board.querySelectorAll('.piece').forEach((p) => {
      const c = p.getAttribute('class') || '';
      const s = c.match(/square-(\d)(\d)/);
      const t = c.match(/\b([wb][pnbrqk])\b/);
      if (s && t) pos[s[1] + s[2]] = t[1];
    });
    return pos;
  }
  const flipped = () => board.classList.contains('flipped');

  // Bildschirmfeld (c = Spalte von links, r = Reihe von oben)  <->  Brettfeld (x = a..h als 1..8, y = Reihe 1..8)
  const toBoard = (c, r) => (flipped() ? { x: 8 - c, y: r + 1 } : { x: c + 1, y: 8 - r });
  const toScreen = (x, y) => (flipped() ? { c: 8 - x, r: y - 1 } : { c: x - 1, r: 8 - y });

  // ---------- Zugregeln (ohne Schach-Prüfung) ----------
  function movesFrom(x, y, pos) {
    const piece = pos['' + x + y];
    if (!piece) return null;
    const color = piece[0], type = piece[1];
    const at = (a, b) => pos['' + a + b];
    const inside = (a, b) => a >= 1 && a <= 8 && b >= 1 && b <= 8;
    const out = [];
    const slide = (dirs) => dirs.forEach(([dx, dy]) => {
      let a = x + dx, b = y + dy;
      while (inside(a, b)) {
        const o = at(a, b);
        if (!o) out.push({ x: a, y: b });
        else { if (o[0] !== color) out.push({ x: a, y: b }); break; }
        a += dx; b += dy;
      }
    });
    const step = (dirs) => dirs.forEach(([dx, dy]) => {
      const a = x + dx, b = y + dy;
      if (!inside(a, b)) return;
      const o = at(a, b);
      if (!o || o[0] !== color) out.push({ x: a, y: b });
    });
    const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

    if (type === 'r') slide(STRAIGHT);
    else if (type === 'b') slide(DIAG);
    else if (type === 'q') slide(STRAIGHT.concat(DIAG));
    else if (type === 'n') step([[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]);
    else if (type === 'k') {
      step(STRAIGHT.concat(DIAG));
      const home = color === 'w' ? 1 : 8;
      if (x === 5 && y === home) {   // Rochade (vereinfacht: Felder frei, Turm steht)
        if (!at(6, home) && !at(7, home) && at(8, home) === color + 'r') out.push({ x: 7, y: home });
        if (!at(4, home) && !at(3, home) && !at(2, home) && at(1, home) === color + 'r') out.push({ x: 3, y: home });
      }
    } else if (type === 'p') {
      const dir = color === 'w' ? 1 : -1, startRow = color === 'w' ? 2 : 7;
      if (inside(x, y + dir) && !at(x, y + dir)) {
        out.push({ x: x, y: y + dir });
        if (y === startRow && !at(x, y + 2 * dir)) out.push({ x: x, y: y + 2 * dir });
      }
      [-1, 1].forEach((dx) => {
        const o = at(x + dx, y + dir);
        if (o && o[0] !== color) out.push({ x: x + dx, y: y + dir });
      });
    }
    return out.map((m) => toScreen(m.x, m.y));
  }

  // ---------- Zeichnen ----------
  const center = (s) => ({ x: s.c * SQ + SQ / 2, y: s.r * SQ + SQ / 2 });
  function el(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function drawArrow(parent, from, to, color) {
    const a = center(from), b = center(to);
    const dc = to.c - from.c, dr = to.r - from.r;
    const knight = (Math.abs(dc) === 1 && Math.abs(dr) === 2) || (Math.abs(dc) === 2 && Math.abs(dr) === 1);
    let pts = [a, b];
    if (knight) pts = [a, Math.abs(dr) === 2 ? { x: a.x, y: b.y } : { x: b.x, y: a.y }, b];

    const p = pts[pts.length - 2];
    const len = Math.hypot(b.x - p.x, b.y - p.y);
    const u = { x: (b.x - p.x) / len, y: (b.y - p.y) / len };
    const n = { x: -u.y, y: u.x };
    const base = { x: b.x - u.x * HEAD_LEN, y: b.y - u.y * HEAD_LEN };
    const shaft = pts.slice(0, -1).concat([base]).map((q) => q.x + ',' + q.y).join(' ');
    const head = [b,
      { x: base.x + n.x * HEAD_W / 2, y: base.y + n.y * HEAD_W / 2 },
      { x: base.x - n.x * HEAD_W / 2, y: base.y - n.y * HEAD_W / 2 }].map((q) => q.x + ',' + q.y).join(' ');

    const g = el('g', { opacity: '0.8' });
    g.appendChild(el('polyline', { points: shaft, fill: 'none', stroke: color, 'stroke-width': SHAFT,
      'stroke-linejoin': 'miter', 'stroke-linecap': 'butt' }));
    g.appendChild(el('polygon', { points: head, fill: color }));
    parent.appendChild(g);
  }

  function render() {
    if (!layer) return;
    layer.innerHTML = '';
    for (const m of marks.values()) if (m.type === 's')
      layer.appendChild(el('rect', { x: m.sq.c * SQ, y: m.sq.r * SQ, width: SQ, height: SQ, fill: m.color, opacity: '0.5' }));
    for (const m of marks.values()) if (m.type === 'a') drawArrow(layer, m.from, m.to, m.color);
  }

  const arrowKey = (f, t) => 'a' + f.c + f.r + t.c + t.r;
  function toggleArrow(f, t, color) {
    const k = arrowKey(f, t), ex = marks.get(k);
    if (ex && ex.color === color) marks.delete(k);
    else marks.set(k, { type: 'a', from: f, to: t, color });
  }

  // ---------- Eingabe ----------
  function pointerCell(e) {
    const rc = svg.getBoundingClientRect();
    const px = ((e.clientX - rc.left) / rc.width) * 100, py = ((e.clientY - rc.top) / rc.height) * 100;
    const clamp = (v) => Math.max(0, Math.min(7, v));
    return { px, py, cell: { c: clamp(Math.floor(px / SQ)), r: clamp(Math.floor(py / SQ)) } };
  }

  // Ziel bestimmen: mit Einrasten das erlaubte Feld, das dem Finger am nächsten ist
  function target(e) {
    const p = pointerCell(e);
    if (p.cell.c === drag.start.c && p.cell.r === drag.start.r) return null;
    if (!drag.legal) return p.cell;
    let best = null, bestD = Infinity;
    drag.legal.forEach((m) => {
      const z = center(m), d = Math.hypot(z.x - p.px, z.y - p.py);
      if (d < bestD) { bestD = d; best = m; }
    });
    return best;
  }

  function onDown(e) {
    if (!drawMode) return;
    e.preventDefault(); e.stopPropagation();
    svg.setPointerCapture(e.pointerId);
    const start = pointerCell(e).cell;
    const b = toBoard(start.c, start.r);
    const legal = snap ? movesFrom(b.x, b.y, readPosition()) : null;   // null = leeres Feld oder Einrasten aus
    drag = { start, legal, hasPiece: !!readPosition()['' + b.x + b.y], color: COLORS[colorIdx] };
  }
  function onMove(e) {
    if (!drag) return;
    e.preventDefault();
    previewLayer.innerHTML = '';
    const t = target(e);
    if (t) drawArrow(previewLayer, drag.start, t, drag.color);
  }
  function onUp(e) {
    if (!drag) return;
    e.preventDefault();
    previewLayer.innerHTML = '';
    const t = target(e);
    const s = drag.start;
    if (!t) {
      // Antippen
      if (drag.hasPiece && drag.legal) {
        // Figur angetippt -> alle Züge zeigen bzw. wieder entfernen
        const all = drag.legal.map((m) => arrowKey(s, m));
        const shown = all.length && all.every((k) => marks.has(k));
        drag.legal.forEach((m) => {
          const k = arrowKey(s, m);
          if (shown) marks.delete(k);
          else marks.set(k, { type: 'a', from: s, to: m, color: drag.color });
        });
      } else {
        // leeres Feld (oder Einrasten aus) -> Feld markieren
        const k = 's' + s.c + s.r, ex = marks.get(k);
        if (ex && ex.color === drag.color) marks.delete(k);
        else marks.set(k, { type: 's', sq: s, color: drag.color });
      }
    } else {
      toggleArrow(s, t, drag.color);
    }
    drag = null;
    render();
  }

  // ---------- Brett finden ----------
  function attach() {
    const b = document.querySelector('wc-chess-board, chess-board');
    if (!b) return;
    if (b === board && svg && svg.isConnected) return;
    board = b;
    if (getComputedStyle(board).position === 'static') board.style.position = 'relative';
    svg = el('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none' });
    Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
      zIndex: '60', pointerEvents: 'none' });
    layer = el('g', {}); previewLayer = el('g', {});
    svg.appendChild(layer); svg.appendChild(previewLayer);
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', () => { drag = null; previewLayer.innerHTML = ''; });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    board.appendChild(svg);
    marks.clear(); lastSig = null; lastFlip = null;
    updateUI(); render();
  }

  // ---------- Dauerüberwachung ----------
  setInterval(() => {
    attach();
    if (!board) return;
    const f = flipped();
    if (lastFlip !== null && f !== lastFlip) { marks.clear(); render(); }
    lastFlip = f;
    const pos = readPosition();
    const sig = Object.keys(pos).sort().map((k) => k + pos[k]).join('|');
    if (autoClear && lastSig !== null && sig !== lastSig && marks.size) { marks.clear(); render(); }
    lastSig = sig;
  }, 250);

  updateUI();
})();
