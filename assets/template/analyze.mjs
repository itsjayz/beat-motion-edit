// Finds the hits of a song: node analyze.mjs [song] [start] [length]
import { findBeats } from './beats.mjs';
import { here, samples } from './tools.mjs';
import { SONG, SONG_START } from './score.js';

const [song = here(SONG), start = SONG_START, length = 24] = process.argv.slice(2);
const R = 44100, H = 441;
const x = samples(song, start, Number(length) + 1);
const N = Math.floor(x.length / H);

/** Loudness of one band of the sound in each 10 ms, in dB. */
function band(low, high) {
  let a = 0, b = 0, c = 0, d = 0;
  const kl = 1 - Math.exp((-2 * Math.PI * high) / R), kh = low ? 1 - Math.exp((-2 * Math.PI * low) / R) : 0;
  return Array.from({ length: N }, (_, f) => {
    let s = 0;
    for (let i = f * H; i < f * H + H; i++) {
      a += (x[i] - a) * kl; b += (a - b) * kl;
      let v = b;
      if (low) { c += (v - c) * kh; d += (v - c - d) * kh; v = v - c - d; }
      s += v * v;
    }
    return 10 * Math.log10(s / H + 1e-9);
  });
}
function onsets(e, rise, depth) {
  const jump = e.map((v, i) => (i < 3 ? 0 : Math.max(0, v - Math.min(e[i - 1], e[i - 2], e[i - 3]))));
  const loudest = Math.max(...e);
  const found = [];
  for (let i = 2; i < N - 2; i++) {
    if (jump[i] > rise && jump[i] >= Math.max(...jump.slice(Math.max(0, i - 8), i + 9)) && e[i + 1] > loudest - depth) {
      if (!found.length || i - found.at(-1).i > 8) found.push({ i, t: i / 100, jump: jump[i], level: Math.max(e[i], e[i + 1], e[i + 2]) - loudest });
    }
  }
  return found.filter(({ t }) => t < length);
}
const show = (list) => list.map(({ t, jump, level }) => `${t.toFixed(2)}(${jump.toFixed(0)},${level.toFixed(0)})`).join(' ') || 'none';
const kicks = onsets(band(0, 110), 5, 18);
console.log(`Times are from ${start} s in the song. In brackets: how sharply it starts, then its level below the loudest, in dB.\n`);
console.log('LOW  (kick, bass: cuts, collisions, arrivals)\n ', show(kicks));
console.log('MID  (snare, clap, chords: second words, small pushes)\n ', show(onsets(band(250, 1200), 5, 18)));
console.log('HIGH (hats, shakers: usually too many to animate)\n ', show(onsets(band(5000, 16000), 7, 26)));
const half = new Float32Array(x.length >> 1);
for (let i = 0; i < half.length; i++) half[i] = x[2 * i] + x[2 * i + 1];
const beats = findBeats(half).filter((t) => t < length);
const gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((p, q) => p - q);
console.log(`\nPULSE ${gaps.length ? `${(60 / gaps[gaps.length >> 1]).toFixed(1)} bpm` : 'not found'}\n `, beats.map((t) => t.toFixed(2)).join(' '));
const loud = [];
for (let i = 0; i + 100 <= N; i += 100) { let s = 0; for (let j = i * H; j < (i + 100) * H; j++) s += x[j] ** 2; loud.push((10 * Math.log10(s / (100 * H) + 1e-9)).toFixed(0)); }
console.log('\nLOUDNESS of each second, dB (a rise is where the song opens up)\n ', loud.join(' '));
