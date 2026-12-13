// THE SCORE: single source of truth for music AND picture.
// "Ratchet and pawl": 3 scenes x 3 bars = 14.4 s, 8-bit pixel art on a flat background, chiptune at 150 BPM.
// The rocker swings, the pawl drops into a tooth, the wheel steps one tooth forward and the pawl slips back on the return.
(function () {
  const node = typeof require !== 'undefined';
  const U = node ? require('./engine/util') : globalThis.U;
  const MU = node ? require('./engine/music') : globalThis.MUSIC;
  const { m, makeClock, placeBar, makeChords } = MU;
  const PI = Math.PI, TAU = Math.PI * 2;

  const FPS = 30;
  const FORMAT = U.pickFormat('9:16');
  const [W, H] = U.formatSize(FORMAT);
  const SAFE = U.safeArea(W, H);
  const clock = makeClock({ bpm: 150, offset: 0 }); // 1 beat = 0.4 s, 1 bar = 1.6 s
  const { T, BEAT } = clock;
  const BAR = clock.BAR;
  const DURATION = T(9); // 14.4 s

  // ---------- scenes (3 bars each) ----------
  const SC = [
    { id: 'ratchet', name: 'RATCHET', sub: 'ONE-WAY SPIN',          acc: 'gold', pawls: 1, dir: 1, side: 1 },
    { id: 'double',  name: 'TWO PAWLS', sub: 'SMOOTH STEPS',        acc: 'blue', pawls: 2, dir: 1, side: 1 },
    { id: 'flip',    name: 'FLIP IT', sub: 'PAWL FLIPPED = REVERSE',  acc: 'red',  pawls: 1, dir: -1, side: -1 },
  ].map((s, i) => ({ ...s, i, t0: T(i * 3), t1: T(i * 3 + 3) }));
  const S = {};
  for (const s of SC) S[s.id] = [s.t0, s.t1];
  const sceneAt = (t) => SC[Math.max(0, Math.min(SC.length - 1, Math.floor(t / (3 * BAR) + 1e-6)))];
  const sc = (id) => SC.find((s) => s.id === id);

  // ---------- the ratchet (real geometry: 12 teeth, one tooth per push) ----------
  const RAT = { N: 12, pitch: TAU / 12, outer: 44, root: 35, hub: 7, cx: 79, cy: 192, Lr: 52, A: 0.42, tipOff: 0.45 };
  const smooth = (x) => x * x * (3 - 2 * x);
  // the state of the mechanism at time t
  //   phi: the wheel's angle (teeth advance by one pitch per step; the pawl pushes during the first half of each step)
  //   pawls: each pawl's rocker angle th (swings -A..+A during its push, +A..-A on the return)
  function ratchet(t) {
    const s = sceneAt(t);
    const x = t - s.t0;
    const P = BEAT / s.pawls; // one step per pawl swing
    const u = x / P + 1e-9;
    const k = Math.floor(u), f = u - k;
    const phi = s.dir * RAT.pitch * (k + (f < 0.5 ? smooth(2 * f) : 1));
    const pawls = [];
    for (let j = 0; j < s.pawls; j++) {
      const th = -RAT.A * Math.cos(TAU * (x / BEAT + j / s.pawls));
      pawls.push({ th, beta: (j === 0 ? -PI / 2 : PI / 2) + (j === 0 ? th : -th) });
    }
    return { s, phi, k, f, x, pawls };
  }

  // ---------- events the sound hits (from the same motion) ----------
  const clicks = [], steps = [];
  for (const s of SC) {
    const P = BEAT / s.pawls, n = Math.round((3 * BAR) / P);
    for (let k = 0; k < n; k++) {
      clicks.push({ t: s.t0 + k * P, pawl: k % s.pawls, dir: s.dir, scene: s.id }); // the pawl drops into the gap
      steps.push({ t: s.t0 + (k + 0.25) * P, dir: s.dir, scene: s.id }); // the wheel moves one tooth
    }
  }
  const ev = {
    cuts: SC.map((s) => s.t0),
    clicks,
    steps,
    riser: [T(7), DURATION],
  };

  // ---------- harmony / melody (chiptune, 9 bars, loops back to the top) ----------
  const { chords, chordAt } = makeChords(clock, {
    Dm: { notes: ['D4', 'F4', 'A4'], bass: 'D3' },
    F: { notes: ['F3', 'A3', 'C4'], bass: 'F2' },
    C: { notes: ['C4', 'E4', 'G4'], bass: 'C3' },
    G: { notes: ['G3', 'B3', 'D4'], bass: 'G2' },
    Am: { notes: ['A3', 'C4', 'E4'], bass: 'A2' },
  }, ['Dm', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Dm'].map((n, b) => [b, 0, 4, n]));
  const MEL = {
    Dm: [['D5', 0, 2], ['F5', 2, 1], ['A5', 3, 1], ['F5', 4, 2], ['D5', 6, 2]],
    F: [['A5', 0, 2], ['G5', 2, 1], ['F5', 3, 1], ['E5', 4, 2], ['C5', 6, 2]],
    C: [['E5', 0, 2], ['G5', 2, 1], ['C6', 3, 1], ['G5', 4, 2], ['E5', 6, 2]],
    G: [['D5', 0, 1], ['G5', 1, 1], ['B5', 2, 2], ['A5', 4, 1], ['G5', 5, 1], ['D5', 6, 2]],
    Am: [['E5', 0, 1], ['A5', 1, 1], ['C6', 2, 2], ['B5', 4, 1], ['A5', 5, 1], ['E5', 6, 2]],
  };
  const LEAD_BARS = ['Dm', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Dm'];
  const lead = LEAD_BARS.flatMap((k, bar) => placeBar(clock, MEL[k], bar));

  const markers = { start: SC[0].t0 };
  for (const s of SC) markers[s.id] = s.i === 0 ? SC[0].t0 : { t: s.t0, sync: 'av' };

  const captions = SC.map((s) => ({ t: s.t0, text: s.name }));
  const SCORE = { captions, FPS, FORMAT, W, H, SAFE, DURATION, clock, T, BEAT, BAR, m, S, SC, sceneAt, chords, chordAt, MEL, lead, ev, markers, RAT, ratchet };
  if (node) module.exports = SCORE; else globalThis.SCORE = SCORE;
})();
