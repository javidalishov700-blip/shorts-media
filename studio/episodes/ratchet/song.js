// THE SONG: renders every sound from the score into out/music.wav.
//   node song.js            (LUFS=-14 masters to a target loudness)
// NES-style chiptune: pulse lead + arps, triangle bass, LFSR noise drums, and ratchet SFX on the
// score's events (each pawl drop is a click, each tooth step is a thud; a falling click in the flip scene).
const path = require('path');
const { SR, Bus } = require('./engine/audio/dsp');
const I = require('./engine/audio/instruments');
const MIX = require('./engine/audio/mix');
const sc = require('./score');
const { T, BEAT, BAR, DURATION, ev, clock } = sc;

const N = Math.ceil(DURATION * SR);
const bus = () => new Bus(N);
const drums = bus(), bass = bus(), arp = bus(), lead = bus(), fx = bus();
const STEP = BAR / 16;
const NBARS = 9;

// ---------- drums (16-step grid per bar) ----------
const K = I.chipNoise('kick'), SN = I.chipNoise('snare'), HC = [I.chipNoise('hat', 2), I.chipNoise('hat', 5)], CR = I.chipNoise('crash', 7);
const GRID = { K: 'X...x...X..x....', S: '....X.......X..o', H: 'x.x.x.x.x.x.x.x.' };
const vel = { X: 1, x: 0.72, o: 0.35 };
for (let bar = 0; bar < NBARS; bar++) {
  for (let s = 0; s < 16; s++) {
    const t = T(bar) + s * STEP;
    const k = GRID.K[s], sn = GRID.S[s], h = GRID.H[s];
    if (k !== '.') drums.addMono(K, t, 0.85 * vel[k]);
    if (sn !== '.' && !(bar === NBARS - 1 && s >= 8)) drums.addMono(SN, t, 0.5 * vel[sn]);
    if (h !== '.') drums.addMono(HC[(s >> 1) % 2], t, 0.2 * vel[h], s % 4 === 2 ? 0.25 : -0.25);
  }
}
for (const t of ev.cuts) drums.addMono(CR, t, 0.33, 0.15);
{ // the last bar's second half: a snare roll into the loop point
  const t0 = T(NBARS - 1, 2);
  let t = t0;
  while (t < DURATION - 0.01) {
    const u = (t - t0) / (DURATION - t0);
    drums.addMono(SN, t, 0.22 + 0.38 * u, -0.1 + 0.2 * u);
    t += (BEAT / 2) * (1 - 0.75 * u);
  }
}

// ---------- bass: triangle on the chord root ----------
const BASS = 'R.R.8.R.R.R.5.8.';
for (const c of sc.chords) {
  for (let s = 0; s < 16; s++) {
    const ch = BASS[s];
    if (ch === '.') continue;
    const midi = c.bass + (ch === '8' ? 12 : ch === '5' ? 7 : 0);
    bass.addMono(I.triangle(midi, STEP * 1.7), T(c.bar) + s * STEP, 0.5);
  }
}

// ---------- arpeggio: thin pulse over the chord tones ----------
const ARPN = {};
for (const c of sc.chords) {
  const [a, b, d] = c.notes;
  const seq = [a + 12, b + 12, d + 12, b + 12];
  for (let s = 0; s < 16; s++) {
    const nt = seq[s % 4] + (s >= 8 && s % 8 >= 4 ? 12 : 0);
    const note = ARPN[nt] || (ARPN[nt] = I.pulse(nt, STEP * 0.9, { duty: 0.125, decay: 0.07 }));
    arp.addMono(note, T(c.bar) + s * STEP, 0.34, s % 2 ? 0.3 : -0.3);
  }
}

// ---------- lead ----------
for (const n of sc.lead) {
  lead.addMono(I.pulse(n.midi, n.dur * 0.93, { duty: 0.25, vib: 0.25 }), n.t, 0.8, 0.05);
  lead.addMono(I.pulse(n.midi - 12, n.dur * 0.93, { duty: 0.5 }), n.t, 0.28, -0.05);
}

// ---------- ratchet SFX, each on an event from the score ----------
// a pawl drops into a gap: a sharp wooden click, alternate pawls on alternate sides
for (const c of ev.clicks) {
  const falling = c.dir < 0;
  fx.addMono(I.woodTick(falling ? 0.8 : (c.pawl ? 1.3 : 1.0)), c.t, 0.5, c.pawl ? 0.25 : -0.25);
}
// the wheel moves one tooth: a short low thud plus a metallic pop
for (const s of ev.steps) {
  fx.addMono(I.thud(s.dir > 0 ? 92 : 112, 0.07), s.t, 0.45);
  fx.addMono(I.pop(s.dir > 0 ? 1000 : 700, 3), s.t, 0.18);
}
// finale: a rising noise sweep into the loop seam
fx.addMono(I.noiseSweep(ev.riser[1] - ev.riser[0] - 0.05, 300, 6500, { q: 0.9, shape: (x) => x * x, pink: true }), ev.riser[0], 0.26);

// ---------- mix ----------
MIX.sidechain([bass, arp], ev.cuts, { depth: 0.2, release: 0.08 });
const stems = { drums, bass, arp, lead, fx };
const GAIN = { drums: 1.0, bass: 1.0, arp: 1.4, lead: 0.5, fx: 1.0 };
const out = path.join(__dirname, 'out');
const mix = MIX.mixdown(stems, GAIN, { stemDir: process.env.STEMS ? out : null });
MIX.highpass(mix, 28);
MIX.fadeOut(mix, DURATION - 0.02, DURATION);
const M = MIX.master(mix, parseFloat(process.env.DRIVE || '0.8'), undefined, { lufs: process.env.LUFS ? parseFloat(process.env.LUFS) : null });
MIX.writeWav(path.join(out, 'music.wav'), mix);
console.log(`wrote out/music.wav (${DURATION.toFixed(2)}s${M.lufs !== undefined ? `, ${M.lufs.toFixed(1)} LUFS at drive ${M.drive.toFixed(2)}` : ''})`);
