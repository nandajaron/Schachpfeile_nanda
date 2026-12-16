// ==UserScript==
// @name         Chess.com Zugpfeile
// @namespace    nanda.chess.arrows
// @version      3.0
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
  const COLORS = ['#ffaa00', '#9fcf3f', '#f42a32', '#48c1f9']; // Orange, Grün, Rot, Blau (eigene Pfeile)
  const OPP_COLOR = '#f42a32';    // Züge des Gegners: rot
  const MY_COLOR = '#48c1f9';     // eigene Züge: blau
  const NS = 'http://www.w3.org/2000/svg';
  const SQ = 12.5;                // Feldgröße in SVG-Einheiten (Brett = 100 x 100)
  const SHAFT = 2.6, HEAD_LEN = 4.6, HEAD_W = 6.4;

  const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) {} };

  let colorIdx = 0;
  let drawMode = false;
  let autoClear = load('npf_auto', true);   // eigene Pfeile nach jedem Zug löschen
  let snap = load('npf_snap', true);        // auf erlaubte Felder einrasten
  let lock = load('npf_lock', true);        // Seite nicht scrollen, wenn ein Brett da ist
  let showOpp = false;                      // alle Züge des Gegners anzeigen
  let showMine = false;                     // alle eigenen Züge anzeigen

  let board = null, svg = null, autoLayer = null, layer = null, previewLayer = null;
  const marks = new Map();   // eigene Markierungen: {type:'a'|'s', from, to, sq, color}
  let drag = null;
  let lastSig = null, lastAutoSig = null;

  // ---------- Bedienleiste (waagrecht, unten in der Mitte) ----------
  const style = document.createElement('style');
  style.textContent = `
    #npf-panel{position:fixed;left:50%;transform:translateX(-50%);bottom:10px;z-index:2147483647;
      display:flex;flex-direction:row;gap:4px;padding:4px;max-width:98vw;border-radius:26px;background:#1d1b19d9;box-shadow:0 2px 10px #000a}
    #npf-panel button{width:36px;height:36px;border-radius:50%;border:2px solid #fff3;background:#3a3734;color:#fff;
      font-size:17px;display:flex;align-items:center;justify-content:center;padding:0;flex:none;
      -webkit-tap-highlight-color:transparent;font-family:sans-serif}
    #npf-panel button.on{background:#81b64c;border-color:#fff}
    #npf-panel #npf-opp.on{background:${OPP_COLOR}}
    #npf-panel #npf-mine.on{background:${MY_COLOR}}
    #npf-panel .dot{width:18px;height:18px;border-radius:50%}
    #npf-panel .txt{font-size:9px;font-weight:700;line-height:1}
    #npf-panel #npf-diag-btn{font-size:16px}
    #npf-panel #npf-diag-btn.warn{background:#e0a800;color:#000}
    html,body{overflow-x:hidden!important;overscroll-behavior:none!important}
    html.npf-lock,html.npf-lock body{overflow:hidden!important;touch-action:none}`;
  document.head.appendChild(style);

  const panel = document.createElement('div');
  panel.id = 'npf-panel';
  panel.innerHTML = `
    <button id="npf-draw" title="Zeichnen">✏️</button>
    <button id="npf-color" title="Farbe"><span class="dot"></span></button>
    <button id="npf-opp" class="txt" title="Alle Züge des Gegners">GEG-<br>NER</button>
    <button id="npf-mine" class="txt" title="Alle meine Züge">ICH</button>
    <button id="npf-snap" class="txt" title="Einrasten">ZIEL</button>
    <button id="npf-auto" class="txt" title="Nach Zug löschen">AUTO</button>
    <button id="npf-lock" title="Scrollen sperren">🔒</button>
    <button id="npf-clear" title="Alles löschen">🗑️</button>
    <button id="npf-diag-btn" class="txt" title="Diagnose">?</button>`;
  document.body.appendChild(panel);
  const $ = (id) => panel.querySelector(id);

  function updateUI() {
    $('#npf-draw').classList.toggle('on', drawMode);
    $('#npf-snap').classList.toggle('on', snap);
    $('#npf-auto').classList.toggle('on', autoClear);
    $('#npf-opp').classList.toggle('on', showOpp);
    $('#npf-mine').classList.toggle('on', showMine);
    $('#npf-opp').style.opacity = $('#npf-mine').style.opacity = helpAllowed() ? '1' : '0.35';
    $('#npf-lock').classList.toggle('on', lock);
    $('#npf-lock').textContent = lock ? '🔒' : '🔓';
    $('.dot').style.background = COLORS[colorIdx];
    document.documentElement.classList.toggle('npf-lock', lock && !!board && board.isConnected);
    if (svg) {
      svg.style.pointerEvents = drawMode ? 'auto' : 'none';
      svg.style.touchAction = drawMode ? 'none' : 'auto';
    }
  }
  $('#npf-draw').onclick = () => { drawMode = !drawMode; updateUI(); };
  $('#npf-color').onclick = () => { colorIdx = (colorIdx + 1) % COLORS.length; updateUI(); };
  function blocked() {
    if (helpAllowed()) return false;
    alert('GEGNER und ICH gehen nur gegen Bots, in der Analyse und bei Rätseln.\n\n'
      + 'In Partien gegen Menschen ist so eine Hilfe bei chess.com verboten und kann zur Sperre deines Accounts führen.');
    return true;
  }
  $('#npf-opp').onclick = () => { if (blocked()) return; showOpp = !showOpp; lastAutoSig = null; updateUI(); renderAuto(); };
  $('#npf-mine').onclick = () => { if (blocked()) return; showMine = !showMine; lastAutoSig = null; updateUI(); renderAuto(); };
  $('#npf-snap').onclick = () => { snap = !snap; store('npf_snap', snap); updateUI(); };
  $('#npf-auto').onclick = () => { autoClear = !autoClear; store('npf_auto', autoClear); updateUI(); };
  $('#npf-lock').onclick = () => {
    lock = !lock; store('npf_lock', lock);
    if (lock && board && board.scrollIntoView) board.scrollIntoView({ block: 'center' });
    updateUI();
  };
  $('#npf-diag-btn').onclick = () => { if (board) diagnose(); else alert('Kein Schachbrett auf dieser Seite gefunden.'); };
  $('#npf-clear').onclick = () => {
    marks.clear(); showOpp = false; showMine = false; lastAutoSig = null;
    updateUI(); render(); renderAuto();
  };

  // ---------- Fair Play ----------
  // Alle Züge einblenden ist in Partien gegen Menschen auf chess.com nicht erlaubt.
  const ALLOWED = /^\/(play\/computer|computer|analysis|puzzles?|lessons?|practice|drills|explorer|learn|classroom|play\/coach)/;
  const helpAllowed = () => ALLOWED.test(location.pathname);

  // ---------- Stellung lesen ----------
  // Figuren werden breit gesucht: im Brett, in seinem Shadow-DOM und notfalls in der ganzen Seite.
  // Jede Figur wird über ihre echte Lage auf dem Bildschirm einem Feld zugeordnet
  // (c = Spalte von links 0..7, r = Reihe von oben 0..7). Typ z. B. "wn" = weißer Springer.
  const TYPE_RE = /(?:^|[^a-z])([wb][pnbrqk])(?:[^a-z]|$)/;
  function pieceType(p) {
    const cls = (p.getAttribute('class') || '');
    let t = cls.match(/\b([wb][pnbrqk])\b/);
    if (t) return t[1];
    for (const a of ['data-piece', 'data-type', 'piece', 'aria-label', 'alt', 'href', 'xlink:href', 'src']) {
      const v = (p.getAttribute(a) || '').toLowerCase();
      if (!v) continue;
      t = v.match(/\/([wb][pnbrqk])\.(png|svg|webp)/) || v.match(TYPE_RE);
      if (t) return t[1];
      const m = v.match(/(white|black)\s*(pawn|knight|bishop|rook|queen|king)/);
      if (m) return (m[1] === 'white' ? 'w' : 'b') + { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' }[m[2]];
    }
    const bg = (getComputedStyle(p).backgroundImage || '');
    t = bg.match(/\/([wb][pnbrqk])\.(png|svg|webp)/);
    return t ? t[1] : null;
  }

  function candidates() {
    const roots = [board];
    if (board.shadowRoot) roots.push(board.shadowRoot);
    const list = [];
    const sel = '.piece, [class*="piece"], [data-piece], img, use, image';
    roots.forEach((r) => r.querySelectorAll(sel).forEach((e) => list.push(e)));
    if (!list.length) document.querySelectorAll('.piece, [class*="piece"], [data-piece]').forEach((e) => list.push(e));
    return list;
  }

  // Ausrichtung über die Randbeschriftung (1..8 / a..h) des Bretts erkennen
  function coordFlip() {
    const texts = Array.from(board.querySelectorAll('svg text, .coordinate, [class*="coord"]'));
    const find = (t) => texts.find((e) => (e.textContent || '').trim() === t);
    const t1 = find('1'), t8 = find('8');
    if (t1 && t8) return t8.getBoundingClientRect().top > t1.getBoundingClientRect().top;
    const ta = find('a'), th = find('h');
    if (ta && th) return ta.getBoundingClientRect().left > th.getBoundingClientRect().left;
    return null;
  }

  // chess.com-Brett kennt die Stellung intern als FEN (auch wenn es als Canvas-Bild gezeichnet wird)
  function readFromGame() {
    const g = board.game;
    if (!g || typeof g.getFEN !== 'function') return null;
    let fen;
    try { fen = g.getFEN(); } catch (e) { return null; }
    if (!fen || typeof fen !== 'string') return null;
    let flipped = null;
    try { const o = g.getOptions && g.getOptions(); if (o && typeof o.flipped === 'boolean') flipped = o.flipped; } catch (e) {}
    if (flipped === null) try {
      const pa = g.getPlayingAs && g.getPlayingAs();
      if (pa === 2 || pa === 'black' || pa === 'b') flipped = true;
      else if (pa === 1 || pa === 'white' || pa === 'w') flipped = false;
    } catch (e) {}
    if (flipped === null) flipped = coordFlip();
    if (flipped === null) flipped = board.classList.contains('flipped');
    const pos = {};
    let found = 0;
    fen.split(' ')[0].split('/').forEach((row, i) => {
      const y = 8 - i;
      let x = 1;
      for (const ch of row) {
        if (/\d/.test(ch)) { x += +ch; continue; }
        const t = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toLowerCase();
        const c = flipped ? 8 - x : x - 1, r = flipped ? y - 1 : 8 - y;
        pos[c + ',' + r] = t; found++;
        x++;
      }
    });
    return { pos, bottom: flipped ? 'b' : 'w', found, source: 'FEN' };
  }

  let lastFound = 0;
  // Liefert { pos: {"c,r": "wn", ...}, bottom: 'w' | 'b', found: Anzahl }
  function readPosition() {
    const fromGame = readFromGame();
    if (fromGame && fromGame.found) { lastFound = fromGame.found; return fromGame; }
    const pos = {};
    const br = board.getBoundingClientRect();
    if (br.width < 50) return { pos, bottom: 'w', found: 0 };
    const q = br.width / 8;
    let flipVotes = 0, normalVotes = 0, wSum = 0, wN = 0, bSum = 0, bN = 0, found = 0;
    candidates().forEach((p) => {
      if (p.closest && p.closest('#npf-panel')) return;
      if (svg && svg.contains(p)) return;
      const cls = p.getAttribute('class') || '';
      if (/dragging/.test(cls)) return;
      const t = pieceType(p);
      if (!t) return;
      const r0 = p.getBoundingClientRect();
      if (r0.width < 5) return;
      const c = Math.floor((r0.left + r0.width / 2 - br.left) / q);
      const r = Math.floor((r0.top + r0.height / 2 - br.top) / q);
      if (c < 0 || c > 7 || r < 0 || r > 7) return;
      if (pos[c + ',' + r]) return;
      pos[c + ',' + r] = t; found++;
      const sq = cls.match(/square-(\d)(\d)/);
      if (sq) {
        if (c === +sq[1] - 1 && r === 8 - +sq[2]) normalVotes++;
        else if (c === 8 - +sq[1] && r === +sq[2] - 1) flipVotes++;
      }
      if (t[0] === 'w') { wSum += r; wN++; } else { bSum += r; bN++; }
    });
    let whiteBottom;
    if (flipVotes || normalVotes) whiteBottom = normalVotes >= flipVotes;
    else if (board.classList.contains('flipped')) whiteBottom = false;
    else if (wN && bN) whiteBottom = wSum / wN >= bSum / bN;
    else whiteBottom = true;
    lastFound = found;
    return { pos, bottom: whiteBottom ? 'w' : 'b', found };
  }

  // ---------- Diagnose ----------
  function diagnose() {
    const info = readPosition();
    const lines = [];
    const br = board.getBoundingClientRect();
    lines.push('Brett: <' + board.tagName.toLowerCase() + '> ' + Math.round(br.width) + 'x' + Math.round(br.height)
      + ' | Shadow: ' + (board.shadowRoot ? 'ja' : 'nein') + ' | Figuren erkannt: ' + info.found);
    const g = board.game;
    let methods = '';
    if (g) { try { let o = g, names = new Set(); while (o && o !== Object.prototype && names.size < 60) { Object.getOwnPropertyNames(o).forEach((n) => { if (typeof g[n] === 'function') names.add(n); }); o = Object.getPrototypeOf(o); } methods = Array.from(names).slice(0, 40).join(','); } catch (e) { methods = 'Fehler'; } }
    lines.push('Quelle: ' + (info.source || 'Elemente') + ' | board.game: ' + (g ? 'ja' : 'nein') + ' | Unten: ' + info.bottom);
    if (g) lines.push('Methoden: ' + methods);
    lines.push('Seite: ' + location.pathname + ' | Bretter: ' + document.querySelectorAll('wc-chess-board, chess-board').length
      + ' | Canvas im Brett: ' + board.querySelectorAll('canvas').length);
    const seen = new Set();
    const walk = (root, depth) => {
      if (!root || depth > 4) return;
      Array.from(root.children || []).forEach((e) => {
        const key = e.tagName.toLowerCase() + '.' + (e.getAttribute('class') || '').slice(0, 60);
        if (!seen.has(key) && seen.size < 25) {
          seen.add(key);
          const bg = (getComputedStyle(e).backgroundImage || '').slice(0, 60);
          lines.push('  '.repeat(depth) + key + (bg && bg !== 'none' ? '  bg=' + bg : ''));
        }
        walk(e, depth + 1);
        if (e.shadowRoot) walk(e.shadowRoot, depth + 1);
      });
    };
    walk(board, 0);
    if (board.shadowRoot) walk(board.shadowRoot, 0);
    let box = document.getElementById('npf-diag');
    if (!box) {
      box = document.createElement('pre');
      box.id = 'npf-diag';
      Object.assign(box.style, { position: 'fixed', left: '4px', right: '4px', top: '4px', maxHeight: '55vh', overflow: 'auto',
        zIndex: '2147483647', background: '#000e', color: '#0f0', font: '10px monospace', padding: '6px',
        whiteSpace: 'pre-wrap', borderRadius: '6px' });
      box.onclick = () => box.remove();
      document.body.appendChild(box);
    }
    box.textContent = 'DIAGNOSE (antippen zum Schließen) – bitte Screenshot schicken\n' + lines.join('\n');
  }

  // ---------- Schachregeln (im Bildschirm-Raster) ----------
  const inside = (c, r) => c >= 0 && c <= 7 && r >= 0 && r <= 7;
  const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  const pawnDir = (color, bottom) => (color === bottom ? -1 : 1);       // unten spielende Bauern laufen nach oben
  const pawnStartRow = (color, bottom) => (color === bottom ? 6 : 1);
  const homeRow = (color, bottom) => (color === bottom ? 7 : 0);

  /** Wird Feld (c,r) von einer Figur der Farbe byColor angegriffen? */
  function attacked(pos, c, r, byColor, bottom) {
    const at = (a, b) => pos[a + ',' + b];
    for (const [dc, dr] of KNIGHT) if (at(c + dc, r + dr) === byColor + 'n') return true;
    for (const [dc, dr] of STRAIGHT.concat(DIAG)) if (at(c + dc, r + dr) === byColor + 'k') return true;
    const pd = pawnDir(byColor, bottom);
    if (at(c - 1, r - pd) === byColor + 'p' || at(c + 1, r - pd) === byColor + 'p') return true;
    const ray = (dirs, types) => dirs.some(([dc, dr]) => {
      let a = c + dc, b = r + dr;
      while (inside(a, b)) {
        const o = at(a, b);
        if (o) return o[0] === byColor && types.includes(o[1]);
        a += dc; b += dr;
      }
      return false;
    });
    return ray(STRAIGHT, 'rq') || ray(DIAG, 'bq');
  }

  /** Mögliche Züge ohne Schach-Prüfung */
  function pseudoMoves(c0, r0, pos, bottom) {
    const piece = pos[c0 + ',' + r0];
    if (!piece) return [];
    const color = piece[0], type = piece[1];
    const at = (c, r) => pos[c + ',' + r];
    const out = [];
    const slide = (dirs) => dirs.forEach(([dc, dr]) => {
      let c = c0 + dc, r = r0 + dr;
      while (inside(c, r)) {
        const o = at(c, r);
        if (!o) out.push({ c, r });
        else { if (o[0] !== color) out.push({ c, r }); break; }
        c += dc; r += dr;
      }
    });
    const step = (dirs) => dirs.forEach(([dc, dr]) => {
      const c = c0 + dc, r = r0 + dr;
      if (!inside(c, r)) return;
      const o = at(c, r);
      if (!o || o[0] !== color) out.push({ c, r });
    });

    if (type === 'r') slide(STRAIGHT);
    else if (type === 'b') slide(DIAG);
    else if (type === 'q') slide(STRAIGHT.concat(DIAG));
    else if (type === 'n') step(KNIGHT);
    else if (type === 'k') {
      step(STRAIGHT.concat(DIAG));
      const home = homeRow(color, bottom);
      if (r0 === home) [[0, -1], [7, 1]].forEach(([corner, dir]) => {
        if (at(corner, home) !== color + 'r') return;
        for (let c = c0 + dir; c !== corner; c += dir) if (at(c, home)) return;
        if (Math.abs(corner - c0) >= 3) out.push({ c: c0 + 2 * dir, r: home, castle: dir });
      });
    } else if (type === 'p') {
      const dir = pawnDir(color, bottom);
      if (inside(c0, r0 + dir) && !at(c0, r0 + dir)) {
        out.push({ c: c0, r: r0 + dir });
        if (r0 === pawnStartRow(color, bottom) && !at(c0, r0 + 2 * dir)) out.push({ c: c0, r: r0 + 2 * dir });
      }
      [-1, 1].forEach((dc) => {
        const o = at(c0 + dc, r0 + dir);
        if (o && o[0] !== color) out.push({ c: c0 + dc, r: r0 + dir });
      });
    }
    return out;
  }

  /** Nur Züge, die wirklich gehen: eigener König darf danach nicht im Schach stehen */
  function legalMoves(c0, r0, info) {
    const pos = info.pos, bottom = info.bottom;
    const piece = pos[c0 + ',' + r0];
    if (!piece) return null;
    const color = piece[0], enemy = color === 'w' ? 'b' : 'w';
    return pseudoMoves(c0, r0, pos, bottom).filter((m) => {
      if (m.castle) {
        // Rochade: nicht aus dem Schach heraus und nicht über ein angegriffenes Feld
        if (attacked(pos, c0, r0, enemy, bottom)) return false;
        if (attacked(pos, c0 + m.castle, r0, enemy, bottom)) return false;
      }
      const next = Object.assign({}, pos);
      delete next[c0 + ',' + r0];
      next[m.c + ',' + m.r] = piece;
      let kc = -1, kr = -1;
      for (const k in next) if (next[k] === color + 'k') { [kc, kr] = k.split(',').map(Number); break; }
      if (kc < 0) return true;   // kein König gefunden (z. B. Übungsstellung) -> nicht prüfen
      return !attacked(next, kc, kr, enemy, bottom);
    });
  }

  /** Alle erlaubten Züge einer Farbe; Bauern auf ihrer Startreihe werden ausgelassen */
  function allMoves(color, info) {
    const res = [];
    for (const k in info.pos) {
      const p = info.pos[k];
      if (p[0] !== color) continue;
      const [c, r] = k.split(',').map(Number);
      if (p[1] === 'p' && r === pawnStartRow(color, info.bottom)) continue;
      (legalMoves(c, r, info) || []).forEach((m) => res.push({ from: { c, r }, to: { c: m.c, r: m.r } }));
    }
    return res;
  }

  // ---------- Zeichnen ----------
  const center = (s) => ({ x: s.c * SQ + SQ / 2, y: s.r * SQ + SQ / 2 });
  function el(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function drawArrow(parent, from, to, color, opacity, scale) {
    const k = scale || 1;
    const a = center(from), b = center(to);
    const dc = to.c - from.c, dr = to.r - from.r;
    const knight = (Math.abs(dc) === 1 && Math.abs(dr) === 2) || (Math.abs(dc) === 2 && Math.abs(dr) === 1);
    let pts = [a, b];
    if (knight) pts = [a, Math.abs(dr) === 2 ? { x: a.x, y: b.y } : { x: b.x, y: a.y }, b];

    const p = pts[pts.length - 2];
    const len = Math.hypot(b.x - p.x, b.y - p.y);
    const u = { x: (b.x - p.x) / len, y: (b.y - p.y) / len };
    const n = { x: -u.y, y: u.x };
    const hl = HEAD_LEN * k, hw = HEAD_W * k;
    const base = { x: b.x - u.x * hl, y: b.y - u.y * hl };
    const shaft = pts.slice(0, -1).concat([base]).map((q) => q.x + ',' + q.y).join(' ');
    const head = [b,
      { x: base.x + n.x * hw / 2, y: base.y + n.y * hw / 2 },
      { x: base.x - n.x * hw / 2, y: base.y - n.y * hw / 2 }].map((q) => q.x + ',' + q.y).join(' ');

    const g = el('g', { opacity: String(opacity || 0.8) });
    g.appendChild(el('polyline', { points: shaft, fill: 'none', stroke: color, 'stroke-width': SHAFT * k,
      'stroke-linejoin': 'miter', 'stroke-linecap': 'butt' }));
    g.appendChild(el('polygon', { points: head, fill: color }));
    parent.appendChild(g);
  }

  /** Eigene Pfeile und Markierungen */
  function render() {
    if (!layer) return;
    layer.innerHTML = '';
    for (const m of marks.values()) if (m.type === 'a') drawArrow(layer, m.from, m.to, m.color);
  }

  /** Automatische Pfeile (Gegner / ich) – werden bei jeder Stellungsänderung neu berechnet */
  function renderAuto(info) {
    if (!autoLayer) return;
    autoLayer.innerHTML = '';
    if (!showOpp && !showMine) return;
    if (!helpAllowed()) { showOpp = showMine = false; updateUI(); return; }
    info = info || readPosition();
    const me = info.bottom, opp = me === 'w' ? 'b' : 'w';
    if (showOpp) allMoves(opp, info).forEach((m) => drawArrow(autoLayer, m.from, m.to, OPP_COLOR, 0.55, 0.75));
    if (showMine) allMoves(me, info).forEach((m) => drawArrow(autoLayer, m.from, m.to, MY_COLOR, 0.55, 0.75));
  }

  const arrowKey = (f, t) => 'a' + f.c + f.r + t.c + t.r;

  // ---------- Eingabe (Zeichenmodus) ----------
  function pointerCell(e) {
    const rc = svg.getBoundingClientRect();
    const px = ((e.clientX - rc.left) / rc.width) * 100, py = ((e.clientY - rc.top) / rc.height) * 100;
    const clamp = (v) => Math.max(0, Math.min(7, v));
    return { px, py, cell: { c: clamp(Math.floor(px / SQ)), r: clamp(Math.floor(py / SQ)) } };
  }

  // Ziel: mit Einrasten das erlaubte Feld, das dem Finger am nächsten ist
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
    if (svg.setPointerCapture) svg.setPointerCapture(e.pointerId);
    const start = pointerCell(e).cell;
    const info = readPosition();
    const hasPiece = !!info.pos[start.c + ',' + start.r];
    // Einrasten nur, wenn die Stellung erkannt wurde; sonst frei zeichnen
    const legal = (snap && info.found > 0) ? (hasPiece ? legalMoves(start.c, start.r, info) : []) : null;
    drag = { start, legal, hasPiece, color: COLORS[colorIdx] };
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
      if (drag.hasPiece && drag.legal) {
        // Figur angetippt -> alle ihre Züge zeigen bzw. wieder entfernen
        const keys = drag.legal.map((m) => arrowKey(s, m));
        const shown = keys.length && keys.every((k) => marks.has(k));
        drag.legal.forEach((m) => {
          const k = arrowKey(s, m);
          if (shown) marks.delete(k);
          else marks.set(k, { type: 'a', from: s, to: { c: m.c, r: m.r }, color: drag.color });
        });
      }
      // leeres Feld antippen: nichts tun
    } else {
      const k = arrowKey(s, t), ex = marks.get(k);
      if (ex && ex.color === drag.color) marks.delete(k);
      else marks.set(k, { type: 'a', from: s, to: { c: t.c, r: t.r }, color: drag.color });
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
    autoLayer = el('g', {}); layer = el('g', {}); previewLayer = el('g', {});
    svg.appendChild(autoLayer); svg.appendChild(layer); svg.appendChild(previewLayer);
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', () => { drag = null; previewLayer.innerHTML = ''; });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    board.appendChild(svg);
    marks.clear(); lastSig = null; lastAutoSig = null;
    if (lock && board.scrollIntoView) board.scrollIntoView({ block: 'center' });
    updateUI(); render();
  }

  // ---------- Dauerüberwachung ----------
  setInterval(() => {
    attach();
    if (!board) return;
    if (!board.isConnected) { board = null; updateUI(); return; }
    const info = readPosition();
    const sig = info.bottom + '|' + Object.keys(info.pos).sort().map((k) => k + info.pos[k]).join('|');
    if (sig !== lastSig) {
      // Stellung hat sich geändert (Zug gemacht oder Brett gedreht)
      if (autoClear && lastSig !== null && marks.size) { marks.clear(); render(); }
      lastSig = sig;
    }
    $('#npf-diag-btn').classList.toggle('warn', info.found === 0);
    const autoSig = sig + showOpp + showMine;
    if (autoSig !== lastAutoSig) { lastAutoSig = autoSig; renderAuto(info); }
  }, 250);

  updateUI();
})();
