// THE SCORE: single source of truth for music AND picture.
// "How an engine works" Short: 4 scenes x 4 bars, 8-bit pixel art on a flat background, chiptune at 150 BPM.
// The engine's crank angle is a pure function of t defined HERE, so every bang, valve and stroke in the
// picture lands on the same instant as its sound in song.js.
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
  const clock = makeClock({ bpm: 150, offset: 0 }); // 1 beat = 0.4s, 1 bar = 1.6s
  const { T, BEAT } = clock;
  const DURATION = T(16); // 25.6 s = 4 scenes x 6.4 s

  // ---------- scenes (4 bars each) ----------
  const SC = [
    { id: 'strokes', name: 'FOUR STROKES',  sub: '',                         acc: 'gold' },
    { id: 'timing',  name: 'TIMING GEARS',  sub: '',                         acc: 'blue' },
    { id: 'four',    name: '4 CYLINDERS',   sub: 'FIRING ORDER 1-3-4-2',     acc: 'red' },
    { id: 'rev',     name: 'REV IT UP',     sub: 'MORE BANGS = MORE POWER',  acc: 'green' },
  ].map((s, i) => ({ ...s, i, t0: T(i * 4), t1: T(i * 4 + 4) }));
  const S = {};
  for (const s of SC) S[s.id] = [s.t0, s.t1];
  const sceneAt = (t) => SC[Math.max(0, Math.min(SC.length - 1, Math.floor(t / (4 * clock.BAR) + 1e-6)))]; // epsilon: exact scene starts
  const sc = (id) => SC.find((s) => s.id === id);

  // ---------- engine motion ----------
  // theta = the cycle angle of cylinder 1 (0 = top dead centre, firing). A 4-stroke cycle is 4*PI of crank turn:
  //   0..PI POWER (piston goes down), PI..2PI EXHAUST, 2PI..3PI INTAKE, 3PI..4PI COMPRESSION, then the spark.
  // Single cylinder scenes: one crank turn per bar -> one stroke per 2 beats.
  const WSLOW = TAU / clock.BAR; // rad/s, 1 turn per bar
  // 4 cylinders: 2 turns per bar -> one bang per beat.
  const WMID = 2 * WSLOW;
  // rev scene: starts at 2 turns/bar, ramps to 4 turns/bar over 0.8 s (a phase shift of exactly PI, so the bangs land on the 8th-note grid afterwards)
  const W0 = WMID, W1 = 2 * WMID, RAMP = 0.8;
  const thetaRev = (x) => (x < RAMP ? W0 * x + ((W1 - W0) / (2 * RAMP)) * x * x : W1 * x - ((W1 - W0) * RAMP) / 2);
  const xOfThetaRev = (th) => {
    const thRamp = ((W0 + W1) / 2) * RAMP;
    if (th >= thRamp) return (th + ((W1 - W0) * RAMP) / 2) / W1;
    const a = (W1 - W0) / (2 * RAMP);
    return (-W0 + Math.sqrt(W0 * W0 + 4 * a * th)) / (2 * a);
  };
  const theta = (t) => {
    const s = sceneAt(t), x = t - s.t0;
    if (s.id === 'strokes' || s.id === 'timing') return WSLOW * x;
    if (s.id === 'four') return WMID * x;
    return thetaRev(x);
  };
  // cylinder order left to right is 1 2 3 4; firing order 1-3-4-2 (flat crank: 1&4 together, 2&3 opposite)
  const CYL_OFF = [0, 3 * PI, PI, 2 * PI];
  const FIRE_ORDER = [0, 2, 3, 1]; // cylinder index (0-based, left to right) that fires 1st, 2nd, 3rd, 4th
  const cyl = (th, i) => ((((th - CYL_OFF[i]) % (4 * PI)) + 4 * PI) % (4 * PI)); // cycle angle of cylinder i

  // ---------- harmony / melody: same song as the gears Short ----------
  const { chords, chordAt } = makeChords(clock, {
    Am: { notes: ['A3', 'C4', 'E4'], bass: 'A2' },
    F: { notes: ['F3', 'A3', 'C4'], bass: 'F2' },
    C: { notes: ['C4', 'E4', 'G4'], bass: 'C3' },
    G: { notes: ['G3', 'B3', 'D4'], bass: 'G2' },
    Dm: { notes: ['D4', 'F4', 'A4'], bass: 'D3' },
    E: { notes: ['E3', 'G#3', 'B3'], bass: 'E2' },
  }, ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Dm', 'Am', 'F', 'G', 'Am', 'F', 'G', 'E'].map((n, b) => [b, 0, 4, n]));

  const MEL = {
    A1: [['A4', 0, 1], ['C5', 1, 1], ['E5', 2, 2], ['C5', 4, 1], ['E5', 5, 1], ['A5', 6, 2]],
    F1: [['F5', 0, 2], ['E5', 2, 1], ['C5', 3, 1], ['A4', 4, 2], ['C5', 6, 2]],
    C1: [['G5', 0, 1], ['E5', 1, 1], ['C5', 2, 2], ['E5', 4, 1], ['G5', 5, 1], ['C6', 6, 2]],
    G1: [['D5', 0, 2], ['B4', 2, 1], ['D5', 3, 1], ['G5', 4, 2], ['B4', 6, 2]],
    A2: [['E5', 0, 1], ['A5', 1, 1], ['C6', 2, 2], ['B5', 4, 1], ['A5', 5, 1], ['E5', 6, 2]],
    F2: [['A5', 0, 2], ['G5', 2, 1], ['F5', 3, 1], ['E5', 4, 1], ['F5', 5, 1], ['A5', 6, 2]],
    C2: [['E5', 0, 2], ['G5', 2, 1], ['C6', 3, 1], ['G5', 4, 2], ['E5', 6, 2]],
    G2: [['D5', 0, 1], ['G5', 1, 1], ['B5', 2, 2], ['A5', 4, 1], ['G5', 5, 1], ['D5', 6, 2]],
    D3: [['D5', 0, 2], ['F5', 2, 1], ['A5', 3, 1], ['F5', 4, 2], ['D5', 6, 2]],
    A3: [['C5', 0, 1], ['E5', 1, 1], ['A5', 2, 3], ['G5', 5, 1], ['E5', 6, 2]],
    F3: [['A5', 0, 2], ['G5', 2, 1], ['F5', 3, 1], ['E5', 4, 2], ['C5', 6, 2]],
    G3: [['B5', 0, 1], ['A5', 1, 1], ['G5', 2, 2], ['D5', 4, 2], ['G5', 6, 2]],
    G4: [['G5', 0, 1], ['B5', 1, 1], ['D6', 2, 2], ['B5', 4, 2], ['G5', 6, 2]],
    E4: [['E5', 0, 1], ['G#5', 1, 1], ['B5', 2, 2], ['G#5', 4, 1], ['E5', 5, 1], ['B4', 6, 2]],
  };
  const LEAD_BARS = ['A1', 'F1', 'C1', 'G1', 'A2', 'F2', 'C2', 'G2', 'D3', 'A3', 'F3', 'G3', 'A1', 'F1', 'G4', 'E4'];
  const lead = LEAD_BARS.flatMap((k, bar) => placeBar(clock, MEL[k], bar));

  // ---------- events the sound hits (derived from the same motion) ----------
  const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const KINDS = ['power', 'exhaust', 'intake', 'compress']; // stroke order after a bang
  const ev = {
    cuts: SC.map((s) => s.t0),
    // single cylinder (scenes 0 and 1): one stroke every 2 beats, scene starts on a bang
    strokes: [...range(8, (k) => ({ t: sc('strokes').t0 + k * 2 * BEAT, kind: KINDS[k % 4], scene: 'strokes' })),
      ...range(8, (k) => ({ t: sc('timing').t0 + k * 2 * BEAT, kind: KINDS[k % 4], scene: 'timing' }))],
    // 4 cylinders: a bang every beat; cyl = which cylinder (0..3 left to right)
    fires: [
      ...range(16, (k) => ({ t: sc('four').t0 + k * BEAT, cyl: FIRE_ORDER[k % 4] })),
      // rev scene: invert the angle curve at every PI
      ...range(40, (k) => ({ t: sc('rev').t0 + xOfThetaRev(k * PI), cyl: FIRE_ORDER[k % 4] })).filter((e) => e.t < DURATION - 1e-6),
    ],
    riser: [T(14), T(16)],
  };

  // ---------- named moments ----------
  const markers = { start: SC[0].t0 };
  for (const s of SC) markers[s.id] = s.i === 0 ? SC[0].t0 : { t: s.t0, sync: 'av' }; // each cut: kick + crash + bang + flash + new scene

  const captions = SC.map((s) => ({ t: s.t0, text: s.name })); // on-screen titles (read by the pacing check)
  const SCORE = { captions, FPS, FORMAT, W, H, SAFE, DURATION, clock, T, BEAT, m, S, SC, sceneAt, theta, cyl, CYL_OFF, FIRE_ORDER, KINDS, chords, chordAt, MEL, lead, ev, markers, WSLOW, WMID, W0, W1, RAMP, thetaRev };
  if (node) module.exports = SCORE; else globalThis.SCORE = SCORE;
})();
