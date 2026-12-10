// THE FILM: draws frame t as true 8-bit pixel art.
// Everything is rasterised into a 180x320 buffer of palette indices (one logical pixel = 6 screen pixels),
// then scaled up with hard edges and a light CRT scanline pass. Every frame is a pure function of t.
(function () {
  const U = globalThis.U, S = globalThis.SCORE, Studio = globalThis.Studio, G = globalThis.G;
  const { clamp, lerp, ease } = U;
  const PI = Math.PI, TAU = PI * 2;
  const W = G.W, H = G.H;
  const PXS = 6, LW = Math.round(W / PXS), LH = Math.round(H / PXS); // 180 x 320
  const { SC, ev, BEAT } = S;
  const CX = 79; // centre of the safe column (the right ~23 px are covered by the Shorts buttons)

  // ================= palette =================
  const HEX = [];
  const addc = (h) => (HEX.push(h), HEX.length - 1);
  const K = addc('#0a0b1a'), WH = addc('#f4f1ea');
  const BGI = addc('#17224a'); // ONE flat background colour for the whole film
  const RAMPS = {
    steel: ['#3d4163', '#7b82a8', '#c8cde6'], gold: ['#a8531f', '#ffa300', '#ffec27'], red: ['#7e1f45', '#ff004d', '#ff8fb0'],
    green: ['#007a4d', '#00e436', '#b4ff7a'], blue: ['#1b4fa0', '#29adff', '#a8e6ff'], purple: ['#4d3a8a', '#8d6fd1', '#d2bdf5'],
    pink: ['#8e2a6b', '#ff77a8', '#ffd0dc'],
  };
  const R = {};
  const BASEMAP = new Map(); // palette index -> base (lo) index of its ramp
  for (const [name, hexes] of Object.entries(RAMPS)) {
    R[name] = hexes.map(addc);
    for (const i of R[name]) BASEMAP.set(i, R[name][0]);
  }
  const BASE = new Int16Array(HEX.length).fill(-1);
  for (const [i, b] of BASEMAP) BASE[i] = b;
  const PR = new Uint8Array(HEX.length), PG = new Uint8Array(HEX.length), PB = new Uint8Array(HEX.length);
  HEX.forEach((h, i) => { PR[i] = parseInt(h.slice(1, 3), 16); PG[i] = parseInt(h.slice(3, 5), 16); PB[i] = parseInt(h.slice(5, 7), 16); });

  // ================= pixel buffers + primitives =================
  const A = new Uint8Array(LW * LH), B2 = new Uint8Array(LW * LH);
  let buf = A;
  const tmp = new Int16Array(LW * LH), tmp2 = new Int16Array(LW * LH);
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const bay = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
  const mod = (a, b) => ((a % b) + b) % b;
  const wrapPi = (a) => mod(a + PI, TAU) - PI;

  function px(x, y, c) { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && y >= 0 && x < LW && y < LH) buf[y * LW + x] = c; }
  function rectP(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); }
  function lineP(x0, y0, x1, y1, c, th = 1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    const o = Math.floor((th - 1) / 2);
    for (;;) {
      for (let j = 0; j < th; j++) for (let i = 0; i < th; i++) px(x0 - o + i, y0 - o + j, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function discP(cx, cy, r, c) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) px(x, y, c);
    }
  }

  // Rasterise a shape from a per-pixel function: fn(x, y) -> palette index, or -1 for empty.
  // Adds a 1px dark outline inside the edge and a light/dark bevel (light from the top-left) on ramp colours.
  function shape(bx0, by0, bx1, by1, fn, o) {
    const outline = o && o.outline !== undefined ? o.outline : K;
    const bevel = !(o && o.bevel === false);
    const x0 = Math.max(0, Math.floor(bx0)), y0 = Math.max(0, Math.floor(by0)), x1 = Math.min(LW - 1, Math.ceil(bx1)), y1 = Math.min(LH - 1, Math.ceil(by1));
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w <= 0 || h <= 0) return;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) tmp[y * w + x] = fn(x0 + x + 0.5, y0 + y + 0.5);
    const at = (a, x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : a[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = tmp[y * w + x];
      if (v < 0) { tmp2[y * w + x] = -1; continue; }
      tmp2[y * w + x] = outline >= 0 && (at(tmp, x - 1, y) < 0 || at(tmp, x + 1, y) < 0 || at(tmp, x, y - 1) < 0 || at(tmp, x, y + 1) < 0) ? outline : v;
    }
    const edge = (v) => v < 0 || v === outline;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = tmp2[y * w + x];
      if (v < 0) continue;
      let c = v;
      const b = BASE[v];
      if (bevel && v !== outline && b >= 0 && v === b + 1) {
        const lit = edge(at(tmp2, x - 1, y)) || edge(at(tmp2, x, y - 1));
        const shd = edge(at(tmp2, x + 1, y)) || edge(at(tmp2, x, y + 1));
        if (lit && !shd) c = b + 2; else if (shd && !lit) c = b;
      }
      buf[(y0 + y) * LW + x0 + x] = c;
    }
  }

  // ================= bitmap font (5x7) =================
  const FONT_SRC = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'], B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'], D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'], F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'], H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'], J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'], L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'], N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'], R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'], T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'], X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'], Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'], '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
    '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'], '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'], ',': ['.....', '.....', '.....', '.....', '..##.', '..#..', '.#...'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'], '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'], '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'], '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'], '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'], '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'], '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  };
  const FONT = {};
  for (const [ch, rows] of Object.entries(FONT_SRC)) FONT[ch] = rows.map((r) => [...r].map((c) => c === '#'));
  const textW = (str, sc) => (str.length * 6 - 1) * sc;
  function glyphs(str, x0, y, sc, col, n) {
    for (let i = 0; i < Math.min(str.length, n); i++) {
      const g = FONT[str[i]];
      if (!g) continue;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c]) rectP(x0 + (i * 6 + c) * sc, y + r * sc, sc, sc, col);
    }
  }
  function text(str, cx, y, sc, col, shadow, nchars = 1e9) {
    const x0 = Math.round(cx - textW(str, sc) / 2);
    if (shadow >= 0) glyphs(str, x0 + 1, y + 1, sc, shadow, nchars);
    glyphs(str, x0, y, sc, col, nchars);
  }

  // ================= shared mechanical helpers =================
  const prof = (d) => (d < 0.16 ? 1 : d > 0.31 ? 0 : (0.31 - d) / 0.15); // trapezoid tooth: 1 on top, 0 in the gap
  // the angle gear B (in direction phi from gear A) must have to mesh with A
  const meshAngle = (aA, nA, nB, phi) => phi + PI - PI / nB - (nA / nB) * (aA - phi);

  function gearFn(cx, cy, n, rp, ang, o) {
    const th = o.th || Math.max(3.2, rp * 0.19), rr = rp - th / 2, ro = rr + th;
    const rim = o.rim || 5, hub = o.hub || Math.max(4, rp * 0.24);
    const spokes = o.spokes !== undefined ? o.spokes : rp >= 17 ? 5 : rp >= 11 ? 4 : 0;
    const sw = o.sw || (rp > 20 ? 3.0 : 2.4);
    const body = o.col[1], inner = o.col[0], pitch = TAU / n, sp = TAU / (spokes || 1);
    const mark = o.mark === false ? -1 : WH;
    return (x, y) => {
      const dx = x - cx, dy = y - cy, r2 = dx * dx + dy * dy;
      if (r2 > ro * ro) return -1;
      const r = Math.sqrt(r2);
      const a = wrapPi(Math.atan2(dy, dx) - ang);
      const q = a / pitch, kq = Math.round(q), d = Math.abs(q - kq);
      if (r > rr + th * prof(d)) return -1;
      if (r < 1.3) return K;
      if (r < hub) return R.steel[1];
      if (mark >= 0 && r > rr + 0.2 && kq === 0 && d < 0.09) return mark;
      if (r > rr - rim) return body;
      if (spokes) { const s = a / sp; return Math.abs(s - Math.round(s)) * sp * r < sw ? body : -1; }
      return inner;
    };
  }
  function drawGear(cx, cy, n, rp, ang, o) {
    const th = o.th || Math.max(3.2, rp * 0.19), ro = rp + th / 2;
    const fn = gearFn(cx, cy, n, rp, ang, o);
    shape(cx - ro - 2, cy - ro - 2, cx + ro + 2, cy + ro + 2, o.flash ? (x, y) => { const v = fn(x, y); return v < 0 ? -1 : v === K ? K : WH; } : fn);
  }

  // ================= engine model helpers =================
  const STROKE_NAME = ['BANG!', 'EXHAUST', 'INTAKE', 'SQUEEZE'];
  const STROKE_COL = [R.gold[1], R.steel[2], R.blue[1], R.purple[1]];
  const strokeOf = (th4) => Math.floor(th4 / PI) % 4; // 0 power, 1 exhaust, 2 intake, 3 compression
  const lobe = (f) => (f <= 0 || f >= 1 ? 0 : Math.min(1, 2.4 * Math.sin(PI * f))); // a cam lobe: opens fast, holds, closes
  const liftExh = (th4) => lobe(th4 / PI - 1);
  const liftInt = (th4) => lobe(th4 / PI - 2);

  // the gas inside one cylinder, by stroke. y0..y1-1 are the rows between the roof and the piston crown.
  function gas(cx, y0, y1, bore, th4, t) {
    if (y1 <= y0) return;
    const p = th4 / PI, fl = Math.floor(t * 15), gap = y1 - y0;
    const fire = p < 1 ? Math.exp(-th4 / 0.8) : 0; // 1 at the bang, fading
    for (let y = y0; y < y1; y++) for (let x = Math.ceil(cx - bore + 1); x <= Math.floor(cx + bore - 1); x++) {
      let c = -1;
      if (p < 1) {
        if (fire > 0.12) {
          const dd = Math.hypot((x - cx) * 0.8, y - y0) / Math.max(4, gap);
          const w = dd + (bay(x + fl * 3, y + fl) - 0.5) * 0.5; // a dithered edge that boils
          c = w < 0.3 * fire ? R.gold[2] : w < 0.7 * fire ? R.gold[1] : w < 1.1 * fire ? R.red[1] : -1;
        }
        if (c < 0 && bay(x, y) < 0.42 * (1 - p)) c = R.red[0]; // hot gas cooling
      } else if (p < 2) { if (bay(x, y + fl) < 0.4) c = R.steel[1]; } // exhaust smoke
      else if (p < 3) { if (bay(x, y - Math.floor(t * 12)) < 0.3) c = R.blue[1]; } // fresh mix pours in
      else { const d = 0.3 + 0.55 * (p - 3); if (bay(x, y) < d) c = d > 0.55 ? R.purple[1] : R.blue[1]; } // squeezed: denser and denser
      if (c >= 0) px(x, y, c);
    }
  }
  // the spark: just before the top of the squeeze, and a flash as it fires
  function spark(cx, y, th4) {
    const p = th4 / PI;
    if (p >= 3.86) { px(cx, y + 1, WH); px(cx - 1, y + 1, R.gold[2]); px(cx + 1, y + 1, R.gold[2]); px(cx, y, R.gold[2]); px(cx, y + 2, R.gold[2]); }
    else if (p < 0.1) { for (let i = -2; i <= 2; i++) { px(cx + i, y + 1, WH); px(cx, y + 1 + i, WH); } }
  }
  // dots that travel along a polyline (the mix going in, the smoke going out)
  function flow(path, speed, t, n, col, col2) {
    const seg = []; let len = 0;
    for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(d); len += d; }
    for (let k = 0; k < n; k++) {
      let s = mod(t * speed + (k * len) / n, len), i = 0;
      while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
      const f = s / seg[i], x = lerp(path[i][0], path[i + 1][0], f), y = lerp(path[i][1], path[i + 1][1], f);
      rectP(Math.round(x) - 1, Math.round(y) - 1, 2, 2, k % 2 ? col : col2);
    }
  }

  // ================= scenes 0 and 1: ONE big cylinder =================
  const BG1 = { rc: 14, L: 62 };
  function sceneStrokes(t, th, timing) {
    const cx = CX, cy = 211, th4 = mod(th, 4 * PI), g = mod(th, TAU);
    const headTop = cy - 113, headY = cy - 99, blockBot = cy - 29, xvi = cx - 9, xve = cx + 9, pipeY = headTop + 6;
    const py = cy - (BG1.rc * Math.cos(g) + Math.sqrt(BG1.L * BG1.L - Math.pow(BG1.rc * Math.sin(g), 2)));
    const crown = py - 14, cpx = cx + BG1.rc * Math.sin(g), cpy = cy - BG1.rc * Math.cos(g);
    const lI = Math.round(liftInt(th4) * 6), lE = Math.round(liftExh(th4) * 6);
    // block, head, intake pipe (left) and exhaust pipe + stack (right), with dark channels inside
    shape(cx - 47, headTop - 16, cx + 34, blockBot + 1, (x, y) => {
      const ax = Math.abs(x - cx);
      const inBlock = ax <= 19 && y >= headTop && y <= blockBot;
      const inIn = x >= cx - 46 && x <= cx - 19 && y >= headTop + 2 && y <= headTop + 11;
      const inEx = x >= cx + 19 && x <= cx + 33 && y >= headTop + 2 && y <= headTop + 11;
      const inStack = x >= cx + 24 && x <= cx + 33 && y >= headTop - 15 && y <= headTop + 11;
      if (!(inBlock || inIn || inEx || inStack)) return -1;
      if (inBlock && y > headY && ax < 15) return K; // the bore
      if (Math.abs(x - xvi) <= 3.5 && y >= headTop + 4 && y <= headY) return K; // intake valve channel
      if (Math.abs(x - xve) <= 3.5 && y >= headTop + 4 && y <= headY) return K; // exhaust valve channel
      if (x >= cx - 45 && x <= xvi && y >= headTop + 4 && y <= headTop + 9) return K; // intake pipe inside
      if (x >= xve && x <= cx + 32 && y >= headTop + 4 && y <= headTop + 9) return K; // exhaust pipe inside
      if (x >= cx + 26 && x <= cx + 31 && y >= headTop - 13 && y <= headTop + 9) return K; // stack inside
      return R.steel[1];
    });
    gas(cx, headY + 1, crown, 15, th4, t);
    if (lI > 2) flow([[cx - 44, pipeY], [xvi, pipeY], [xvi, headY + lI + 3]], 46, t, 6, R.blue[2], R.blue[1]);
    if (lE > 2) flow([[xve, headY + lE + 2], [xve, pipeY], [cx + 28.5, pipeY], [cx + 28.5, headTop - 13]], 46, t, 6, R.steel[2], R.steel[1]);
    // valves: stem, spring, retainer, head (the head moves down when the valve opens)
    for (const [xv, l] of [[xvi, lI], [xve, lE]]) {
      const top = cy - 125 + l;
      for (let y = top + 3; y < headTop - 1; y++) rectP(xv - 3, y, 7, 1, (y - top) % 3 === 0 ? R.steel[2] : R.steel[0]);
      rectP(xv - 1, top, 2, headY + l - top, R.steel[2]);
      rectP(xv - 4, top - 1, 9, 4, K); rectP(xv - 3, top, 7, 2, R.steel[2]);
      rectP(xv - 4, headY - 1 + l, 9, 2, R.gold[1]); rectP(xv - 3, headY + 1 + l, 7, 1, K); px(xv - 4, headY - 1 + l, R.gold[2]); px(xv - 3, headY - 1 + l, R.gold[2]);
    }
    // spark plug
    rectP(cx - 3, headTop - 9, 7, 9, K); rectP(cx - 2, headTop - 8, 5, 5, R.steel[2]); rectP(cx - 3, headTop - 3, 7, 3, R.steel[0]); px(cx - 1, headTop - 8, WH);
    rectP(cx, headY + 1, 1, 2, R.steel[2]);
    spark(cx, headY + 3, th4);
    // crank side: either a flywheel (scene 0) or the timing gears (scene 1)
    if (!timing) {
      drawGear(cx, cy, 16, 28, g, { col: R.blue, th: 3, spokes: 4, rim: 5, hub: 6, mark: false });
    } else {
      const M = 1.2, nA = 12, nB = 24, rA = M * nA, rB = M * nB;
      drawGear(cx, cy, nA, rA, th4, { col: R.blue, th: 3.2, spokes: 0, hub: 3, rim: 5, mark: true });
      const bx = cx - (rA + rB), by = cy, aB = meshAngle(th4, nA, nB, PI), b0 = -PI / 2 - meshAngle(0, nA, nB, PI);
      const fn = gearFn(bx, by, nB, rB, aB, { col: [R.steel[0], R.steel[2]], spokes: 0, hub: 5, rim: 5, th: 3.2, mark: true });
      const ro = rB + 1.6;
      shape(bx - ro - 2, by - ro - 2, bx + ro + 2, by + ro + 2, (x, y) => {
        const v = fn(x, y);
        if (v !== R.steel[0]) return v;
        return STROKE_COL[Math.floor(mod(Math.atan2(y - by, x - bx) - aB - b0, TAU) / (PI / 2)) % 4];
      });
      // the pointer over the cam gear shows which stroke the cam is on
      const py0 = Math.round(by - ro - 8), pc = STROKE_COL[strokeOf(th4)];
      for (let r = 0; r < 5; r++) rectP(bx - (4 - r), py0 + r, 2 * (4 - r) + 1, 1, K);
      for (let r = 0; r < 4; r++) rectP(bx - (3 - r), py0 + r, 2 * (3 - r) + 1, 1, pc);
      glyphs('CAM GEAR', 8, 124, 1, R.steel[2], 99); glyphs('TURNS', 8, 133, 1, R.steel[2], 99);
      glyphs('HALF AS', 8, 142, 1, R.steel[2], 99); glyphs('FAST', 8, 151, 1, R.steel[2], 99);
    }
    // connecting rod, piston, crank pin
    lineP(cx, py, cpx, cpy, K, 6); lineP(cx, py, cpx, cpy, R.green[1], 4); lineP(cx - 1, py, cpx - 1, cpy, R.green[2], 1);
    shape(cx - 15, crown - 1, cx + 15, py + 8, (x, y) => (Math.abs(x - cx) <= 14 && y >= crown && y <= py + 6 ? ((y - crown) % 5 === 3 ? R.gold[0] : R.gold[1]) : -1));
    discP(cx, py, 2.4, K); px(cx, py, R.steel[2]);
    discP(cpx, cpy, 4.2, K); discP(cpx, cpy, 3.2, R.gold[1]); px(cpx - 1, cpy - 1, R.gold[2]);
    discP(cx, cy, 2.4, K); px(cx, cy, R.steel[2]);
    // exhaust puffs out of the stack, one per exhaust stroke
    for (const e of ev.strokes) {
      if (e.kind !== 'exhaust' || e.scene !== S.sceneAt(t).id) continue;
      const age = t - (e.t + 0.12);
      if (age < 0 || age > 0.7) continue;
      const x = cx + 28.5 + age * 9 + Math.sin(age * 9) * 1.5, y = headTop - 17 - age * 9, r = 2 + age * 3.5;
      discP(x, y, r, age < 0.35 ? R.steel[2] : R.steel[1]);
      if (r > 3) discP(x, y, r - 2, age < 0.35 ? WH : R.steel[2]);
    }
  }

  // ================= scenes 2 and 3: four cylinders on one crankshaft =================
  const SM = { rc: 10, L: 50, bore: 9, half: 12, spacing: 25 };
  const cylX = (i) => Math.round(CX + 0.5 + (i - 1.5) * SM.spacing); // 42 67 92 117
  function sceneFour(t, th, rpm, jit) {
    const cy = 200 + jit, headTop = cy - 82, headY = cy - 71, blockBot = cy - 28;
    const P = [0, 1, 2, 3].map((i) => {
      const th4 = S.cyl(th, i), g = mod(th4, TAU), cx = cylX(i);
      const py = cy - (SM.rc * Math.cos(g) + Math.sqrt(SM.L * SM.L - Math.pow(SM.rc * Math.sin(g), 2)));
      return { i, th4, g, cx, py, crown: py - 7, cpx: cx + SM.rc * Math.sin(g), cpy: cy - SM.rc * Math.cos(g) };
    });
    // the crankshaft's main bar, behind everything
    rectP(cylX(0) - 6, cy - 3, cylX(3) - cylX(0) + 12, 6, K); rectP(cylX(0) - 6, cy - 2, cylX(3) - cylX(0) + 12, 4, R.steel[0]);
    for (const p of P) {
      const { cx, th4 } = p, xvi = cx - 5, xve = cx + 5;
      shape(cx - SM.half, headTop, cx + SM.half, blockBot, (x, y) => {
        const ax = Math.abs(x - cx);
        if (ax > SM.half || y < headTop || y > blockBot) return -1;
        if (y > headY && ax < SM.bore) return K;
        if ((Math.abs(x - xvi) <= 2.2 || Math.abs(x - xve) <= 2.2) && y >= headTop + 3 && y <= headY) return K;
        return R.steel[1];
      });
      gas(cx, headY + 1, p.crown, SM.bore, th4, t);
      const lI = Math.round(liftInt(th4) * 4), lE = Math.round(liftExh(th4) * 4);
      for (const [xv, l] of [[xvi, lI], [xve, lE]]) {
        const top = headTop - 6 + l;
        rectP(xv, top, 1, headY + l - top, R.steel[2]);
        rectP(xv - 1, top - 1, 3, 2, R.steel[2]);
        rectP(xv - 3, headY - 1 + l, 7, 2, R.gold[1]); px(xv - 3, headY - 1 + l, R.gold[2]); px(xv - 2, headY - 1 + l, R.gold[2]);
      }
      rectP(cx - 2, headTop - 7, 5, 7, K); rectP(cx - 1, headTop - 6, 3, 5, R.steel[2]); px(cx, headTop - 6, WH);
      rectP(cx, headY + 1, 1, 2, R.steel[2]);
      spark(cx, headY + 3, th4);
    }
    for (const p of P) {
      const { cx } = p;
      // crank web with a counterweight on the side opposite the crank pin
      const wx = -Math.sin(p.g), wy = Math.cos(p.g);
      shape(cx - 13, cy - 13, cx + 13, cy + 13, (x, y) => {
        const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
        if (r > 12) return -1;
        if (r < 3) return R.steel[2];
        return dx * wx + dy * wy > 0 ? R.steel[0] : R.steel[1];
      });
      lineP(cx, p.py, p.cpx, p.cpy, K, 4); lineP(cx, p.py, p.cpx, p.cpy, R.green[1], 2);
      shape(cx - 9, p.crown - 1, cx + 9, p.py + 6, (x, y) => (Math.abs(x - cx) <= 8 && y >= p.crown && y <= p.py + 5 ? ((y - p.crown) % 4 === 2 ? R.gold[0] : R.gold[1]) : -1));
      discP(cx, p.py, 1.6, K); px(cx, p.py, R.steel[2]);
      discP(p.cpx, p.cpy, 3.6, K); discP(p.cpx, p.cpy, 2.6, R.gold[1]); px(p.cpx - 1, p.cpy - 1, R.gold[2]);
      discP(cx, cy, 1.6, K); px(cx, cy, R.steel[2]);
      // the cylinder's number, coloured by the stroke it is on right now
    }
    // cylinder numbers (1..4 left to right) coloured by the stroke each cylinder is on
    for (const p of P) text(String(p.i + 1), p.cx, headTop - 20, 1, STROKE_COL[strokeOf(p.th4)], K);
    // rev counter
    glyphs('RPM', 8, 223, 1, R.steel[2], 3);
    const x0 = 30, w = 112, y0 = 222, n = Math.round(w * rpm);
    rectP(x0 - 1, y0 - 1, w + 2, 10, K); rectP(x0, y0, w, 8, R.steel[0]);
    for (let i = 0; i < n; i++) { if (i % 4 === 3) continue; rectP(x0 + i, y0, 1, 8, i / w < 0.6 ? R.green[1] : i / w < 0.85 ? R.gold[1] : R.red[1]); }
  }

  // ================= title + frame composition =================
  function drawTitle(sc, t, th) {
    const age = t - sc.t0;
    const nT = Math.floor(age / 0.03) + 1, nS = Math.floor((age - 0.38) / 0.018) + 1;
    const acc = R[sc.acc];
    text(sc.name, CX, 38, 2, WH, acc[0], nT);
    if (nT < sc.name.length) { const x = Math.round(CX - textW(sc.name, 2) / 2) + nT * 12; rectP(x, 38, 10, 14, WH); }
    if (sc.i < 2) { // the stroke name, in the stroke's colour
      const s = strokeOf(mod(th, 4 * PI));
      text(STROKE_NAME[s], CX, 57, 2, STROKE_COL[s], K);
    } else if (nS > 0) text(sc.sub, CX, 58, 1, R.steel[2], K, nS);
  }

  function frame(t) {
    const sc = S.sceneAt(t);
    buf = A;
    A.fill(BGI);
    const th = S.theta(t), x = t - sc.t0;
    if (sc.i === 0) sceneStrokes(t, th, false);
    else if (sc.i === 1) sceneStrokes(t, th, true);
    else if (sc.i === 2) sceneFour(t, th, 0.46, 0);
    else {
      const w = x < S.RAMP ? S.W0 + ((S.W1 - S.W0) * x) / S.RAMP : S.W1; // rpm follows the crank speed
      sceneFour(t, th, 0.46 + 0.5 * ((w - S.W0) / (S.W1 - S.W0)) + 0.02 * Math.sin(t * 40), Math.floor(t * 30) % 2);
    }
    drawTitle(sc, t, th);
    const fi = Math.floor((t - sc.t0) * S.FPS + 1e-6); // frame number within the scene
    if (sc.i > 0 && fi < 3) { // the cut: one all-white frame, then a dithered fade (so the cut is the steepest change)
      const f = [1, 0.55, 0.25][fi];
      for (let y = 0; y < LH; y++) for (let x2 = 0; x2 < LW; x2++) if (bay(x2, y) < f || f >= 1) A[y * LW + x2] = WH;
    }
  }

  const off = document.createElement('canvas');
  off.width = LW; off.height = LH;
  const octx = off.getContext('2d');
  const img = octx.createImageData(LW, LH);

  Studio.film({
    draw(ctx, t) {
      frame(Math.max(0, Math.min(S.DURATION - 1e-4, t)));
      const d = img.data;
      for (let i = 0; i < LW * LH; i++) { const c = A[i]; d[i * 4] = PR[c]; d[i * 4 + 1] = PG[c]; d[i * 4 + 2] = PB[c]; d[i * 4 + 3] = 255; }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, LW, LH, 0, 0, W, H); // hard-edged upscale; no scanlines, so the background stays flat
    },
    post: { paper: 0, vignette: 0, grain: 0 },
    fadeOut: 0,
  });
})();
