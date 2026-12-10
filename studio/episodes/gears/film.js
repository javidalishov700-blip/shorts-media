// THE FILM: draws frame t as true 8-bit pixel art.
// Everything is rasterised into a 180x320 buffer of palette indices (one logical pixel = 6 screen pixels),
// then scaled up with hard edges and a light CRT scanline pass. Every frame is a pure function of t.
(function () {
  const U = globalThis.U, S = globalThis.SCORE, Studio = globalThis.Studio, G = globalThis.G;
  const { clamp, lerp, ease } = U;
  const PI = Math.PI, TAU = PI * 2;
  const W = G.W, H = G.H;
  const PXS = 6, LW = Math.round(W / PXS), LH = Math.round(H / PXS); // 180 x 320
  const { mech, SC, ev, BEAT } = S;
  const CX = 79; // centre of the safe column (the right ~23 px are covered by the Shorts buttons)

  // ================= palette =================
  const HEX = [];
  const addc = (h) => (HEX.push(h), HEX.length - 1);
  const K = addc('#0a0b1a'), WH = addc('#f4f1ea');
  const BGS = [['#141a3b', '#1f2a5a'], ['#2a1740', '#40256a'], ['#0e2b35', '#18495c'], ['#321623', '#56223c'],
    ['#14301a', '#24502c'], ['#33260f', '#54401a'], ['#14283c', '#1e3f66'], ['#2a1740', '#40256a']].map(([a, b]) => [addc(a), addc(b)]);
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

  // ================= background =================
  function drawBG(sc, t) {
    const [dk, md] = BGS[sc.bg];
    for (let y = 0; y < LH; y++) {
      const f = 0.06 + 0.72 * (y / LH) * (y / LH);
      for (let x = 0; x < LW; x++) buf[y * LW + x] = bay(x, y) < f ? md : dk;
    }
    // blueprint dots
    for (let y = 8; y < LH; y += 16) for (let x = 8; x < LW; x += 16) buf[y * LW + x] = md;
    // twinkling stars
    for (let i = 0; i < 16; i++) {
      const x = Math.floor(U.hash(sc.i, i, 1) * LW), y = Math.floor(U.hash(sc.i, i, 2) * LH * 0.8);
      const ph = Math.sin(t * (1.5 + U.hash(i, 3) * 2) + i * 2.1);
      if (ph > 0.55) buf[y * LW + x] = WH; else if (ph > 0.0) buf[y * LW + x] = R.steel[1];
    }
  }

  // ================= scene 0: gear train =================
  const MOD = 1.625; // pixels of pitch radius per tooth
  const TR = [
    { n: 14, x: 36, y: 108, col: 'gold' },
    { n: 18, p: 0, phi: 15, col: 'steel' },
    { n: 10, p: 1, phi: 100, col: 'blue' },
    { n: 14, p: 2, phi: 160, col: 'red' },
    { n: 20, p: 2, phi: 40, col: 'green' },
    { n: 12, p: 3, phi: 70, col: 'purple' },
  ];
  TR.forEach((g) => {
    g.rp = MOD * g.n;
    if (g.p !== undefined) { const P = TR[g.p], a = (g.phi * PI) / 180; g.a = a; g.x = P.x + (P.rp + g.rp) * Math.cos(a); g.y = P.y + (P.rp + g.rp) * Math.sin(a); }
  });
  function sceneGears(t) {
    const ang = [];
    TR.forEach((g, i) => { ang[i] = i === 0 ? mech.trainAngle(t) : meshAngle(ang[g.p], TR[g.p].n, g.n, g.a); });
    TR.forEach((g, i) => {
      const age = t - mech.trainAppear[i] - SC[0].t0;
      if (age < 0) return;
      drawGear(g.x, g.y, g.n, g.rp, ang[i], { col: R[g.col], flash: age < 2 / S.FPS && i > 0 }); // a white pop for 2 frames
    });
    // the hand crank on the driver
    const g = TR[0], ca = ang[0] + PI * 0.3, kx = g.x + Math.cos(ca) * 12, ky = g.y + Math.sin(ca) * 12;
    lineP(g.x, g.y, kx, ky, K, 4); lineP(g.x, g.y, kx, ky, R.steel[2], 2);
    discP(kx, ky, 3.4, K); discP(kx, ky, 2.4, R.pink[1]); px(kx - 1, ky - 1, R.pink[2]);
  }

  // ================= scene 1: cam + follower rings a bell =================
  const CAM = { ax: CX, ay: 208, R0: 15, L: 21 };
  const camR = (phi) => CAM.R0 + CAM.L * Math.pow((1 + Math.cos(phi)) / 2, 3);
  function camSupport(psi) { let h = -1e9; for (let i = 0; i < 120; i++) { const phi = (i * TAU) / 120, y = -camR(phi) * Math.sin(psi + phi); if (y > h) h = y; } return h; }
  function sceneCam(t) {
    const psi = mech.camPsi(t), h = camSupport(psi);
    const yF = CAM.ay - h + 1; // follower foot (bottom of the flat plate), resting on the cam
    const yG = 156; // guide block bottom (fixed)
    const yTop = yF - 50; // rod top / hammer
    // machine plate
    shape(56, 88, 102, 247, (x, y) => (x >= 58 && x <= 100 && y >= 90 && y <= 245 ? R.steel[0] : -1), {});
    for (const [rx, ry] of [[62, 94], [96, 94], [62, 240], [96, 240]]) { px(rx, ry, R.steel[2]); px(rx, ry + 1, K); }
    // bracket + bell
    rectP(64, 90, 30, 4, K); rectP(65, 90, 28, 3, R.steel[1]);
    let hit = -1; for (const th of ev.camHits) if (th <= t) hit = th;
    const dtB = hit < 0 ? 9 : t - hit;
    const shake = dtB < 0.35 ? Math.round(Math.sin(dtB * 90) * 2.4 * Math.exp(-dtB * 9)) : 0;
    const bx = CX + shake, by = 109;
    shape(bx - 15, by - 14, bx + 15, by + 15, (x, y) => {
      const dx = x - bx;
      let hw;
      if (y < by - 4) { const q = y - (by - 4); hw = Math.sqrt(Math.max(0, 81 - q * q)); } // dome
      else if (y < by + 8) hw = 9 + (y - (by - 4)) * 0.5; // flare
      else if (y < by + 11) hw = 14; // lip
      else return -1;
      return Math.abs(dx) <= hw ? R.gold[1] : -1;
    });
    discP(bx, by + 13, 2.4, K); discP(bx, by + 13, 1.6, R.gold[2]);
    if (dtB < 0.14) { // "ding" rays
      const k = dtB < 0.07 ? 5 : 8;
      lineP(bx - 17, by - 2, bx - 17 - k, by - 6, WH); lineP(bx + 17, by - 2, bx + 17 + k, by - 6, WH);
      lineP(bx - 18, by + 4, bx - 18 - k, by + 5, WH); lineP(bx + 18, by + 4, bx + 18 + k, by + 5, WH);
    }
    // guide block (fixed)
    shape(CX - 14, 146, CX + 14, yG + 1, (x, y) => (Math.abs(x - CX) <= 13 && y >= 148 && y <= yG ? R.steel[1] : -1));
    // rod, hammer head, foot plate
    rectP(CX - 3, yTop, 6, yF - yTop, K); rectP(CX - 2, yTop, 4, yF - yTop, R.steel[2]); rectP(CX - 2, yTop, 1, yF - yTop, WH);
    shape(CX - 8, yTop - 6, CX + 8, yTop + 1, (x, y) => (Math.abs(x - CX) <= 7 && y >= yTop - 5 && y <= yTop ? R.red[1] : -1));
    shape(CX - 15, yF - 6, CX + 15, yF + 1, (x, y) => (Math.abs(x - CX) <= 14 && y >= yF - 5 && y <= yF ? R.red[1] : -1));
    // spring between guide and foot (in front of the rod)
    const sy0 = yG + 1, sy1 = yF - 6, N = 6;
    const pts = [[CX, sy0]];
    for (let k = 1; k < N; k++) pts.push([CX + (k % 2 ? 9 : -9), sy0 + ((sy1 - sy0) * k) / N]);
    pts.push([CX, sy1]);
    for (let k = 0; k + 1 < pts.length; k++) lineP(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], K, 4);
    for (let k = 0; k + 1 < pts.length; k++) lineP(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], R.steel[2], 2);
    // the cam
    const cdx = Math.cos(psi) * 9, cdy = Math.sin(psi) * 9;
    shape(CAM.ax - 40, CAM.ay - 40, CAM.ax + 40, CAM.ay + 40, (x, y) => {
      const dx = x - CAM.ax, dy = y - CAM.ay, r = Math.hypot(dx, dy);
      if (r > camR(Math.atan2(dy, dx) - psi)) return -1;
      if (r < 1.4) return K;
      if (r < 5) return R.steel[1];
      if (Math.hypot(x - CAM.ax - cdx, y - CAM.ay - cdy) < 3.3) return -1; // a window that shows the turn
      return R.gold[1];
    });
  }

  // ================= scene 2: Geneva drive =================
  const GV = { dx: CX, dy: 124, ox: CX, oy: 186, a: 62 };
  GV.r = GV.a * Math.sin(PI / 4); GV.R2 = GV.a * Math.cos(PI / 4) + 0.8; GV.rl = GV.r - 2.5; GV.pinR = 3.3;
  function genevaWheel(theta) {
    const thE = PI / 4, tt = wrapPi(theta), k = Math.floor((theta + PI) / TAU);
    let q;
    if (Math.abs(tt) < thE) {
      const beta = PI / 2 + tt, rx = GV.r * Math.cos(beta), ry = GV.r * Math.sin(beta) + (GV.dy - GV.oy);
      q = wrapPi(Math.atan2(ry, rx) + PI / 2);
    } else q = tt > 0 ? -PI / 4 : PI / 4;
    return -PI / 2 - (PI / 2) * k + q;
  }
  function sceneGeneva(t) {
    const theta = mech.genevaTheta(t), beta = PI / 2 + theta, wAng = genevaWheel(theta);
    const pinx = GV.dx + GV.r * Math.cos(beta), piny = GV.dy + GV.r * Math.sin(beta);
    const SECT = [R.blue, R.green, R.gold, R.pink];
    const inNotch = (x, y) => Math.abs(wrapPi(Math.atan2(y - GV.dy, x - GV.dx) - beta)) < 1.0;
    // driven wheel (4 slots), the driver's locking disc cuts concave arcs into its rim
    shape(GV.ox - GV.R2 - 2, GV.oy - GV.R2 - 2, GV.ox + GV.R2 + 2, GV.oy + GV.R2 + 2, (x, y) => {
      const dx = x - GV.ox, dy = y - GV.oy, r = Math.hypot(dx, dy);
      if (r > GV.R2) return -1;
      if (Math.hypot(x - GV.dx, y - GV.dy) < GV.rl + 1.5 && !inNotch(x, y)) return -1;
      const rel = wrapPi(Math.atan2(dy, dx) - wAng);
      for (let m = 0; m < 4; m++) {
        const s = wAng + (m * PI) / 2, along = dx * Math.cos(s) + dy * Math.sin(s), perp = -dx * Math.sin(s) + dy * Math.cos(s);
        if (along > 15.5 && Math.abs(perp) < 3.9) return -1;
      }
      if (r < 1.5) return K;
      if (r < 9) return R.steel[1];
      if (r < 19) return R.steel[0];
      return SECT[Math.floor(mod(rel, TAU) / (PI / 2)) % 4][1];
    });
    // driver: locking disc with a notch, arm, pin
    shape(GV.dx - GV.rl - 2, GV.dy - GV.rl - 2, GV.dx + GV.rl + 2, GV.dy + GV.rl + 6, (x, y) => {
      const dx = x - GV.dx, dy = y - GV.dy, r = Math.hypot(dx, dy);
      const ax = pinx - GV.dx, ay = piny - GV.dy, L2 = ax * ax + ay * ay, u = clamp((dx * ax + dy * ay) / L2);
      const dArm = Math.hypot(dx - ax * u, dy - ay * u);
      if (Math.hypot(x - pinx, y - piny) < GV.pinR) return R.gold[2];
      if (r < 1.5) return K;
      if (r < 6) return R.steel[1];
      if (dArm < 2.7 && u < 1) return R.red[1];
      if (r < GV.rl) { if (inNotch(x, y)) return -1; return r > GV.rl - 4 ? R.steel[1] : (r > GV.rl - 8 ? R.steel[0] : R.purple[0]); }
      return -1;
    });
  }

  // ================= scene 3: piston engine =================
  const PS = { cx: CX, cy: 205, rc: 14, L: 62, bore: 15, headY: 106 };
  const pistonY = (g) => PS.cy - (PS.rc * Math.cos(g) + Math.sqrt(PS.L * PS.L - Math.pow(PS.rc * Math.sin(g), 2)));
  function scenePiston(t) {
    const g = mech.pistonGamma(t), py = pistonY(g);
    const cpx = PS.cx + PS.rc * Math.sin(g), cpy = PS.cy - PS.rc * Math.cos(g);
    // cylinder block: dark bore with steel walls and head
    shape(PS.cx - 22, 98, PS.cx + 22, 178, (x, y) => {
      if (y < 100 || y > 176) return -1;
      const ax = Math.abs(x - PS.cx);
      if (ax > 19) return -1;
      if (y <= PS.headY || ax >= PS.bore) return R.steel[1];
      return K;
    });
    // spark plug + exhaust pipe on the head
    rectP(PS.cx - 2, 94, 5, 7, K); rectP(PS.cx - 1, 95, 3, 6, R.steel[2]); px(PS.cx, 95, WH);
    shape(PS.cx + 16, 99, PS.cx + 31, 114, (x, y) => (x >= PS.cx + 17 && x <= PS.cx + 30 && y >= 101 && y <= 106 || x >= PS.cx + 26 && x <= PS.cx + 30 && y >= 101 && y <= 112 ? R.steel[1] : -1));
    // flywheel
    drawGear(PS.cx, PS.cy, 16, 28, g, { col: R.blue, th: 3, spokes: 4, rim: 5, hub: 6, mark: false });
    // combustion flame in the gap above the piston crown: hot core at the plug, cooling to red, gone after the power stroke
    const crown = py - 14, gap = crown - PS.headY - 1;
    const gm = mod(g + 0.15, TAU), fire = gm < PI * 0.9 ? Math.exp(-gm / 0.8) : 0; // 1 at TDC, fading
    if (gap > 1 && fire > 0.12) {
      const fl = Math.floor(t * 15);
      for (let y = PS.headY + 1; y < crown; y++) for (let x = PS.cx - PS.bore + 1; x < PS.cx + PS.bore; x++) {
        const dd = Math.hypot((x - PS.cx) * 0.8, y - PS.headY - 1) / Math.max(4, gap);
        const w = dd + (bay(x + fl * 3, y + fl) - 0.5) * 0.5; // dithered edge that boils
        px(x, y, w < 0.3 * fire ? R.gold[2] : w < 0.7 * fire ? R.gold[1] : w < 1.1 * fire ? R.red[1] : K);
      }
    }
    // connecting rod
    lineP(PS.cx, py, cpx, cpy, K, 6); lineP(PS.cx, py, cpx, cpy, R.green[1], 4); lineP(PS.cx - 1, py, cpx - 1, cpy, R.green[2], 1);
    // piston (crown to skirt) with rings
    shape(PS.cx - 15, crown - 1, PS.cx + 15, py + 8, (x, y) => (Math.abs(x - PS.cx) <= 14 && y >= crown && y <= py + 6 ? ((y - crown) % 5 === 3 ? R.gold[0] : R.gold[1]) : -1));
    discP(PS.cx, py, 2.4, K); px(PS.cx, py, R.steel[2]);
    // crank pin
    discP(cpx, cpy, 4.2, K); discP(cpx, cpy, 3.2, R.gold[1]); px(cpx - 1, cpy - 1, R.gold[2]);
    discP(PS.cx, PS.cy, 2.4, K); px(PS.cx, PS.cy, R.steel[2]);
    // exhaust puffs, one per power stroke
    for (const t0 of ev.pistonTDC) {
      const age = t - (t0 + 0.08);
      if (age < 0 || age > 0.9) continue;
      const x = PS.cx + 29 + age * 16 + Math.sin(age * 9) * 2, y = 100 - age * 22, r = 2 + age * 4;
      discP(x, y, r, age < 0.5 ? R.steel[2] : R.steel[1]);
      if (r > 3) discP(x, y, r - 2, age < 0.5 ? WH : R.steel[2]);
    }
  }

  // ================= scene 4: planetary gears =================
  const PL = { cx: CX, cy: 166, ns: 12, np: 12, nr: 36, M: 58 / 36 };
  PL.rs = PL.M * PL.ns; PL.rp = PL.M * PL.np; PL.rR = PL.M * PL.nr; PL.orb = PL.rs + PL.rp; PL.th = 4;
  function scenePlanet(t) {
    const c = mech.carrierAngle(t);
    // ring gear (fixed): internal teeth
    const rIn = PL.rR + PL.th / 2, rOut = 69, pitchR = TAU / PL.nr;
    shape(PL.cx - rOut - 2, PL.cy - rOut - 2, PL.cx + rOut + 2, PL.cy + rOut + 2, (x, y) => {
      const dx = x - PL.cx, dy = y - PL.cy, r = Math.hypot(dx, dy);
      if (r > rOut) return -1;
      const q = Math.atan2(dy, dx) / pitchR, d = Math.abs(q - Math.round(q));
      if (r < rIn - PL.th * prof(d)) return -1;
      return r > rOut - 4 ? R.steel[0] : R.steel[1];
    });
    for (let i = 0; i < 12; i++) { const a = (i * TAU) / 12 + 0.26; px(PL.cx + Math.cos(a) * 66, PL.cy + Math.sin(a) * 66, R.steel[2]); }
    const PCOL = ['blue', 'green', 'pink'];
    // carrier arms
    const pl = [0, 1, 2].map((i) => { const f = c + (i * TAU) / 3; return { f, x: PL.cx + PL.orb * Math.cos(f), y: PL.cy + PL.orb * Math.sin(f) }; });
    for (const p of pl) { lineP(PL.cx, PL.cy, p.x, p.y, K, 7); lineP(PL.cx, PL.cy, p.x, p.y, R.purple[1], 5); lineP(PL.cx - 1, PL.cy - 1, p.x - 1, p.y - 1, R.purple[2], 1); }
    // planets: spin at (1 - nr/np) * carrier + phase
    pl.forEach((p, i) => {
      const ap = p.f * (1 - PL.nr / PL.np) + PI / PL.np;
      drawGear(p.x, p.y, PL.np, PL.rp, ap, { col: R[PCOL[i]], th: 3.2, spokes: 3, hub: 5, rim: 3.2 });
    });
    // sun
    drawGear(PL.cx, PL.cy, PL.ns, PL.rs, 4 * c + (5 * PI) / 6, { col: R.gold, th: 3.2, spokes: 3, hub: 5, rim: 3.2 });
    // carrier hub + pins
    discP(PL.cx, PL.cy, 4, K); discP(PL.cx, PL.cy, 3, R.purple[2]); px(PL.cx, PL.cy, K);
    for (const p of pl) { discP(p.x, p.y, 3.4, K); discP(p.x, p.y, 2.4, R.purple[2]); }
  }

  // ================= scene 5: escapement =================
  const ES = { px: CX, py: 100, wx: CX, wy: 150, wr: 28, n: 15, len: 118 };
  function sceneEscape(t) {
    const th = mech.pendulum(t), bx = ES.px + ES.len * Math.sin(th), by = ES.py + ES.len * Math.cos(th);
    // rod (behind everything) and the extreme marks
    for (const sgn of [-1, 1]) {
      const a = sgn * mech.pendAmp, mx = ES.px + (ES.len + 16) * Math.sin(a), my = ES.py + (ES.len + 16) * Math.cos(a);
      const lit = Math.abs(th - sgn * mech.pendAmp) < 0.04;
      rectP(Math.round(mx) - 1, Math.round(my) - 1, 3, 3, lit ? WH : R.steel[0]);
    }
    lineP(ES.px, ES.py, bx, by, K, 4); lineP(ES.px, ES.py, bx, by, R.steel[2], 2);
    // bob with a short motion trail
    for (let k = 3; k >= 1; k--) {
      const tp = mech.pendulum(t - k / 30), gx = ES.px + ES.len * Math.sin(tp), gy = ES.py + ES.len * Math.cos(tp);
      for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) if (i * i + j * j <= 81 && (i + j + k) % 2 === 0 && bay(Math.round(gx) + i, Math.round(gy) + j) < 0.5 - k * 0.1) px(gx + i, gy + j, R.red[0]);
    }
    shape(bx - 11, by - 11, bx + 11, by + 11, (x, y) => (Math.hypot(x - bx, y - by) <= 9.5 ? (Math.hypot(x - bx, y - by) < 2 ? K : R.red[1]) : -1));
    px(bx - 3, by - 4, WH); px(bx - 4, by - 3, WH);
    // escape wheel: one tooth per beat, snapping with a small overshoot
    const s = (t - SC[5].t0) / BEAT, k = Math.floor(s), f = clamp((s - k) / 0.22);
    const wa = (TAU / ES.n) * (k + ease.outBack(f, 2.2));
    const th2 = 5, rr = ES.wr - th2, pitch = TAU / ES.n;
    shape(ES.wx - ES.wr - 2, ES.wy - ES.wr - 2, ES.wx + ES.wr + 2, ES.wy + ES.wr + 2, (x, y) => {
      const dx = x - ES.wx, dy = y - ES.wy, r = Math.hypot(dx, dy);
      if (r > ES.wr) return -1;
      const a = Math.atan2(dy, dx) - wa, u = mod(a / pitch, 1);
      if (r > rr + th2 * u) return -1;
      if (r < 1.4) return K;
      if (r < 5) return R.steel[1];
      if (r > rr - 4) return R.gold[1];
      const sp = TAU / 5, sa = mod(a, sp), dd = Math.min(sa, sp - sa);
      return dd * r < 2.4 ? R.gold[1] : -1;
    });
    // anchor: two legs from the pivot down to the pallets, rocking with the pendulum
    const aa = (th * 14) / 28 * 0.85;
    const leg = (side) => {
      const ang = PI / 2 + side * 0.5 + aa, x1 = ES.px + Math.cos(ang) * 33, y1 = ES.py + Math.sin(ang) * 33;
      lineP(ES.px, ES.py, x1, y1, K, 5); lineP(ES.px, ES.py, x1, y1, R.steel[1], 3); lineP(ES.px, ES.py, x1, y1, R.steel[2], 1);
      const hx = x1 - side * 5, hy = y1 + 2; // the pallet: a small hook reaching into the teeth
      lineP(x1, y1, hx, hy, K, 5); lineP(x1, y1, hx, hy, R.steel[2], 3);
    };
    leg(-1); leg(1);
    discP(ES.px, ES.py, 4.2, K); discP(ES.px, ES.py, 3.2, R.steel[2]); px(ES.px, ES.py, K);
    // TICK / TOCK labels
    for (const e of ev.escape) {
      const age = t - e.t;
      if (age < 0 || age > 0.3) continue;
      const lbl = e.side === 'tick' ? 'TICK' : 'TOCK', cx = e.side === 'tick' ? 31 : 127;
      text(lbl, cx, 224, 2, age < 0.1 ? WH : R.gold[2], K);
    }
  }

  // ================= scene 6: rack & pinion =================
  const RK = { cx: CX, cy: 168, n: 20, rp: 32.5, th: 3.6 };
  function sceneRack(t) {
    const al = mech.rackAlpha(t), vel = Math.sin(((t - SC[6].t0) * TAU) / (4 * BEAT)); // sign of the pinion's motion
    const p = (TAU * RK.rp) / RK.n, gapOff = RK.rp * PI / 2;
    const yTopP = RK.cy - RK.rp, yBotP = RK.cy + RK.rp;
    // housings
    for (const y of [104, 226]) { rectP(0, y, LW, 8, K); rectP(0, y + 1, LW, 6, R.steel[0]); rectP(0, y + 1, LW, 1, R.steel[1]); }
    const rackFn = (up, gapX, col) => (x, y) => {
      const yy = up ? y - yTopP : yBotP - y;
      const q = mod(x - gapX, p) / p, d = Math.abs(q - 0.5 + 0.5 - Math.round(q)); // distance to the nearest GAP centre in pitches
      const dTooth = Math.abs(0.5 - Math.abs(q - Math.round(q)) ) ; // distance to the nearest tooth centre
      const edge = -RK.th / 2 + RK.th * prof(dTooth);
      if (yy > edge) return -1;
      if (yy < -RK.th / 2 - 13) return -1;
      const stripe = Math.floor((x - gapX) / (p * 3)) % 2 === 0;
      return yy < -RK.th / 2 - 1 ? (stripe ? col[1] : col[0]) : col[1];
    };
    const topGap = RK.cx + RK.rp * al + gapOff, botGap = RK.cx - RK.rp * al + gapOff;
    shape(-2, yTopP - RK.th / 2 - 16, LW + 2, yTopP + RK.th / 2 + 2, rackFn(true, topGap, R.blue));
    shape(-2, yBotP - RK.th / 2 - 2, LW + 2, yBotP + RK.th / 2 + 16, rackFn(false, botGap, R.green));
    // direction chevrons on the racks
    for (const [y, dirn, col] of [[yTopP - 9, 1, R.blue[2]], [yBotP + 9, -1, R.green[2]]]) {
      const s = vel > 0 ? dirn : -dirn, off = ((s > 0 ? al : -al) * RK.rp * (s > 0 ? 1 : 1)) % 40;
      for (let i = -1; i < 5; i++) {
        const x = mod(i * 40 + (dirn > 0 ? RK.rp * al : -RK.rp * al), 200) - 20;
        if (Math.abs(vel) < 0.12) continue;
        const sgn = vel > 0 ? dirn : -dirn;
        lineP(x - 2 * sgn, y - 2, x + sgn, y, col); lineP(x - 2 * sgn, y + 2, x + sgn, y, col);
      }
    }
    // the pinion
    drawGear(RK.cx, RK.cy, RK.n, RK.rp, al, { col: R.gold, th: RK.th, spokes: 5, hub: 6, rim: 4 });
  }

  // ================= scene 7: the gear wall (finale) =================
  function sceneWall(t) {
    const th = mech.wallAngle(t), n = 12, rp = MOD * n, step = 2 * rp;
    const COLS = ['gold', 'red', 'green', 'blue', 'purple', 'pink'];
    const c = [];
    for (let j = 0; j < 4; j++) { c[j] = []; for (let i = 0; i < 4; i++) {
      if (i === 0 && j === 0) c[j][i] = 0;
      else if (i === 0) c[j][i] = -PI / n - c[j - 1][i];
      else c[j][i] = PI - PI / n - c[j][i - 1];
    } }
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const x = 18.5 + step * i, y = 102 + step * j, s = (i + j) % 2 ? -1 : 1;
      drawGear(x, y, n, rp, s * th + c[j][i], { col: R[COLS[(i + 2 * j) % 6]], mark: (i + j) % 3 === 0 });
    }
  }

  // ================= title + frame composition =================
  function drawTitle(sc, t) {
    const age = t - sc.t0;
    const nT = Math.floor(age / 0.03) + 1, nS = Math.floor((age - 0.38) / 0.018) + 1;
    const acc = R[sc.acc];
    text(sc.name, CX, 40, 2, WH, acc[0], nT);
    if (nS > 0) text(sc.sub, CX, 58, 1, R.steel[2], K, nS);
    if (nT < sc.name.length) { const x = Math.round(CX - textW(sc.name, 2) / 2) + nT * 12; rectP(x, 40, 10, 14, WH); }
  }
  const SCENES = [sceneGears, sceneCam, sceneGeneva, scenePiston, scenePlanet, sceneEscape, sceneRack, sceneWall];

  function frame(t) {
    const sc = S.sceneAt(t);
    buf = A;
    drawBG(sc, t);
    SCENES[sc.i](t);
    drawTitle(sc, t);
    const fi = Math.floor((t - sc.t0) * S.FPS + 1e-6); // frame number within the scene
    if (sc.i > 0 && fi < 3) { // the cut: one all-white frame, then a dithered fade (so the cut is the steepest change)
      const f = [1, 0.55, 0.25][fi];
      for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) if (bay(x, y) < f || f >= 1) A[y * LW + x] = WH;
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
      ctx.drawImage(off, 0, 0, LW, LH, 0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,0.15)'; // CRT scanlines: the lower 2 px of every logical pixel row
      for (let y = 0; y < LH; y++) ctx.fillRect(0, y * PXS + PXS - 2, W, 2);
    },
    post: { paper: 0, vignette: 0, grain: 0 },
    fadeOut: 0,
  });
})();
