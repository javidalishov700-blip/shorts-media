// THE SCORE: single source of truth for music AND picture.
// "How things work" Short: 8 mechanisms x 2 bars each, 8-bit pixel art, chiptune at 150 BPM.
// Every mechanism's motion is a pure function of t defined HERE, so the sound (song.js) can hit
// exactly when the picture does (a cam peak, a Geneva step, an escapement tick...).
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
  const DURATION = T(16); // 25.6 s = 8 scenes x 3.2 s

  // ---------- scenes (2 bars each) ----------
  // bg: index into the film's background colour pairs. acc: accent colour ramp for the title shadow.
  const SC = [
    { id: 'gears',    name: 'GEAR TRAIN',    sub: 'EACH GEAR FLIPS THE SPIN',  bg: 0, acc: 'gold' },
    { id: 'cam',      name: 'CAM FOLLOWER',  sub: 'SPIN BECOMES UP AND DOWN',  bg: 1, acc: 'purple' },
    { id: 'geneva',   name: 'GENEVA DRIVE',  sub: 'SPIN BECOMES STEPS',        bg: 2, acc: 'green' },
    { id: 'piston',   name: 'ENGINE',        sub: 'PISTON + CRANK = SPIN',         bg: 3, acc: 'red' },
    { id: 'planet',   name: 'PLANETARY',     sub: 'SUN + PLANETS + RING',      bg: 6, acc: 'blue' },
    { id: 'escape',   name: 'ESCAPEMENT',    sub: 'TICK. TOCK. TICK. TOCK.',   bg: 5, acc: 'gold' },
    { id: 'rack',     name: 'RACK+PINION',   sub: 'SPIN BECOMES SLIDE',        bg: 4, acc: 'pink' },
    { id: 'wall',     name: 'HOW IT WORKS',  sub: 'MECHANISMS EVERYWHERE',     bg: 7, acc: 'blue' },
  ].map((s, i) => ({ ...s, i, t0: T(i * 2), t1: T(i * 2 + 2) }));
  const S = {};
  for (const s of SC) S[s.id] = [s.t0, s.t1];
  const sceneAt = (t) => SC[Math.max(0, Math.min(SC.length - 1, Math.floor(t / (2 * clock.BAR) + 1e-6)))]; // epsilon: frame 288 is exactly 9.6 s

  // ---------- mechanism motion (pure functions of t, shared by film.js and song.js) ----------
  const sc = (id) => SC.find((s) => s.id === id);
  const mech = {
    // gear train: one tooth of the driver passes per 8th note (5 teeth per second)
    trainN1: 14,
    trainAngle: (t) => ((t - sc('gears').t0) * TAU * 5) / 14,
    // the train builds itself: one more gear pops in on every beat (the first is there from the start)
    trainAppear: [0, 1, 2, 3, 4, 5].map((i) => i * BEAT),
    // cam: one turn per 2 beats; the lobe points straight up exactly on every cam hit
    camPsi: (t) => -PI / 2 + ((t - sc('cam').t0) * TAU) / (2 * BEAT),
    // geneva: driver turns once per 2 beats; theta = 0 (pin closest to the driven wheel) = middle of a step
    genevaTheta: (t) => ((t - sc('geneva').t0) * TAU) / (2 * BEAT),
    // piston: crank turns once per beat; gamma = 0 is top dead centre (the power stroke)
    pistonGamma: (t) => ((t - sc('piston').t0) * TAU) / BEAT,
    // planetary: the carrier turns once per 6.4 s (sun spins 4x faster, planets 2x backwards)
    carrierAngle: (t) => ((t - sc('planet').t0) * TAU) / 6.4,
    // escapement: the pendulum reaches an extreme on every beat (tick = left, tock = right)
    pendAmp: (28 * PI) / 180,
    pendulum: (t) => -((28 * PI) / 180) * Math.cos(((t - sc('escape').t0) * TAU) / (2 * BEAT)),
    // rack & pinion: the pinion swings +-PI, reversing every 2 beats
    rackAlpha: (t) => -PI * Math.cos(((t - sc('rack').t0) * TAU) / (4 * BEAT)),
    // gear wall: spins up the whole scene (rad/s 0.8 -> 3.4, below the strobing limit at 30 fps)
    wallAngle: (t) => { const x = t - sc('wall').t0; return 0.8 * x + 0.406 * x * x; },
  };

  // ---------- harmony: 16 bars, A minor, loops back to the top ----------
  const { chords, chordAt } = makeChords(clock, {
    Am: { notes: ['A3', 'C4', 'E4'], bass: 'A2' },
    F: { notes: ['F3', 'A3', 'C4'], bass: 'F2' },
    C: { notes: ['C4', 'E4', 'G4'], bass: 'C3' },
    G: { notes: ['G3', 'B3', 'D4'], bass: 'G2' },
    Dm: { notes: ['D4', 'F4', 'A4'], bass: 'D3' },
    E: { notes: ['E3', 'G#3', 'B3'], bass: 'E2' },
  }, ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Dm', 'Am', 'F', 'G', 'Am', 'F', 'G', 'E'].map((n, b) => [b, 0, 4, n]));

  // ---------- the lead: 8th-note grid [note, start8th, dur8ths] per bar ----------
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

  // ---------- events the sound hits (derived from the same motion functions) ----------
  const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const ev = {
    cuts: SC.map((s) => s.t0),
    camHits: range(4, (k) => sc('cam').t0 + k * 2 * BEAT), // lobe up: the bell rings
    genevaSteps: range(4, (k) => sc('geneva').t0 + k * 2 * BEAT), // middle of each step
    pistonTDC: range(8, (k) => sc('piston').t0 + k * BEAT), // power strokes
    escape: range(8, (k) => ({ t: sc('escape').t0 + k * BEAT, side: k % 2 ? 'tock' : 'tick' })),
    rackTurns: range(4, (k) => sc('rack').t0 + k * 2 * BEAT), // pinion reverses: ding
    gearPops: [1, 2, 3, 4, 5].map((i) => sc('gears').t0 + i * BEAT),
    riser: [sc('wall').t0, T(16)],
  };

  // ---------- named moments (render.js stills @cam, clip @geneva-1 @geneva+3, verify) ----------
  const markers = { start: SC[0].t0 };
  for (const s of SC) markers[s.id] = s.i === 0 ? SC[0].t0 : { t: s.t0, sync: 'av' }; // each cut: kick + crash + flash + new scene

  const captions = SC.map((s) => ({ t: s.t0, text: s.name })); // on-screen titles (read by the pacing check)
  const SCORE = { captions, FPS, FORMAT, W, H, SAFE, DURATION, clock, T, BEAT, m, S, SC, sceneAt, mech, chords, chordAt, MEL, lead, ev, markers };
  if (node) module.exports = SCORE; else globalThis.SCORE = SCORE;
})();
