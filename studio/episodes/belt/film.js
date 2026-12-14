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
  const BGI = addc('#0f2f2a'); // ONE flat background colour for the whole film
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
  // ================= the belt drive =================
  // belt path = two straight runs + two arcs; the same function places the dashes and spins the pulleys
  function beltPath(c) {
    const r1 = c.rA + 1.8, r2 = c.rB + 1.8, d = c.bx - c.ax, y = c.cy;
    const A = [c.ax, y], B = [c.bx, y];
    const segs = [];
    const line = (p, q) => segs.push({ k: 'l', p, q, len: Math.hypot(q[0] - p[0], q[1] - p[1]) });
    const arc = (ctr, r, a0, da) => segs.push({ k: 'a', ctr, r, a0, da, len: Math.abs(da) * r });
    const pt = (o, r, ang) => [o[0] + r * Math.cos(ang), o[1] + r * Math.sin(ang)];
    if (!c.cross) {
      const al = Math.asin((r1 - r2) / d), th = PI / 2 - al;
      line(pt(A, r1, -th), pt(B, r2, -th));
      arc(B, r2, -th, PI - 2 * al);
      line(pt(B, r2, th), pt(A, r1, th));
      arc(A, r1, th, PI + 2 * al);
    } else {
      const be = Math.asin((r1 + r2) / d), th = PI / 2 - be;
      line(pt(A, r1, -th), pt(B, r2, PI / 2 + be));
      arc(B, r2, PI / 2 + be, -(PI + 2 * be));
      line(pt(B, r2, -(PI / 2 + be)), pt(A, r1, th));
      arc(A, r1, th, PI + 2 * be);
    }
    let L = 0;
    for (const s of segs) { s.s0 = L; L += s.len; }
    const pos = (s) => {
      s = mod(s, L);
      for (const g of segs) {
        if (s <= g.s0 + g.len) {
          const f = (s - g.s0) / g.len;
          if (g.k === 'l') return [lerp(g.p[0], g.q[0], f), lerp(g.p[1], g.q[1], f)];
          const a = g.a0 + g.da * f;
          return [g.ctr[0] + g.r * Math.cos(a), g.ctr[1] + g.r * Math.sin(a)];
        }
      }
      return segs[0].p;
    };
    return { segs, L, pos, r1, r2 };
  }
  const PATHS = SC.map(beltPath);

  // a pulley: flanged rim, 3 spokes, hub, and one white notch on the rim so you can see it turn
  function pulleyFn(cx, cy, R0, ang, col) {
    return (x, y) => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
      if (r > R0) return -1;
      const a = wrapPi(Math.atan2(dy, dx) - ang);
      if (r < 1.3) return K;
      if (r < 4.5) return R.steel[1];
      if (r > R0 - 3.2) return Math.abs(a) < 0.13 && r > R0 - 2.6 ? WH : col[1];
      const sp = TAU / 3, s = wrapPi(a) / sp;
      if (Math.abs(s - Math.round(s)) * sp * r < 2.4) return col[1];
      return col[0];
    };
  }

  function sceneBelt(t) {
    const st = S.belt(t), c = st.s, P = PATHS[c.i];
    const sOff = st.u * P.L;
    // frame: base plate and the two posts holding the axles
    const base = c.cy + 44;
    rectP(c.ax - 24, base, c.bx - c.ax + 48, 5, K); rectP(c.ax - 23, base + 1, c.bx - c.ax + 46, 3, R.steel[0]);
    rectP(c.ax - 23, base + 1, c.bx - c.ax + 46, 1, R.steel[1]);
    for (const x of [c.ax, c.bx]) { rectP(x - 3, c.cy, 7, base - c.cy, K); rectP(x - 2, c.cy, 5, base - c.cy, R.steel[0]); rectP(x - 2, c.cy, 1, base - c.cy, R.steel[1]); }
    // pulleys (belt rides on top)
    const angA = sOff / P.r1, angB = (c.cross ? -1 : 1) * sOff / P.r2;
    for (const [cx, R0, ang, col] of [[c.ax, c.rA, angA, R[c.colA]], [c.bx, c.rB, angB, R[c.colB]]]) shape(cx - R0 - 2, c.cy - R0 - 2, cx + R0 + 2, c.cy + R0 + 2, pulleyFn(cx, c.cy, R0, ang, col));
    // the belt: outline pass, body pass, moving dashes
    const per = P.L / S.NDASH;
    const pass = (segs, rad, colf) => {
      for (const g of segs) for (let s = g.s0; s < g.s0 + g.len; s += 0.6) { const p = P.pos(s); discP(p[0], p[1], rad, colf(s)); }
    };
    const dashCol = (s) => (mod(s - sOff, per) < 5 ? R.gold[2] : R.steel[0]);
    const main = c.cross ? [P.segs[0], P.segs[1], P.segs[3]] : P.segs, last = c.cross ? [P.segs[2]] : [];
    pass(main, 2.6, () => K); pass(main, 1.6, dashCol);
    if (last.length) { pass(last, 2.6, () => K); pass(last, 1.6, dashCol); }
    // the axles, on top
    for (const x of [c.ax, c.bx]) { discP(x, c.cy, 3.4, K); discP(x, c.cy, 2.3, R.steel[2]); px(x - 1, c.cy - 1, WH); }
    // readout
    text(c.read, CX, 216, 2, WH, R[c.acc][0]);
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

  function frame(t) {
    const sc = S.sceneAt(t);
    buf = A;
    A.fill(BGI);
    sceneBelt(t);
    drawTitle(sc, t);
    const fi = Math.floor((t - sc.t0) * S.FPS + 1e-6);
    if (sc.i > 0 && fi < 3) { // the cut: one all-white frame, then a dithered fade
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
      ctx.drawImage(off, 0, 0, LW, LH, 0, 0, W, H);
    },
    post: { paper: 0, vignette: 0, grain: 0 },
    fadeOut: 0,
  });
})();
