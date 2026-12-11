// THE SCORE: single source of truth for music AND picture.
// "Linkages that turn spinning into straight lines": 4 mechanisms x 4 bars, 8-bit pixel art on a flat background, chiptune at 140 BPM.
// All the linkage geometry lives HERE (circle intersections, inversion, ...), so picture and sound read the same motion.
(function () {
  const node = typeof require !== 'undefined';
  const U = node ? require('./engine/util') : globalThis.U;
  const MU = node ? require('./engine/music') : globalThis.MUSIC;
  const { m, makeClock, placeBar, makeChords } = MU;
  const PI = Math.PI, TAU = Math.PI * 2;

  const FPS = 30;
  const FORMAT = U.pickFormat('9:16'); // a Short: 1080x1920
  const [W, H] = U.formatSize(FORMAT);
  const SAFE = U.safeArea(W, H);
  const clock = makeClock({ bpm: 140, offset: 0 }); // 1 beat = 0.4286s, 1 bar = 1.714s
  const { T, BEAT } = clock;
  const BAR = clock.BAR;
  const DURATION = T(16); // 27.43 s = 4 scenes x 6.86 s

  // ---------- scenes (4 bars each) ----------
  const SC = [
    { id: 'yoke',    name: 'SCOTCH YOKE', sub: 'SPIN BECOMES A SINE WAVE',  acc: 'gold' },
    { id: 'peau',    name: 'PEAUCELLIER', sub: 'CIRCLE IN, LINE OUT',       acc: 'pink' },
    { id: 'hoeken',  name: 'HOEKEN LEGS', sub: 'SPIN IN, STRAIGHT STEPS',   acc: 'green' },
    { id: 'trammel', name: 'TRAMMEL',     sub: 'SLIDERS DRAW ELLIPSES',     acc: 'blue' },
  ].map((s, i) => ({ ...s, i, t0: T(i * 4), t1: T(i * 4 + 4) }));
  const S = {};
  for (const s of SC) S[s.id] = [s.t0, s.t1];
  const sceneAt = (t) => SC[Math.max(0, Math.min(SC.length - 1, Math.floor(t / (4 * BAR) + 1e-6)))]; // epsilon: exact scene starts
  const sc = (id) => SC.find((s) => s.id === id);

  // ---------- geometry helpers ----------
  // intersection of circle (P, r1) and circle (Q, r2); pick(s) chooses one of the two points
  const circ = (P, r1, Q, r2, pick) => {
    const dx = Q[0] - P[0], dy = Q[1] - P[1], d = Math.hypot(dx, dy);
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
    const mx = P[0] + (a * dx) / d, my = P[1] + (a * dy) / d;
    return pick([[mx + (h * dy) / d, my - (h * dx) / d], [mx - (h * dy) / d, my + (h * dx) / d]]);
  };

  // 1) Scotch yoke: crank radius R, pin angle psi (screen coords, y down). The yoke slides horizontally with the pin.
  const YOKE = { R: 24 };
  const yokeAngle = (t) => (TAU * (t - sc('yoke').t0)) / BAR; // one turn per bar

  // 2) Peaucellier-Lipkin cell, scaled x1.5: OA = OB = L1, rhombus side s, crank radius r with its pivot O' = O + (r, 0)
  //    and the rhombus corner C riding on the circle through O. Then P, the opposite corner, runs on a STRAIGHT line.
  const PC = { L1: 63, s: 45, r: 30, amp: 2.18 }; // amp: the crank swings +-125 degrees
  const pcPhase = (t) => PC.amp * Math.cos((TAU * (t - sc('peau').t0)) / (2 * BAR)); // an extreme on every bar line
  function pcSolve(ph) {
    const C = [PC.r + PC.r * Math.cos(ph), PC.r * Math.sin(ph)]; // relative to O; ph = 0 is the far point of the circle (OC = 2r)
    const d = Math.hypot(C[0], C[1]), u = [C[0] / d, C[1] / d], n = [-u[1], u[0]];
    const a = (PC.L1 * PC.L1 - PC.s * PC.s + d * d) / (2 * d), h = Math.sqrt(PC.L1 * PC.L1 - a * a);
    const A = [a * u[0] + h * n[0], a * u[1] + h * n[1]], B = [a * u[0] - h * n[0], a * u[1] - h * n[1]];
    const P = [(2 * a - d) * u[0], (2 * a - d) * u[1]]; // inversion of C in the circle of radius sqrt(L1^2 - s^2)
    return { O: [0, 0], O2: [PC.r, 0], C, A, B, P };
  }

  // 3) Hoeken linkage: crank 1, ground 2, rocker 2.5, coupler 2.5, the tracing point at twice the coupler. Scale k.
  const HK = { k: 16 };
  const hkPsi = (t, phase) => PI / 2 + phase + (TAU * (t - sc('hoeken').t0)) / BAR; // the straight stretch (the foot on the ground) starts on every bar line
  function hkSolve(psi) {
    const k = HK.k, O1 = [0, 0], O2 = [2 * k, 0];
    const A = [k * Math.cos(psi), k * Math.sin(psi)];
    const B = circ(A, 2.5 * k, O2, 2.5 * k, (s) => (s[0][1] < s[1][1] ? s[0] : s[1]));
    const P = [A[0] + 2 * (B[0] - A[0]), A[1] + 2 * (B[1] - A[1])];
    const f = (p) => [p[0], -p[1]]; // flip y: the straight part is at the bottom of the screen (y down)
    return { O1, O2, A: f(A), B: f(B), P: f(P) };
  }

  // 4) Trammel of Archimedes: a bar of length L, one end on the x-slot, the other on the y-slot. A point a fraction f from B
  //    on the bar traces an ellipse with semi-axes f*L and (1-f)*L.
  const TR = { L: 60 };
  const trPsi = (t) => (TAU * (t - sc('trammel').t0)) / BAR; // A reaches an end of its slot at psi = 0, PI; B at PI/2, 3PI/2
  function trSolve(psi, f) {
    const A = [TR.L * Math.cos(psi), 0], B = [0, TR.L * Math.sin(psi)];
    return { A, B, P: [B[0] + f * (A[0] - B[0]), B[1] + f * (A[1] - B[1])] };
  }

  // ---------- harmony / melody (same chiptune family as the other episodes) ----------
  const { chords, chordAt } = makeChords(clock, {
    Am: { notes: ['A3', 'C4', 'E4'], bass: 'A2' },
    F: { notes: ['F3', 'A3', 'C4'], bass: 'F2' },
    C: { notes: ['C4', 'E4', 'G4'], bass: 'C3' },
    G: { notes: ['G3', 'B3', 'D4'], bass: 'G2' },
    Dm: { notes: ['D4', 'F4', 'A4'], bass: 'D3' },
    E: { notes: ['E3', 'G#3', 'B3'], bass: 'E2' },
  }, ['Am', 'G', 'F', 'E', 'Am', 'G', 'F', 'E', 'Dm', 'Am', 'F', 'G', 'C', 'G', 'Am', 'E'].map((n, b) => [b, 0, 4, n]));
  const MEL = {
    Am: [['E5', 0, 1], ['A5', 1, 1], ['C6', 2, 2], ['B5', 4, 1], ['A5', 5, 1], ['E5', 6, 2]],
    G: [['D5', 0, 1], ['G5', 1, 1], ['B5', 2, 2], ['A5', 4, 1], ['G5', 5, 1], ['D5', 6, 2]],
    F: [['A5', 0, 2], ['G5', 2, 1], ['F5', 3, 1], ['E5', 4, 1], ['F5', 5, 1], ['A5', 6, 2]],
    E: [['E5', 0, 1], ['G#5', 1, 1], ['B5', 2, 2], ['G#5', 4, 1], ['E5', 5, 1], ['B4', 6, 2]],
    Dm: [['D5', 0, 2], ['F5', 2, 1], ['A5', 3, 1], ['F5', 4, 2], ['D5', 6, 2]],
    C: [['E5', 0, 2], ['G5', 2, 1], ['C6', 3, 1], ['G5', 4, 2], ['E5', 6, 2]],
  };
  const LEAD_BARS = ['Am', 'G', 'F', 'E', 'Am', 'G', 'F', 'E', 'Dm', 'Am', 'F', 'G', 'C', 'G', 'Am', 'E'];
  const lead = LEAD_BARS.flatMap((k, bar) => placeBar(clock, MEL[k], bar));

  // ---------- events the sound hits ----------
  const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const ev = {
    cuts: SC.map((s) => s.t0),
    yokeEnds: range(8, (k) => ({ t: sc('yoke').t0 + (k * BAR) / 2, side: k % 2 ? 'left' : 'right' })), // the yoke reaches an end of its stroke
    pcEnds: range(4, (k) => ({ t: sc('peau').t0 + k * BAR, up: k % 2 === 0 })), // the straight line is swept end to end
    pcMid: range(4, (k) => sc('peau').t0 + k * BAR + BAR / 2), // P passes the middle of its line
    plants: range(8, (k) => ({ t: sc('hoeken').t0 + (k * BAR) / 2, leg: k % 2 })), // a foot lands: alternate legs
    slotEnds: range(16, (k) => ({ t: sc('trammel').t0 + (k * BAR) / 4, slider: k % 2 ? 'B' : 'A' })), // a slider hits the end of its slot
    riser: [T(14), T(16)],
  };

  const markers = { start: SC[0].t0 };
  for (const s of SC) markers[s.id] = s.i === 0 ? SC[0].t0 : { t: s.t0, sync: 'av' }; // each cut: kick + crash + flash + new scene

  const captions = SC.map((s) => ({ t: s.t0, text: s.name }));
  const SCORE = { captions, FPS, FORMAT, W, H, SAFE, DURATION, clock, T, BEAT, BAR, m, S, SC, sceneAt, chords, chordAt, MEL, lead, ev, markers, YOKE, PC, HK, TR,
    yokeAngle, pcPhase, pcSolve, hkPsi, hkSolve, trPsi, trSolve };
  if (node) module.exports = SCORE; else globalThis.SCORE = SCORE;
})();
