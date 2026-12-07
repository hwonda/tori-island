// Renders real (public-domain) Christmas carols as gentle music-box arrangements.
//   node audio-archive/tools/carols.mjs        → audio-archive/bgm/carol_*.mp3 (needs ffmpeg)
// No samples, no network: every sound is synthesized here. The tunes are traditional
// (Jingle Bells 1857, Silent Night 1818, Deck the Halls, We Wish You a Merry Christmas).
import { writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 44100;
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "bgm");

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "F#4" → MIDI number */
const midi = (n) => {
  const m = /^([A-G])(#|b)?(\d)$/.exec(n);
  if (!m) throw new Error("bad note " + n);
  return 12 * (Number(m[3]) + 1) + SEMI[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
};
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
/** "E4 E4 E4:2 | E4:1.5 D4:.5 -:1" → [{ m, d }] (default length 1 beat, "-" is a rest) */
const tune = (s) =>
  s
    .split(/[\s|]+/)
    .filter(Boolean)
    .map((t) => {
      const [n, d] = t.split(":");
      return { m: n === "-" ? null : midi(n), d: d ? Number(d) : 1 };
    });
const CHORDS = {
  C: ["C3", "E3", "G3"], F: ["F3", "A3", "C4"], G: ["G2", "B2", "D3"], G7: ["G2", "B2", "F3"],
  Am: ["A2", "C3", "E3"], Dm: ["D3", "F3", "A3"], D: ["D3", "F#3", "A3"], Em: ["E3", "G3", "B3"],
};

// ---------------------------------------------------------------- the carols (melody in C, one chord per bar)
const SONGS = [
  {
    file: "carol_jingle_bells",
    bpm: 108,
    beats: 4,
    bells: true,
    parts: [
      {
        // chorus
        mel: `E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 | F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | E4 D4 D4 E4 | D4:2 G4:2 |
              E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 | F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | G4 G4 F4 D4 | C4:4`,
        chords: "C C C C F C D G C C C C F C G7 C",
      },
      {
        // verse
        mel: `G3 E4 D4 C4 | G3:3 G3:.5 G3:.5 | G3 E4 D4 C4 | A3:4 | A3 F4 E4 D4 | B3:4 | G4 G4 F4 D4 | E4:4 |
              G3 E4 D4 C4 | G3:4 | G3 E4 D4 C4 | A3:3 A3 | A3 F4 E4 D4 | G4 G4 G4 G4 | A4 G4 F4 D4 | C4:2 G4:2`,
        chords: "C C C F F G G C C C C F F G G7 C",
      },
    ],
    order: [0, 1, 0, 1, 0],
  },
  {
    file: "carol_silent_night",
    bpm: 84,
    beats: 3,
    parts: [
      {
        mel: `G4:1.5 A4:.5 G4 | E4:3 | G4:1.5 A4:.5 G4 | E4:3 | D5:2 D5 | B4:3 | C5:2 C5 | G4:3 |
              A4:2 A4 | C5:1.5 B4:.5 A4 | G4:1.5 A4:.5 G4 | E4:3 | A4:2 A4 | C5:1.5 B4:.5 A4 | G4:1.5 A4:.5 G4 | E4:3 |
              D5:2 D5 | F5:1.5 D5:.5 B4 | C5:3 | E5:3 | C5 G4 E4 | G4:1.5 F4:.5 D4 | C4:3 | C4:3`,
        chords: "C C C C G G C C F F C C F F C C G G C C C G7 C C",
      },
    ],
    order: [0, 0, 0],
  },
  {
    file: "carol_deck_the_halls",
    bpm: 104,
    beats: 4,
    bells: true,
    parts: [
      {
        mel: `G4:1.5 F4:.5 E4 D4 | C4 D4 E4 C4 | D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5 | C4 B3 C4:2 |
              G4:1.5 F4:.5 E4 D4 | C4 D4 E4 C4 | D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5 | C4 B3 C4:2 |
              D4:1.5 E4:.5 F4 D4 | E4:1.5 F4:.5 G4 D4 | E4:.5 F#4:.5 G4 A4:.5 B4:.5 C5 | B4 A4 G4:2 |
              G4:1.5 F4:.5 E4 D4 | C4 D4 E4 C4 | A4:.5 A4:.5 A4:.5 A4:.5 G4:1.5 F4:.5 | E4 D4 C4:2`,
        chords: "C C G C C C G C G C D G C C F C",
      },
    ],
    order: [0, 0, 0, 0],
  },
  {
    file: "carol_we_wish_you",
    bpm: 126,
    beats: 3,
    pickup: "G4",
    parts: [
      {
        // each line ends with the pickup note into the next one
        mel: `C5 C5:.5 D5:.5 C5:.5 B4:.5 | A4 A4 A4 | D5 D5:.5 E5:.5 D5:.5 C5:.5 | B4 G4 G4 | E5 E5:.5 F5:.5 E5:.5 D5:.5 | C5 A4 G4:.5 G4:.5 | A4 D5 B4 | C5:2 G4 |
              C5 C5 C5 | B4:2 B4 | C5 B4 A4 | G4:2 D5 | E5 D5:.5 D5:.5 C5:.5 C5:.5 | G5 G4 G4:.5 G4:.5 | A4 D5 B4 | C5:2 G4`,
        chords: "C F D G C Am G C C G F G C C G C",
      },
    ],
    order: [0, 0, 0, 0],
  },
];

// ---------------------------------------------------------------- voices
/** Music box: a bright pluck that rings out. */
function box(L, R, at, f, vol, pan, len = 2.6) {
  const n0 = Math.floor(at * SR);
  const n = Math.floor(len * SR);
  const l = vol * Math.cos((pan + 1) * Math.PI / 4);
  const r = vol * Math.sin((pan + 1) * Math.PI / 4);
  const w = 2 * Math.PI * f / SR;
  for (let i = 0; i < n && n0 + i < L.length; i++) {
    const t = i / SR;
    const a = Math.min(1, i / 60); // 1.4 ms attack: no click
    const v = a * (Math.sin(w * i) * Math.exp(-t * 2.6) + 0.32 * Math.sin(2 * w * i) * Math.exp(-t * 4.5) + 0.12 * Math.sin(4.07 * w * i) * Math.exp(-t * 9) + 0.05 * Math.sin(6.3 * w * i) * Math.exp(-t * 16));
    L[n0 + i] += v * l;
    R[n0 + i] += v * r;
  }
}
/** Soft held tone (pad, bass): slow in, slow out. */
function pad(L, R, at, f, vol, len, pan = 0) {
  const n0 = Math.floor(at * SR);
  const n = Math.floor((len + 0.5) * SR);
  const l = vol * Math.cos((pan + 1) * Math.PI / 4);
  const r = vol * Math.sin((pan + 1) * Math.PI / 4);
  const w = 2 * Math.PI * f / SR;
  for (let i = 0; i < n && n0 + i < L.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.25) * Math.min(1, (len + 0.5 - t) / 0.5);
    const v = env * (Math.sin(w * i) + 0.25 * Math.sin(2 * w * i + 0.4) + 0.5 * Math.sin(w * 1.003 * i)); // slight chorus
    L[n0 + i] += v * l;
    R[n0 + i] += v * r;
  }
}
/** Sleigh bells: a short bright shimmer. */
function jingle(L, R, at, vol) {
  const n0 = Math.floor(at * SR);
  const n = Math.floor(0.16 * SR);
  let last = 0;
  for (let i = 0; i < n && n0 + i < L.length; i++) {
    const t = i / SR;
    const x = Math.random() * 2 - 1;
    const hp = x - last; // crude high-pass: keeps the fizz
    last = x;
    const v = hp * Math.exp(-t * 34) * vol * (0.6 + 0.4 * Math.sin(2 * Math.PI * 5200 * t));
    L[n0 + i] += v * 0.8;
    R[n0 + i] += v;
  }
}
/** Small-room reverb: four feedback delays, cross-fed between the channels. */
function reverb(L, R, mix = 0.24) {
  const taps = [1557, 1617, 1491, 1422].map((d) => ({ d: Math.round(d * SR / 44100) * 2, buf: null, i: 0 }));
  for (const t of taps) t.buf = new Float32Array(t.d);
  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < L.length; i++) {
    const inL = L[i];
    const inR = R[i];
    let wetL = 0;
    let wetR = 0;
    taps.forEach((t, k) => {
      const out = t.buf[t.i];
      if (k % 2) wetR += out;
      else wetL += out;
      t.buf[t.i] = (k % 2 ? inR : inL) + out * 0.78;
      t.i = (t.i + 1) % t.d;
    });
    lpL += (wetL - lpL) * 0.35; // darker tail
    lpR += (wetR - lpR) * 0.35;
    L[i] = inL + (lpL * 0.7 + lpR * 0.3) * mix;
    R[i] = inR + (lpR * 0.7 + lpL * 0.3) * mix;
  }
}

// ---------------------------------------------------------------- arrange and render
function render(song) {
  const beat = 60 / song.bpm;
  const bars = song.order.reduce((n, p) => n + song.parts[p].chords.trim().split(/\s+/).length, 0);
  const lead = song.pickup ? beat : 0;
  const total = lead + bars * song.beats * beat + 5;
  const L = new Float32Array(Math.ceil(total * SR));
  const R = new Float32Array(L.length);
  let t0 = lead;
  if (song.pickup) box(L, R, 0.02, hz(midi(song.pickup) + 12), 0.2, -0.1);
  song.order.forEach((pi, pass) => {
    const part = song.parts[pi];
    const chords = part.chords.trim().split(/\s+/);
    const last = pass === song.order.length - 1;
    // melody: music box an octave up; from the second pass on, a quiet echo an octave above that
    let t = t0;
    for (const n of tune(part.mel)) {
      if (n.m != null) {
        const swell = 0.2 + 0.03 * Math.sin(t * 0.7);
        box(L, R, t + 0.02, hz(n.m + 12), swell, -0.12, Math.max(1.6, n.d * beat + 1.4));
        if (pass >= 1) box(L, R, t + 0.02 + beat * 0.5 * (pass === 2 ? 0 : 1) * 0, hz(n.m + 24), pass === 2 ? 0.075 : 0.05, 0.35, 1.4);
      }
      t += n.d * beat;
    }
    // accompaniment, bar by bar
    chords.forEach((name, b) => {
      const c = CHORDS[name];
      if (!c) throw new Error("no chord " + name);
      const at = t0 + b * song.beats * beat;
      const len = song.beats * beat;
      const ms = c.map(midi);
      pad(L, R, at, hz(ms[0] - 12), 0.085, len); // bass
      for (const [k, m] of ms.entries()) pad(L, R, at, hz(m + 12), 0.02, len, k - 1); // warm pad
      // broken chord on the music box, quieter and lower: 1-5-3 (waltz) or 1-3-5-3 (four beats)
      if (pass >= 1 || b >= 4) {
        const pat = song.beats === 3 ? [0, 2, 1] : [0, 1, 2, 1];
        pat.forEach((k, j) => {
          box(L, R, at + j * beat + 0.02, hz(ms[k] + 12), 0.06, 0.3, 1.5);
          if (song.beats === 4 && pass >= 2) box(L, R, at + (j + 0.5) * beat + 0.02, hz(ms[(k + 1) % 3] + 24), 0.028, 0.5, 1.0);
        });
      }
      if (song.bells && pass >= 1) for (let j = 0; j < song.beats; j++) jingle(L, R, at + j * beat, j % 2 ? 0.035 : 0.022);
      // a last ringing chord to finish
      if (last && b === chords.length - 1) for (const m of ms) box(L, R, at + 0.03, hz(m + 24), 0.07, 0, 4);
    });
    t0 += chords.length * song.beats * beat;
  });
  reverb(L, R);
  // normalize, with a short fade at the very end
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = 0.82 / peak;
  const fade = 1.5 * SR;
  const pcm = Buffer.alloc(44 + L.length * 4);
  pcm.write("RIFF", 0);
  pcm.writeUInt32LE(36 + L.length * 4, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(2, 22);
  pcm.writeUInt32LE(SR, 24);
  pcm.writeUInt32LE(SR * 4, 28);
  pcm.writeUInt16LE(4, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 36);
  pcm.writeUInt32LE(L.length * 4, 40);
  for (let i = 0; i < L.length; i++) {
    const f = Math.min(1, (L.length - i) / fade);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g * f)) * 32767), 44 + i * 4);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g * f)) * 32767), 46 + i * 4);
  }
  const wav = join(OUT, song.file + ".wav");
  const mp3 = join(OUT, song.file + ".mp3");
  writeFileSync(wav, pcm);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-codec:a", "libmp3lame", "-b:a", "128k", mp3]);
  unlinkSync(wav);
  console.log(song.file + ".mp3", (L.length / SR).toFixed(1) + "s");
}

// check every part: the melody must fill its bars exactly
for (const s of SONGS)
  for (const [i, p] of s.parts.entries()) {
    const beats = tune(p.mel).reduce((n, x) => n + x.d, 0);
    const want = p.chords.trim().split(/\s+/).length * s.beats;
    if (Math.abs(beats - want) > 1e-6) throw new Error(`${s.file} part ${i}: melody ${beats} beats, bars ${want}`);
  }
for (const s of SONGS) render(s);
