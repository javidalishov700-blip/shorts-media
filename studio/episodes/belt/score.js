// THE SCORE: single source of truth for music AND picture.
// "Belt drive": 3 scenes x 3 bars = 14.4 s, 8-bit pixel art on a flat background, chiptune at 150 BPM.
// Open belt with equal pulleys, then a big pulley driving a small one (twice the speed), then a crossed belt that reverses the spin.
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

  const CY = 156;
  // ---------- scenes (3 bars each); one belt lap = one bar ----------
  const SC = [
    { id: 'belt',    name: 'BELT DRIVE', sub: 'SAME SIZE = SAME SPEED',   read: 'SPEED X1', acc: 'gold', ax: 46, bx: 114, rA: 22, rB: 22, cross: false, colA: 'gold', colB: 'gold' },
    { id: 'speed',   name: 'SPEED UP',   sub: 'SMALL PULLEY SPINS FAST',  read: 'SPEED X2', acc: 'blue', ax: 50, bx: 118, rA: 30, rB: 15, cross: false, colA: 'blue', colB: 'red' },
    { id: 'reverse', name: 'CROSSED',    sub: 'CROSS THE BELT = REVERSE', read: 'REVERSE',  acc: 'red',  ax: 46, bx: 114, rA: 22, rB: 22, cross: true,  colA: 'green', colB: 'pink' },
  ].map((s, i) => ({ ...s, i, cy: CY, t0: T(i * 3), t1: T(i * 3 + 3) }));
  const S = {};
  for (const s of SC) S[s.id] = [s.t0, s.t1];
  const sceneAt = (t) => SC[Math.max(0, Math.min(SC.length - 1, Math.floor(t / (3 * BAR) + 1e-6)))];
  const sc = (id) => SC.find((s) => s.id === id);

  const NDASH = 16; // dashes on the belt: one passes the top-left tangent point every 0.1 s
  // belt state at time t: u = laps travelled in this scene (exactly one lap per bar)
  function belt(t) {
    const s = sceneAt(t);
    return { s, u: (t - s.t0) / BAR };
  }

  // ---------- events the sound hits ----------
  const ticks = [];
  for (const s of SC) for (let k = 0; k < 3 * 8; k++) ticks.push({ t: s.t0 + k * (BEAT / 2), accent: k % 8 === 0, scene: s.id });
  const ev = { cuts: SC.map((s) => s.t0), ticks, riser: [T(7), DURATION] };

  // ---------- harmony / melody (chiptune, 9 bars, loops back to the top) ----------
  const { chords, chordAt } = makeChords(clock, {
    Am: { notes: ['A3', 'C4', 'E4'], bass: 'A2' },
    F: { notes: ['F3', 'A3', 'C4'], bass: 'F2' },
    C: { notes: ['C4', 'E4', 'G4'], bass: 'C3' },
    G: { notes: ['G3', 'B3', 'D4'], bass: 'G2' },
  }, ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Am'].map((n, b) => [b, 0, 4, n]));
  const MEL = {
    Am: [['E5', 0, 1], ['A5', 1, 1], ['C6', 2, 2], ['B5', 4, 1], ['A5', 5, 1], ['E5', 6, 2]],
    F: [['A5', 0, 2], ['G5', 2, 1], ['F5', 3, 1], ['A5', 4, 2], ['C6', 6, 2]],
    C: [['G5', 0, 2], ['E5', 2, 1], ['G5', 3, 1], ['C6', 4, 2], ['G5', 6, 2]],
    G: [['D5', 0, 1], ['G5', 1, 1], ['B5', 2, 2], ['A5', 4, 1], ['G5', 5, 1], ['D5', 6, 2]],
  };
  const LEAD_BARS = ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Am'];
  const lead = LEAD_BARS.flatMap((k, bar) => placeBar(clock, MEL[k], bar));

  const markers = { start: SC[0].t0 };
  for (const s of SC) markers[s.id] = s.i === 0 ? SC[0].t0 : { t: s.t0, sync: 'av' };

  const captions = SC.map((s) => ({ t: s.t0, text: s.name }));
  const SCORE = { captions, FPS, FORMAT, W, H, SAFE, DURATION, clock, T, BEAT, BAR, m, S, SC, sceneAt, chords, chordAt, MEL, lead, ev, markers, RAT: null, belt, NDASH };
  if (node) module.exports = SCORE; else globalThis.SCORE = SCORE;
})();
