// Does the picture land on the song? node check.mjs [video, usually out/draft.mp4]
import { END, FPS, HITS, SIZE, SOFT, SONG, SONG_START } from './score.js';
import { here, run, samples } from './tools.mjs';

const video = process.argv[2] ?? here('./out/draft.mp4');
const W = 108, H = Math.round((W * SIZE[1]) / SIZE[0] / 2) * 2, S = W * H * 3;
const a = run('-i', video, '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-');
const n = Math.floor(a.length / S), change = [0], light = [];
for (let f = 0; f < n; f++) {
  let s = 0, m = 0;
  for (let i = f * S; i < (f + 1) * S; i++) { m += a[i]; if (f) s += Math.abs(a[i] - a[i - S]); }
  if (f) change[f] = s / S;
  light[f] = m / S;
}
const x = samples(here(SONG), SONG_START, END + 1), e = [];
for (let i = 0; (i + 1) * 441 <= x.length; i++) { let s = 0; for (let j = 0; j < 441; j++) s += x[i * 441 + j] ** 2; e.push(Math.log(Math.sqrt(s / 441) + 1e-4)); }
const rise = e.map((v, i) => (i ? Math.max(0, v - e[i - 1]) : 0));
const peak = (list, at, reach) => { let j = at; for (let i = at - reach; i <= at + reach; i++) if ((list[i] ?? 0) > (list[j] ?? 0)) j = i; return j; };
console.log(`${n} frames, ${(n / FPS).toFixed(2)} s (the score says ${END})`);
console.log('  hit    picture    song    strength');
for (const k of [...HITS, ...SOFT].filter((k) => k < END).sort((p, q) => p - q)) {
  const f = peak(change, Math.round(k * FPS), 8), g = peak(rise, Math.round(k * 100), 8);
  const near = change.slice(Math.max(0, f - 40), f + 40).sort((p, q) => p - q), times = change[f] / (near[near.length >> 1] || 1);
  console.log(`${k.toFixed(2).padStart(5)}  ${(f / FPS - k).toFixed(3).padStart(7)}  ${(g / 100 - k).toFixed(2).padStart(6)}  ${times.toFixed(1).padStart(5)}x ${times < 2 ? ' weak: nothing much happens here' : Math.abs(f / FPS - k) > 0.05 ? ' peaks early or late: look at it' : ''}`);
}
let flash = [];
for (let f = 2; f < n; f++) if (light[f] - light[f - 2] > 60) flash.push((f / FPS).toFixed(2));
console.log(flash.length ? `Sudden brightness, may read as a white flash: ${flash.join(' ')}` : 'No white flashes');
