// Every moment of the film, in seconds from its start. Replace the numbers with what
// `node analyze.mjs` prints for your song. These belong to the demo.
export const SONG = './song.mp3';
export const SONG_START = 0; // where in the song the film begins
export const SIZE = [1080, 1920];
export const FPS = 60;
export const END = 12;

/** Heavy hits: cuts, collisions, arrivals. */
export const HITS = [1.01, 1.89, 2.78, 3.68, 4.56, 5.89, 6.34, 8.11, 9.9, 10.75];
/** Lighter hits: a small push of the camera, a second word. */
export const SOFT = [5.47, 7.2, 8.97];

/** Windows that step at a low frame rate before a hit: [from, hit, fps]. At most two
 *  or three, and never while something moves fast: there it only looks like lag. */
export const STEPS = [[1.55, 1.89, 12]];

/** Where the picture moves fastest and needs finer motion blur: [from, to]. */
export const FAST = [[7.7, 8.3]];

/** Song time to action time, for speed ramps: steep is fast, flat is slow motion. */
export const action = curve([
  [0, 0], [0.9, 0.86], [1.01, 1.0], // first touch
  [1.6, 1.25], [1.89, 2.0], // slam
  [2.05, 2.6], [2.78, 2.85], // burst, then nearly frozen
  [3.68, 3.6], [4.56, 4.56], [60, 60],
]);

// ---------------------------------------------------------------------- helpers
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const ramp = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const outExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * clamp(t)));
/** Arrives at 1, overshoots like something soft, settles. `after`: seconds since arriving. */
export const settle = (after) => 1 + 0.16 * Math.sin(after * 15) * Math.exp(-after * 6.5);
/** 1 on each hit, then falling. */
export const hit = (t, times, fall) => times.reduce((sum, at) => (t >= at ? sum + Math.exp(-(t - at) * fall) : sum), 0);

/** Smooth curve through points that never turns back (monotone cubic). */
export function curve(points) {
  const n = points.length;
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const m = points.map((_, i) => (i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  return (x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0];
    const t = (x - points[i][0]) / h;
    const a = t * t * t, b = t * t;
    return (2 * a - 3 * b + 1) * points[i][1] + (a - 2 * b + t) * h * m[i] + (3 * b - 2 * a) * points[i + 1][1] + (a - b) * h * m[i + 1];
  };
}

/** The time to draw for film time t, held still inside the STEPS windows. */
export function stepped(t) {
  for (const [a, b, fps] of STEPS) if (t >= a && t < b) return { t: Math.max(a, b - Math.ceil((b - t) * fps - 1e-6) / fps), still: true };
  return { t, still: false };
}
