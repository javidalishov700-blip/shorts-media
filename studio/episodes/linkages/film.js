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
  const BGI = addc('#2a1b3d'); // ONE flat background colour for the whole film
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

  // ================= helpers =================
  const S_ = S;
  function link(x0, y0, x1, y1, col, th = 3) {
    lineP(x0, y0, x1, y1, K, th + 2); lineP(x0, y0, x1, y1, col[1], th);
    if (th >= 3) lineP(x0 - 1, y0 - 1, x1 - 1, y1 - 1, col[2], 1);
  }
  function pin(x, y, c = R.steel[2]) { discP(x, y, 3.4, K); discP(x, y, 2.4, c); px(x - 1, y - 1, WH); }
  function ground(x, y) { // a fixed pivot: a pin on a little hatched base
    rectP(x - 6, y + 3, 13, 4, K); rectP(x - 5, y + 4, 11, 2, R.steel[0]);
    for (let i = -5; i <= 5; i += 2) px(x + i, y + 4, R.steel[1]);
    pin(x, y, R.steel[1]);
  }
  // dots along a path in time: fn(tau) -> [x, y]; newest first, fading through the colours
  function trail(fn, t, len, n, cols, size = 1) {
    for (let i = n - 1; i >= 0; i--) {
      const s = (i * len) / n, p = fn(t - s);
      const c = cols[Math.min(cols.length - 1, Math.floor((i / n) * cols.length))];
      if (size === 1) px(p[0], p[1], c); else rectP(Math.round(p[0]) - 1, Math.round(p[1]) - 1, size, size, c);
    }
  }
  function dotLine(x0, y0, x1, y1, step, c) {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i <= n; i++) px(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
  }

  // ================= scene 0: scotch yoke =================
  function sceneYoke(t) {
    const O = [40, 142], R0 = S_.YOKE.R;
    const pinAt = (tau) => { const a = S_.yokeAngle(tau); return [O[0] + R0 * Math.cos(a), O[1] + R0 * Math.sin(a)]; };
    const [pxx, pyy] = pinAt(t);
    // guide tube for the piston (fixed)
    shape(70, O[1] - 11, 138, O[1] + 11, (x, y) => (y < O[1] - 10.5 || y > O[1] + 10.5 || x < 70.5 || x > 137.5 ? -1 : (y < O[1] - 7 || y > O[1] + 7 || x > 134 ? R.steel[1] : K)));
    // the pen's ribbon: the yoke's x over time, scrolling down. A sine wave.
    for (let y = 186; y < 246; y += 4) px(O[0], y, R.steel[0]);
    trail((tau) => [O[0] + R0 * Math.cos(S_.yokeAngle(tau)), 184 + (t - tau) * 20], t, 3.0, 120, [WH, R.gold[2], R.gold[1], R.gold[0], R.red[0]], 2);
    // crank circle (dotted), crank arm and hub
    for (let i = 0; i < 30; i++) { const a = (i * TAU) / 30; px(O[0] + R0 * Math.cos(a), O[1] + R0 * Math.sin(a), R.steel[0]); }
    // the yoke: a frame with a vertical slot, sliding sideways with the pin
    shape(pxx - 7, O[1] - 37, pxx + 7, O[1] + 37, (x, y) => (Math.abs(x - pxx) > 6.5 || y < O[1] - 36.5 || y > O[1] + 36.5 ? -1 : (Math.abs(x - pxx) < 2.2 && Math.abs(y - O[1]) < 31 ? K : R.steel[1])));
    // rod and piston head
    rectP(pxx + 6, O[1] - 2, 50, 5, K); rectP(pxx + 6, O[1] - 1, 50, 3, R.green[1]); rectP(pxx + 6, O[1] - 1, 50, 1, R.green[2]);
    shape(pxx + 54, O[1] - 7, pxx + 66, O[1] + 7, (x, y) => (x > pxx + 55 && x < pxx + 65.5 && Math.abs(y - O[1]) < 6.5 ? R.gold[1] : -1));
    // pen on the bottom of the yoke
    rectP(Math.round(pxx) - 1, O[1] + 36, 3, 5, K); rectP(Math.round(pxx), O[1] + 36, 1, 4, WH);
    // crank arm
    link(O[0], O[1], pxx, pyy, R.gold, 4);
    pin(pxx, pyy, R.red[1]); discP(O[0], O[1], 4.6, K); discP(O[0], O[1], 3.4, R.steel[1]); px(O[0] - 1, O[1] - 1, WH);
  }

  // ================= scene 1: peaucellier =================
  function scenePeau(t) {
    const O = [48, 158];
    const sol = (tau) => S_.pcSolve(S_.pcPhase(tau));
    const q = sol(t);
    const at = (p) => [O[0] + p[0], O[1] + p[1]];
    // the straight line P will run on (dotted), from the exact geometry
    const lineX = O[0] + (S_.PC.L1 * S_.PC.L1 - S_.PC.s * S_.PC.s) / (2 * S_.PC.r);
    for (let y = O[1] - 74; y <= O[1] + 74; y += 4) px(lineX, y, R.steel[0]);
    // trails: P along its line, C around its circle
    trail((tau) => at(sol(tau).P), t, 1.5, 70, [WH, R.gold[2], R.gold[1], R.gold[0]], 2);
    trail((tau) => at(sol(tau).C), t, 1.5, 60, [R.blue[2], R.blue[1], R.blue[0]], 1);
    const A = at(q.A), B = at(q.B), C = at(q.C), P = at(q.P), O2 = at(q.O2);
    link(O[0], O[1], A[0], A[1], R.red, 3); link(O[0], O[1], B[0], B[1], R.blue, 3); // the two long links
    link(A[0], A[1], C[0], C[1], R.gold, 3); link(C[0], C[1], B[0], B[1], R.gold, 3); // the rhombus
    link(B[0], B[1], P[0], P[1], R.gold, 3); link(P[0], P[1], A[0], A[1], R.gold, 3);
    link(O2[0], O2[1], C[0], C[1], R.green, 4); // the crank
    ground(O[0], O[1]); ground(O2[0], O2[1]);
    pin(A[0], A[1]); pin(B[0], B[1]); pin(C[0], C[1], R.blue[1]);
    discP(P[0], P[1], 4.4, K); discP(P[0], P[1], 3.4, R.gold[2]); px(P[0] - 1, P[1] - 1, WH);
  }

  // ================= scene 2: two hoeken legs =================
  function sceneHoeken(t) {
    const Y0 = 135, legs = [{ X0: 10, ph: 0, a: R.green, b: R.red, c: R.blue }, { X0: 84, ph: PI, a: R.pink, b: R.purple, c: R.gold }];
    rectP(0, Y0 + 64 + 4, 157, 3, K); rectP(0, Y0 + 64 + 5, 157, 1, R.steel[1]); // the floor
    for (let x = 4; x < 157; x += 12) px(x, Y0 + 64 + 8, R.steel[0]);
    rectP(4, Y0 - 9, 150, 5, K); rectP(5, Y0 - 8, 148, 3, R.steel[0]); rectP(5, Y0 - 8, 148, 1, R.steel[1]); // the body the legs hang from
    for (const L of legs) {
      const geo = (tau) => S_.hkSolve(S_.hkPsi(tau, L.ph)), at = (p) => [L.X0 + p[0], Y0 + p[1]];
      const q = geo(t), O1 = at(q.O1), O2 = at(q.O2), A = at(q.A), B = at(q.B), P = at(q.P);
      trail((tau) => at(geo(tau).P), t, S_.BAR, 64, [WH, R.gold[2], R.gold[1], R.gold[0], R.steel[1]], 1);
      link(A[0], A[1], P[0], P[1], L.c, 3); // coupler, runs through the joint B out to the foot
      link(O2[0], O2[1], B[0], B[1], L.b, 3); // rocker
      link(O1[0], O1[1], A[0], A[1], L.a, 4); // crank
      ground(O1[0], O1[1] - 3); ground(O2[0], O2[1] - 3);
      pin(A[0], A[1]); pin(B[0], B[1]);
      discP(P[0], P[1], 3.6, K); discP(P[0], P[1], 2.6, WH);
      // a little spark when the foot lands
      for (const e of S_.ev.plants) {
        if (e.leg !== (L.ph ? 1 : 0)) continue;
        const age = t - e.t;
        if (age >= 0 && age < 0.15) { const r = 3 + age * 40; for (let k = 0; k < 6; k++) { const a = PI + (k * PI) / 5; px(P[0] + r * Math.cos(a) * 1.6, P[1] + 2 + r * Math.sin(a) * 0.6, R.gold[2]); } }
      }
    }
  }

  // ================= scene 3: trammel of archimedes =================
  function sceneTrammel(t) {
    const C0 = [79, 160], L = S_.TR.L, pens = [{ f: 0.25, c: R.pink }, { f: 0.5, c: R.green }, { f: 0.75, c: R.blue }];
    const at = (p) => [C0[0] + p[0], C0[1] + p[1]];
    // the two slots
    shape(C0[0] - 69, C0[1] - 5, C0[0] + 69, C0[1] + 5, (x, y) => (Math.abs(y - C0[1]) < 4.5 && Math.abs(x - C0[0]) < 68.5 ? (Math.abs(y - C0[1]) < 2 ? K : R.steel[1]) : -1));
    shape(C0[0] - 5, C0[1] - 69, C0[0] + 5, C0[1] + 69, (x, y) => (Math.abs(x - C0[0]) < 4.5 && Math.abs(y - C0[1]) < 68.5 ? (Math.abs(x - C0[0]) < 2 ? K : R.steel[1]) : -1));
    // pens' traces (one whole turn: the full ellipses)
    for (const p of pens) trail((tau) => at(S_.trSolve(S_.trPsi(tau), p.f).P), t, S_.BAR, 110, [WH, p.c[2], p.c[1], p.c[1], p.c[0]], 1);
    const q = S_.trSolve(S_.trPsi(t), 0.5), A = at(q.A), B = at(q.B);
    link(A[0], A[1], B[0], B[1], R.steel, 3); // the bar
    for (const [s, col] of [[A, R.gold], [B, R.red]]) { // the two sliders in their slots
      shape(s[0] - 5, s[1] - 5, s[0] + 5, s[1] + 5, (x, y) => (Math.abs(x - s[0]) < 4.6 && Math.abs(y - s[1]) < 4.6 ? col[1] : -1));
    }
    for (const p of pens) { const P = at(S_.trSolve(S_.trPsi(t), p.f).P); discP(P[0], P[1], 3.6, K); discP(P[0], P[1], 2.6, p.c[2]); px(P[0] - 1, P[1] - 1, WH); }
  }

  // ================= title + frame composition =================
  function drawTitle(sc, t) {
    const age = t - sc.t0;
    const nT = Math.floor(age / 0.03) + 1, nS = Math.floor((age - 0.38) / 0.018) + 1;
    const acc = R[sc.acc];
    text(sc.name, CX, 38, 2, WH, acc[0], nT);
    if (nT < sc.name.length) { const x = Math.round(CX - textW(sc.name, 2) / 2) + nT * 12; rectP(x, 38, 10, 14, WH); }
    if (nS > 0) text(sc.sub, CX, 58, 1, R.steel[2], K, nS);
  }
  const SCENES = [sceneYoke, scenePeau, sceneHoeken, sceneTrammel];

  function frame(t) {
    const sc = S.sceneAt(t);
    buf = A;
    A.fill(BGI);
    SCENES[sc.i](t);
    drawTitle(sc, t);
    const fi = Math.floor((t - sc.t0) * S.FPS + 1e-6); // frame number within the scene
    if (sc.i > 0 && fi < 3) { // the cut: one all-white frame, then a dithered fade (so the cut is the steepest picture change)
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
