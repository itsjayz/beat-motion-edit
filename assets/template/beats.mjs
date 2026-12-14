const RATE = 22050;
const HOP = 220; // about 10 ms
const FRAME = HOP / RATE;

/** Energy of the sound below `cutoff` (or all of it) in each 10 ms frame, as a log. */
function loudness(samples, cutoff) {
  const frames = new Float32Array(Math.floor(samples.length / HOP));
  const k = cutoff ? 1 - Math.exp((-2 * Math.PI * cutoff) / RATE) : 1;
  // Two gentle low-pass filters in a row.
  let a = 0;
  let b = 0;
  for (let f = 0; f < frames.length; f++) {
    let sum = 0;
    for (let i = f * HOP; i < (f + 1) * HOP; i++) {
      a += (samples[i] - a) * k;
      b += (a - b) * k;
      sum += b * b;
    }
    frames[f] = Math.log(1e-5 + sum / HOP);
  }
  return frames;
}

/** How strongly a new sound starts in each frame: rises in loudness, drums first. */
function onsets(samples) {
  const low = loudness(samples, 150);
  const all = loudness(samples, null);
  const strength = new Float32Array(low.length);
  for (let i = 3; i < strength.length; i++) {
    strength[i] = Math.max(0, low[i] - low[i - 3]) + 0.6 * Math.max(0, all[i] - all[i - 3]);
  }
  // Compare with the surrounding second, so quiet and loud parts count alike.
  const result = new Float32Array(strength.length);
  const reach = Math.round(0.5 / FRAME);
  let sum = 0;
  for (let i = 0; i < strength.length + reach; i++) {
    if (i < strength.length) sum += strength[i];
    if (i - 2 * reach - 1 >= 0) sum -= strength[i - 2 * reach - 1];
    const at = i - reach;
    if (at >= 0) result[at] = Math.max(0, strength[at] - sum / (2 * reach + 1));
  }
  let power = 0;
  for (const value of result) power += value * value;
  const scale = 1 / Math.sqrt(power / result.length || 1);
  return { strength: result.map((value) => value * scale), all };
}

/** The beat length, in frames, at which the song repeats itself most clearly. */
function beatLength(strength) {
  let best = 0;
  let length = Math.round(0.5 / FRAME);
  for (let lag = Math.round(0.3 / FRAME); lag <= Math.round(1 / FRAME); lag++) {
    let match = 0;
    for (let i = lag; i < strength.length; i++) match += strength[i] * strength[i - lag];
    // Half and double time match too; prefer what people tap along to.
    const score = match * Math.exp(-0.5 * (Math.log2((lag * FRAME) / 0.52) / 0.7) ** 2);
    if (score > best) [best, length] = [score, lag];
  }
  return length;
}

/**
 * Slow songs are often found at double speed. If every second beat is clearly the
 * heavier one, those are the beats a listener taps along to.
 */
function feltBeats(beats, strength) {
  const weight = [0, 0];
  beats.forEach((beat, i) => {
    weight[i % 2] += Math.max(strength[beat - 1] ?? 0, strength[beat], strength[beat + 1] ?? 0);
  });
  const heavy = weight[0] > weight[1] ? 0 : 1;
  return weight[heavy] > weight[1 - heavy] * 1.5 ? beats.filter((_, i) => i % 2 === heavy) : beats;
}

/**
 * Finds every beat of a song, in seconds. Picks the chain of moments that both
 * lands on strong onsets and keeps a steady tempo (Ellis, "Beat Tracking by
 * Dynamic Programming", 2007).
 */
export function findBeats(samples) {
  const { strength, all } = onsets(samples);
  const length = beatLength(strength);
  const score = new Float32Array(strength.length);
  const previous = new Int32Array(strength.length).fill(-1);
  for (let i = 0; i < score.length; i++) {
    let best = 0;
    for (let gap = Math.round(length * 0.6); gap <= Math.round(length * 1.6) && gap <= i; gap++) {
      const value = score[i - gap] - 90 * Math.log(gap / length) ** 2;
      if (value > best) {
        best = value;
        previous[i] = i - gap;
      }
    }
    score[i] = strength[i] + best;
  }

  let at = score.length - 1;
  for (let i = Math.max(0, score.length - length * 2); i < score.length; i++) if (score[i] > score[at]) at = i;
  let beats = [];
  for (; at >= 0; at = previous[at]) beats.unshift(at);

  beats = feltBeats(beats, strength);

  // No waves during silence before, after or within the song.
  let loudest = -Infinity;
  for (const value of all) loudest = Math.max(loudest, value);
  return beats
    .filter((beat) => {
      let here = -Infinity;
      for (let i = beat; i < Math.min(all.length, beat + length); i++) here = Math.max(here, all[i]);
      return here > loudest - 6;
    })
    .map((beat) => beat * FRAME);
}

