// THE SONG: renders every sound from the score into out/music.wav.
//   node song.js            (STEMS=1 also writes out/stem-*.wav, LUFS=-14 masters to a target loudness)
// NES-style chiptune: pulse-wave lead + arps, triangle bass, LFSR noise drums, and mechanism SFX
// that sit exactly on the picture's events (cam peaks, Geneva steps, piston strokes, ticks...).
const path = require('path');
const { SR, Bus } = require('./engine/audio/dsp');
const I = require('./engine/audio/instruments');
const MIX = require('./engine/audio/mix');
const sc = require('./score');
const { T, BEAT, BAR, DURATION, m, ev, clock } = sc;

const N = Math.ceil(DURATION * SR);
const bus = () => new Bus(N);
const drums = bus(), bass = bus(), arp = bus(), lead = bus(), fx = bus();
const STEP = clock.BAR / 16; // a 16th note = 0.1 s

// ---------- drums (16-step grid per bar) ----------
const K = I.chipNoise('kick'), SN = I.chipNoise('snare'), HC = [I.chipNoise('hat', 2), I.chipNoise('hat', 5)], CR = I.chipNoise('crash', 7);
const GRID = { K: 'X...x...X..x....', S: '....X.......X..o', H: 'x.x.x.x.x.x.x.x.' };
const vel = { X: 1, x: 0.72, o: 0.35 };
for (let bar = 0; bar < 16; bar++) {
  for (let s = 0; s < 16; s++) {
    const t = T(bar) + s * STEP;
    const k = GRID.K[s], sn = GRID.S[s], h = GRID.H[s];
    if (k !== '.') drums.addMono(K, t, 0.85 * vel[k]);
    if (sn !== '.' && !(bar === 15 && s >= 8)) drums.addMono(SN, t, 0.5 * vel[sn]); // bar 15: the roll replaces the backbeat
    if (h !== '.') drums.addMono(HC[(s >> 1) % 2], t, 0.2 * vel[h], s % 4 === 2 ? 0.25 : -0.25);
  }
}
// the loop seam: a crash on every scene cut (each lands on a downbeat together with a kick)
for (const t of ev.cuts) drums.addMono(CR, t, 0.33, 0.15);
// bar 15, second half: an accelerating snare roll (8ths -> 16ths -> 32nds) into the loop point
{
  const t0 = T(15, 2);
  let t = t0, i = 0;
  while (t < DURATION - 0.01) {
    const u = (t - t0) / (DURATION - t0);
    drums.addMono(SN, t, 0.22 + 0.38 * u, -0.1 + 0.2 * u);
    t += (BEAT / 2) * (1 - 0.75 * u) ; i++;
  }
}

// ---------- bass: triangle on the chord root, the pack's groove ----------
const BASS = 'R.R.8.R.R.R.5.8.';
for (const c of sc.chords) {
  const bar = c.bar;
  for (let s = 0; s < 16; s++) {
    const ch = BASS[s];
    if (ch === '.') continue;
    const midi = c.bass + (ch === '8' ? 12 : ch === '5' ? 7 : 0);
    bass.addMono(I.triangle(midi, STEP * 1.7), T(bar) + s * STEP, 0.5);
  }
}

// ---------- arpeggio: thin pulse, 16ths over the chord tones ----------
const ARPN = {};
for (const c of sc.chords) {
  const [a, b, d] = c.notes;
  const seq = [a + 12, b + 12, d + 12, b + 12];
  for (let s = 0; s < 16; s++) {
    const nt = seq[s % 4] + (s >= 8 && s % 8 >= 4 ? 12 : 0); // lift the 2nd half of each half-bar
    const key = nt;
    const note = ARPN[key] || (ARPN[key] = I.pulse(nt, STEP * 0.9, { duty: 0.125, decay: 0.07 }));
    arp.addMono(note, T(c.bar) + s * STEP, 0.34, s % 2 ? 0.3 : -0.3);
  }
}

// ---------- lead: pulse 25% with vibrato, doubled an octave down on a 50% pulse ----------
for (const n of sc.lead) {
  lead.addMono(I.pulse(n.midi, n.dur * 0.93, { duty: 0.25, vib: 0.25 }), n.t, 0.8, 0.05);
  lead.addMono(I.pulse(n.midi - 12, n.dur * 0.93, { duty: 0.5 }), n.t, 0.28, -0.05);
}

// ---------- linkage SFX, each one on an event from the score ----------
// scotch yoke: a bell + tick every time the yoke reaches an end of its stroke (right = high, left = low)
for (const e of ev.yokeEnds) { fx.addMono(I.bell(e.side === 'right' ? 1760 : 1318, 0.18, 2.0), e.t, 0.2, e.side === 'right' ? 0.3 : -0.3); fx.addMono(I.woodTick(e.side === 'right' ? 1.2 : 0.8), e.t, 0.35); }
// peaucellier: a thud + pop at each end of the line, a rising/falling sweep while P travels along it
for (const e of ev.pcEnds) {
  fx.addMono(I.thud(80, 0.12), e.t, 0.5); fx.addMono(I.pop(e.up ? 1500 : 1000, 3), e.t, 0.3);
  fx.addMono(I.noiseSweep(BAR - 0.1, e.up ? 4200 : 600, e.up ? 600 : 4200, { q: 0.9, pink: true, shape: (x) => Math.sin(Math.PI * x) }), e.t + 0.05, 0.16, e.up ? -0.2 : 0.2);
}
// hoeken: a foot lands, alternating legs
for (const e of ev.plants) { fx.addMono(I.thud(e.leg ? 96 : 84, 0.08), e.t, 0.5, e.leg ? 0.35 : -0.35); fx.addMono(I.woodTick(e.leg ? 1.4 : 0.9), e.t, 0.4, e.leg ? 0.35 : -0.35); }
// trammel: a slider hits the end of its slot (A = horizontal slot: higher, panned; B = vertical slot: lower)
for (const e of ev.slotEnds) { fx.addMono(I.woodTick(e.slider === 'A' ? 1.5 : 0.9), e.t, 0.42, e.slider === 'A' ? 0.3 : -0.3); fx.addMono(I.ting(sc.m(e.slider === 'A' ? 'A6' : 'E6')), e.t + 0.01, 0.12); }
// finale: a rising noise sweep over the last 2 bars, ending in the loop seam
fx.addMono(I.noiseSweep(ev.riser[1] - ev.riser[0] - 0.05, 300, 6500, { q: 0.9, shape: (x) => x * x, pink: true }), ev.riser[0], 0.26);

// ---------- mix ----------
MIX.sidechain([bass, arp], ev.cuts, { depth: 0.2, release: 0.08 });
const stems = { drums, bass, arp, lead, fx };
const GAIN = { drums: 1.0, bass: 1.0, arp: 1.4, lead: 0.5, fx: 1.0 };
const out = path.join(__dirname, 'out');
const mix = MIX.mixdown(stems, GAIN, { stemDir: process.env.STEMS ? out : null });
MIX.highpass(mix, 28);
MIX.fadeOut(mix, DURATION - 0.02, DURATION); // 20 ms: no click at the loop point
const M = MIX.master(mix, parseFloat(process.env.DRIVE || '0.8'), undefined, { lufs: process.env.LUFS ? parseFloat(process.env.LUFS) : null });
MIX.writeWav(path.join(out, 'music.wav'), mix);
console.log(`wrote out/music.wav (${DURATION.toFixed(2)}s${M.lufs !== undefined ? `, ${M.lufs.toFixed(1)} LUFS at drive ${M.drive.toFixed(2)}` : ''})`);
